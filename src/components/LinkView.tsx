import { useEffect, useRef, useState } from 'react'
import { AppWindow, ExternalLink, MonitorUp } from 'lucide-react'
import { DetectorView, type FrameStats } from './DetectorView'
import { DirectView } from './DirectView'
import { getState, nameLinkZone } from '../lib/store'

export type LinkKind = 'youtube' | 'hls' | 'file' | 'other'
export function youtubeId(raw: string): string | null {
  try { const u = new URL(raw.trim()); const h = u.hostname.replace(/^(www|m|music)\./, '')
    if (h === 'youtu.be') return u.pathname.slice(1, 12) || null
    if (h === 'youtube.com' || h === 'youtube-nocookie.com') { const v = u.searchParams.get('v'); if (v) return v.slice(0, 11); const m = u.pathname.match(/^\/(live|embed|shorts|v)\/([A-Za-z0-9_-]{11})/); if (m) return m[2] }
  } catch { /* */ }
  return null
}
export function linkKind(url: string): LinkKind {
  if (youtubeId(url)) return 'youtube'
  if (/\.m3u8(\?|#|$)/i.test(url)) return 'hls'
  if (/\.(mp4|webm|m4v|mov|ogv)(\?|#|$)/i.test(url)) return 'file'
  return 'other'
}
export type LinkStatus = { state: 'idle' | 'resolving' | 'loading' | 'analyzing' | 'view-only' | 'error'; text: string }
type Fallback = { embed: string | null; reason: string; platform?: string }
type Player = { mode: 'hls' | 'file'; src: string; via: 'direct' | 'proxy' | 'relay' } | { mode: 'direct-img'; url: string; snapshotMs?: number } | ({ mode: 'embed' } & Fallback) | ({ mode: 'capture'; stream: MediaStream; surface: 'tab' | 'window' } & Fallback) | null
type Resolved = { ok: true; type: 'hls' | 'mp4' | 'mjpeg' | 'snapshot'; refreshMs?: number; src: string; direct: string; via: string; title?: string; height?: number; isLive?: boolean; embed?: string | null }
type Unresolved = { ok: false; reason: string; embed?: string | null; platform?: string; title?: string }

class ResolverMissing extends Error {}
// Browser-side YouTube relay: when cloud servers are bot-checked, the viewer's own connection can still ask public Invidious
// instances (CORS-enabled) for a proxied HLS stream. Best effort – instances come and go.
// Only relays that send CORS headers to browsers (checked 7 Dec 2026); the others refused or timed out and only caused console errors.
const RELAYS = ['yt.chocolatemoo53.com']
/** Stream height to request: single-pass detection is fine at 360p; YOLO 960 benefits from 720p, tiled mode (small/far people) from 1080p. */
const wantHeight = (url = '') => { const k = getState().settings.modelBase; return k === 'yolo-640-tiled' ? 1080 : k === 'auto' ? (youtubeId(url) ? 720 : 1080) : k === 'yolo-960' ? 720 : 360 }
/** Wide / far cameras (plazas, crossings, street webcams): the detector starts in wide-area mode for these. */
export const looksLikeWideCam = (s: string) => /earthcam|skylinewebcams|webcam|livecam|ipcamlive|camstreamer|worldcam|cctv|traffic|times.?square|crossing|plaza|piazza|square|street|shibuya|abbey.?road|promenade|beach|harbou?r/i.test(s)
async function browserRelay(id: string): Promise<{ src: string; host: string } | null> {
  const W = wantHeight('https://youtu.be/' + id)
  const one = async (h: string) => {
    const r = await fetch(`https://${h}/api/v1/videos/${id}`, { signal: AbortSignal.timeout(9000) }); const j = await r.json()
    if (!j.hlsUrl) throw new Error('no hls'); const m = new URL(j.hlsUrl, `https://${h}/`); m.searchParams.set('local', 'true')
    const t = await (await fetch(m, { signal: AbortSignal.timeout(8000) })).text(); if (!t.startsWith('#EXTM3U')) throw new Error('bad')
    const lines = t.split('\n'); let best: { h: number; u: string } | null = null
    for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('#EXT-X-STREAM-INF')) { const hh = +(lines[i].match(/RESOLUTION=\d+x(\d+)/) || [])[1] || 0; const u = (lines[i + 1] || '').trim(); if (u && (!best || Math.abs(hh - W) < Math.abs(best.h - W))) best = { h: hh, u: new URL(u, m).toString() } }
    const v = new URL(best ? best.u : m.toString()); if (!v.searchParams.has('local')) v.searchParams.set('local', 'true')
    const vt = await (await fetch(v, { signal: AbortSignal.timeout(8000) })).text(); if (!vt.startsWith('#EXTM3U')) throw new Error('variant refused')
    return { src: v.toString(), host: h }
  }
  return new Promise((res) => { let n = RELAYS.length; for (const h of RELAYS) one(h).then(res, () => { if (--n === 0) res(null) }) })
}
async function resolve(url: string): Promise<Resolved | Unresolved> {
  const r = await fetch('./api/resolve?url=' + encodeURIComponent(url) + '&q=' + wantHeight(url), { signal: AbortSignal.timeout(28000) })
  const ct = r.headers.get('content-type') || ''
  if (!ct.includes('json')) { if (r.status === 404) throw new ResolverMissing('the stream resolver is not available on this server'); throw new Error('the link server is temporarily unavailable (HTTP ' + r.status + ') – try again shortly') }
  return r.json()
}
export function isPrivateHost(raw: string) { try { const h = new URL(raw).hostname.toLowerCase(); return h === 'localhost' || h.endsWith('.local') || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(h) } catch { return false } }
export function linkPlatform(raw: string): string {
  if (youtubeId(raw)) return 'YouTube'
  const h = (() => { try { return new URL(raw).hostname.replace(/^(www|m)\./, '') } catch { return '' } })()
  const known: [RegExp, string][] = [[/twitch\.tv$/, 'Twitch'], [/vimeo\.com$/, 'Vimeo'], [/dailymotion\.com$|dai\.ly$/, 'Dailymotion'], [/facebook\.com$|fb\.watch$/, 'Facebook'], [/instagram\.com$/, 'Instagram'], [/(^|\.)(x|twitter)\.com$/, 'X / Twitter'], [/tiktok\.com$/, 'TikTok'], [/earthcam\.com$/, 'EarthCam'], [/skylinewebcams\.com$/, 'SkylineWebcams']]
  for (const [r, n] of known) if (r.test(h)) return n
  const k = linkKind(raw); return k === 'hls' ? 'HLS' : k === 'file' ? 'VIDEO FILE' : isPrivateHost(raw) ? 'LAN MJPEG / IMAGE' : 'WEB PAGE / MJPEG'
}
const fixEmbed = (e?: string | null) => (e ? e.replace(/__HOST__/g, location.hostname) : null)
const ytEmbed = (id: string) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0`

/** Plays any pasted link – YouTube, Twitch, Vimeo, webcam/news pages, HLS, MP4/WebM, MJPEG – and runs the in-browser person
 *  detector on its frames. Links that can’t be fetched (login walls, bot checks, DRM) fall back to an embed or a new window plus
 *  “Analyze this tab/window” (screen capture), so detection works for any link that can be shown on screen. */
export function LinkView({ url, running, cameraId, onStats, onStatus, testid }: { url: string; running: boolean; cameraId: string; onStats?: (s: FrameStats) => void; onStatus?: (s: LinkStatus) => void; testid?: string }) {
  const [player, setPlayer] = useState<Player>(null); const [status, setStatusS] = useState<LinkStatus>({ state: 'idle', text: '' }); const [title, setTitle] = useState(''); const [via, setVia] = useState('')
  const wide = looksLikeWideCam(url + ' ' + title)
  const snapshotRef = useRef<Player>(null); const runRef = useRef(running); runRef.current = running
  const lastFrame = useRef(0); const embedBox = useRef<HTMLDivElement>(null); const fallback = useRef<Fallback>({ embed: null, reason: '' })
  const setStatus = (s: LinkStatus) => { setStatusS(s); onStatus?.(s) }
  const kind = linkKind(url)
  const toFallback = (f: Fallback) => {
    fallback.current = f; setPlayer({ mode: 'embed', ...f })
    setStatus({ state: 'view-only', text: `View only – ${f.reason}. ${f.embed ? 'Use “Analyze this tab” to run the AI on the player below.' : 'Open the link in a window and use “Analyze that window”.'}` })
  }
  const useResolved = (j: Resolved) => {
    setTitle(j.title || ''); if (j.title && cameraId) nameLinkZone(cameraId, j.title); setVia(j.via || ''); fallback.current = { embed: fixEmbed(j.embed), reason: 'the stream could not be played for analysis' }
    if (j.type === 'snapshot') {
      const snapP: Player = { mode: 'direct-img', url: j.src, snapshotMs: j.refreshMs || 15000 }; snapshotRef.current = snapP
      setPlayer(snapP); setStatus({ state: 'loading', text: 'Snapshot mode – loading YouTube’s live still image… (trying a full-video relay from this browser)' })
      const id = youtubeId(url); if (id) browserRelay(id).then((rl) => rl || (runRef.current ? new Promise<null>((ok) => setTimeout(ok, 6000, null)).then(() => browserRelay(id)) : null)).then((rl) => { if (!rl || !runRef.current) return; setPlayer((p) => (p && p.mode === 'direct-img' ? { mode: 'hls', src: rl.src, via: 'relay' } : p)); setVia(`YouTube via Invidious relay ${rl.host} (from this browser)`); setStatus({ state: 'loading', text: 'Full live video found via relay – switching from snapshot to video…' }) })
      return
    }
    if (j.type === 'mjpeg') { setPlayer({ mode: 'direct-img', url: j.direct }); setStatus({ state: 'loading', text: 'Opening MJPEG / image stream…' }); return }
    setPlayer({ mode: j.type === 'hls' ? 'hls' : 'file', src: j.src, via: 'proxy' }); setStatus({ state: 'loading', text: `Loading ${j.isLive ? 'live ' : ''}stream${j.height ? ` (${j.height}p)` : ''}…` })
  }
  useEffect(() => {
    if (!running || !url) { setPlayer((p) => { if (p?.mode === 'capture') p.stream.getTracks().forEach((t) => t.stop()); return null }); setStatus({ state: 'idle', text: '' }); setVia(''); return }
    let dead = false; setTitle(''); setVia('')
    ;(async () => {
      if (kind === 'hls' || kind === 'file') { setVia(kind === 'hls' ? 'direct HLS link' : 'direct video file'); setPlayer({ mode: kind === 'hls' ? 'hls' : 'file', src: url, via: 'direct' }); setStatus({ state: 'loading', text: 'Loading stream…' }); return }
      if (isPrivateHost(url)) { setVia('direct (local network)'); setPlayer({ mode: 'direct-img', url }); setStatus({ state: 'loading', text: 'Opening local-network MJPEG / image link directly…' }); return }
      setStatus({ state: 'resolving', text: kind === 'youtube' ? 'Resolving YouTube link on the server…' : 'Finding the video in this link on the server…' })
      try {
        const j = await resolve(url); if (dead) return
        if (j.ok) useResolved(j)
        else { setTitle(j.title || ''); toFallback({ embed: fixEmbed(j.embed) || (kind === 'youtube' ? ytEmbed(youtubeId(url)!) : null), reason: j.reason || 'the link could not be resolved', platform: j.platform }) }
      } catch (e) {
        if (dead) return; const msg = String((e as Error).message || e)
        if (kind === 'youtube') toFallback({ embed: ytEmbed(youtubeId(url)!), reason: msg })
        else if (e instanceof ResolverMissing) { setVia('direct (no resolver)'); setPlayer({ mode: 'direct-img', url }); setStatus({ state: 'loading', text: 'Opening link directly as an MJPEG / image stream…' }) }
        else toFallback({ embed: null, reason: 'the server could not resolve this link (' + msg + ')' })
      }
    })()
    return () => { dead = true }
  }, [url, running])
  // Analysis heartbeat: only claim "analyzing" while detection results keep arriving.
  useEffect(() => { if (!running) return; const i = setInterval(() => { if (status.state === 'analyzing' && Date.now() - lastFrame.current > 6000) setStatus({ state: 'loading', text: 'Stream stalled – waiting for frames…' }) }, 2000); return () => clearInterval(i) }, [running, status.state])
  const stats = (s: FrameStats) => { lastFrame.current = Date.now(); if (status.state !== 'analyzing' && status.state !== 'view-only') setStatus({ state: 'analyzing', text: player?.mode === 'capture' ? `Analyzing captured ${player.surface} (screen capture)` : player?.mode === 'direct-img' && player.snapshotMs ? 'Snapshot mode – analyzing YouTube’s live still (YouTube refreshes it every few minutes; full video is blocked for cloud servers)' : player?.mode === 'hls' && player.via === 'relay' ? 'Playing & analyzing full live video (via relay)' : 'Playing & analyzing' }); onStats?.(s) }
  const mediaErr = async (msg: string) => {
    if (player && player.mode === 'hls' && player.via === 'relay' && snapshotRef.current) { setPlayer(snapshotRef.current); setVia('YouTube live snapshot (relay failed: ' + msg + ')'); setStatus({ state: 'loading', text: 'Relay stream failed – back to snapshot mode…' }); return }
    if (player && (player.mode === 'hls' || player.mode === 'file') && player.via === 'direct') {
      setStatus({ state: 'resolving', text: 'Direct playback blocked (CORS / network) – retrying through the stream proxy…' })
      try { const j = await resolve(url); if (j.ok && j.type !== 'mjpeg') { setPlayer({ mode: player.mode, src: j.src, via: 'proxy' }); setVia((j.via || '') + ' via proxy'); return } setStatus({ state: 'error', text: `Cannot play this link: ${msg}. ${j.ok ? '' : j.reason}` }); return }
      catch (e) { setStatus({ state: 'error', text: `Cannot play this link: ${msg}. Proxy also failed: ${(e as Error).message}` }); return }
    }
    if (player?.mode === 'hls' || player?.mode === 'file') {
      const id = youtubeId(url); const emb = fallback.current.embed || (id ? ytEmbed(id) : null)
      toFallback({ embed: emb, reason: `the stream could not be played for analysis (${msg})` }); return
    }
    setStatus({ state: 'error', text: `Cannot play this link: ${msg}` })
  }
  const detErr = (m: string) => { if (/insecure|cross-origin|tainted|SecurityError/i.test(m) && player?.mode === 'hls' && player.via === 'relay' && snapshotRef.current) { setPlayer(snapshotRef.current); setVia('YouTube live snapshot (relay pixels not readable here)'); return }
    if (/insecure|cross-origin|tainted|SecurityError/i.test(m)) toFallback({ embed: fallback.current.embed, reason: 'the stream’s pixels are cross-origin, so the AI cannot read them directly' }) }
  const openWindow = () => { const w = window.open(url, 'sca-link-window', 'popup,width=1000,height=640'); if (!w) setStatus({ state: 'view-only', text: 'Pop-up blocked – allow pop-ups for this site, or open the link in another tab yourself, then press “Analyze that window”.' }) }
  const capture = async (surface: 'tab' | 'window') => {
    if (player?.mode !== 'embed') return
    const f: Fallback = { embed: player.embed, reason: player.reason, platform: player.platform }
    try {
      const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia?: (o: object) => Promise<MediaStream> }
      if (!md?.getDisplayMedia) throw new Error('Screen capture is not supported in this browser (use Chrome, Edge or Firefox on a computer).')
      const st = await md.getDisplayMedia(surface === 'tab' ? { video: { frameRate: 10 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' } : { video: { frameRate: 10, displaySurface: 'window' }, audio: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' })
      const track = st.getVideoTracks()[0] as MediaStreamTrack & { cropTo?: (t: unknown) => Promise<void> }
      const CT = (window as unknown as { CropTarget?: { fromElement: (e: Element) => Promise<unknown> } }).CropTarget
      if (surface === 'tab' && CT && track.cropTo && embedBox.current) { try { await track.cropTo(await CT.fromElement(embedBox.current)) } catch { /* whole tab */ } }
      track.addEventListener('ended', () => { setPlayer((p) => (p?.mode === 'capture' ? { mode: 'embed', embed: p.embed, reason: p.reason, platform: p.platform } : p)); setStatus({ state: 'view-only', text: 'Screen capture stopped – view only. Press “Analyze” again to resume.' }) })
      setPlayer({ mode: 'capture', stream: st, surface, ...f }); setVia(`screen capture (${surface})`); setStatus({ state: 'loading', text: 'Screen capture started – analyzing…' })
    } catch (e) { const er = e as DOMException; setStatus({ state: 'view-only', text: er?.name === 'NotAllowedError' ? 'Screen capture was cancelled – still view only.' : 'Screen capture failed: ' + String(er?.message || e) }) }
  }
  const chip = { idle: 'border-slate-600 text-slate-400', resolving: 'border-sky-500/60 text-sky-300', loading: 'border-sky-500/60 text-sky-300', analyzing: 'border-emerald-500/60 text-emerald-300', 'view-only': 'border-amber-500/60 text-amber-300', error: 'border-red-500/60 text-red-300' }[status.state]
  const label = { idle: 'STOPPED', resolving: 'RESOLVING', loading: 'LOADING', analyzing: 'PLAYING & ANALYZING', 'view-only': 'VIEW ONLY', error: 'ERROR' }[status.state]
  const fb = player?.mode === 'embed' || player?.mode === 'capture' ? player : null
  const T = (x: string) => (testid ? `${testid}-${x}` : undefined)
  return <div data-testid={testid}>
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs"><span className={`chip border ${chip}`} data-testid={T('state')} data-state={status.state}>{label}</span>
      <span className="min-w-0 flex-1 break-words text-slate-400 sm:truncate" data-testid={T('status')} title={status.text}>{status.text}</span>{title && <span className="max-w-[40%] truncate text-slate-500" title={title}>{title}</span>}</div>
    {via && running && <div className="mb-1 text-[11px] text-slate-500" data-testid={T('via')}>Source: {via}</div>}
    {!running ? <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-navy-600 bg-navy-950 p-4 text-center text-sm text-slate-500">Paste a link above and press “Play &amp; analyze”.</div>
      : player?.mode === 'hls' ? <DetectorView key={player.src} testid={T('det')} wideHint={wide} hlsSrc={player.src} running={running} cameraId={cameraId} source="stream" onStats={stats} onMediaError={mediaErr} onDetectError={detErr} />
      : player?.mode === 'file' ? <DetectorView key={player.src} testid={T('det')} wideHint={wide} src={player.src} loop running={running} cameraId={cameraId} source="stream" onStats={stats} onMediaError={mediaErr} onDetectError={detErr} />
      : player?.mode === 'direct-img' && player.snapshotMs ? <div className="space-y-2">
          {fallback.current.embed && <div ref={embedBox} className="relative overflow-hidden rounded-xl bg-black"><iframe data-testid={T('embed')} className="aspect-video w-full" src={fallback.current.embed} title="Live video (view)" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" /></div>}
          <DirectView source="stream" testid={T('direct')} url={player.url} running={running} cameraId={cameraId} onStats={stats} refreshMs={player.snapshotMs} badge={`SNAPSHOT MODE · polled every ${Math.round(player.snapshotMs / 1000)} s · YouTube updates the still every few min`} />
          {fallback.current.embed && <div className="text-[11px] text-slate-500">Top: live video (view only). Bottom: AI on YouTube’s live still. On a computer you can switch to full-rate analysis: <button className="btn-ghost btn-xs" data-testid={T('capture')} onClick={() => { setPlayer({ mode: 'embed', ...fallback.current }); setTimeout(() => document.querySelector<HTMLButtonElement>(`[data-testid="${T('capture')}"]`)?.click(), 50) }}>Analyze this tab</button></div>}
        </div>
      : player?.mode === 'direct-img' ? <DirectView source="stream" testid={T('direct')} url={player.url} running={running} cameraId={cameraId} onStats={stats} refreshMs={player.snapshotMs || 1000} badge={player.snapshotMs ? `SNAPSHOT MODE · polled every ${Math.round(player.snapshotMs / 1000)} s · YouTube updates the still every few min` : undefined} />
      : fb ? <div className="space-y-2">
          {fb.embed ? <div ref={embedBox} className="relative overflow-hidden rounded-xl bg-black"><iframe data-testid={T('embed')} className="aspect-video w-full" src={fb.embed} title="Embedded video player" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" /></div>
            : player?.mode !== 'capture' && <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-black p-4 text-center text-sm text-amber-200" data-testid={T('no-embed')}>This site can’t be shown inside the dashboard (it blocks embedding or needs a login).<button className="btn-ghost btn-xs" data-testid={T('open')} onClick={openWindow}><ExternalLink size={13} />Open link in a new window</button></div>}
          {player?.mode === 'capture' ? <DetectorView testid={T('cap')} wideHint={wide} stream={player.stream} running={running} cameraId={cameraId} source="stream" onStats={stats} />
            : <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100"><b>Why view only:</b> {fb.reason}. {fb.embed ? 'An embedded player is cross-origin, so its pixels can’t be read directly – screen capture solves that.' : 'Open it in its own window (sign in there if the site needs it), start the video, then share that window.'}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {fb.embed && <button className="btn-primary btn-xs" data-testid={T('capture')} onClick={() => capture('tab')}><MonitorUp size={13} />Analyze this tab</button>}
                {fb.embed && <button className="btn-ghost btn-xs" data-testid={T('open')} onClick={openWindow}><ExternalLink size={13} />Open in new window</button>}
                <button className={fb.embed ? 'btn-ghost btn-xs' : 'btn-primary btn-xs'} data-testid={T('capture-window')} onClick={() => capture('window')}><AppWindow size={13} />Analyze that window / tab</button>
                <span>{fb.embed ? <>Chrome/Edge: choose <b>“This tab”</b> and press Share – the AI then counts people in the player area.</> : <>Pick the window or tab that shows the video and press Share.</>}</span></div></div>}
        </div>
      : <div className="flex aspect-video items-center justify-center rounded-xl bg-black text-sm text-sky-300">{status.text || 'Starting…'}</div>}
  </div>
}
