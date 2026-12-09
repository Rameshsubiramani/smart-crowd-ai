import { useEffect, useRef, useState } from 'react'
import { CountSmoother, Tracker, detectPersons, loadDetector, regionCounts, type AutoCtx } from '../lib/detector'
import { addMeasurement, getState, useStore } from '../lib/store'
import { DetectorView, type FrameStats } from './DetectorView'

export const isVideoUrl = (u: string) => /\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i.test(u)
const isSnapshot = (u: string) => /\.(jpe?g|png|webp)(\?|#|$)|snapshot|snap\.cgi|image\.cgi|[?&]snap=1/i.test(u)
/** Why a direct browser connection to this URL cannot work (or '' if it can be tried). */
export function directBlocker(url?: string) {
  if (!url) return 'No stream URL configured for this camera.'
  if (/^rtsp:/i.test(url)) return 'Browsers cannot open RTSP streams. RTSP needs the Python backend (OpenCV) – or use a phone/webcam tile instead.'
  if (!/^https?:/i.test(url)) return 'Unsupported URL scheme for a browser.'
  try { const u = new URL(url); if (location.protocol === 'https:' && u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return 'This page is HTTPS, so the browser blocks plain-HTTP camera URLs (mixed content). Use an HTTPS camera URL, the backend, or a phone camera tile.' } catch { return 'Invalid URL.' }
  return ''
}

/** Opens an HTTP(S) IP-camera stream directly in the browser (MJPEG / snapshot / MP4-WebM) and runs the in-browser detector when CORS allows. */
export function DirectView({ url, running, cameraId, onStats, testid, source = 'live', refreshMs = 1000, badge }: { url: string; running: boolean; cameraId: string; onStats?: (s: FrameStats) => void; testid?: string; source?: 'live' | 'stream'; refreshMs?: number; badge?: string }) {
  const img = useRef<HTMLImageElement>(null); const cv = useRef<HTMLCanvasElement>(null)
  const [cors, setCors] = useState(true); const [err, setErr] = useState(''); const [count, setCount] = useState<number | null>(null); const [tick, setTick] = useState(0)
  const runRef = useRef(running); runRef.current = running
  const modelKey = useStore((s) => s.settings.modelBase)
  const video = isVideoUrl(url); const snap = isSnapshot(url)
  useEffect(() => { setCors(true); setErr(''); setCount(null) }, [url])
  useEffect(() => { if (!snap || !running) return; const i = setInterval(() => setTick((t) => t + 1), refreshMs); return () => clearInterval(i) }, [snap, running, refreshMs])
  useEffect(() => {
    if (video || !running || !cors) return
    let alive = true; const actx: AutoCtx = {}; const tracker = new Tracker(); const smoother = new CountSmoother(); let last = 0, lastT = performance.now(), fps = 0, frames = 0
    loadDetector(getState().settings.modelBase).catch((e) => setErr('Model error: ' + String(e?.message || e)))
    const loop = async () => {
      if (!alive) return
      const im = img.current, c = cv.current; const st = getState().settings
      if (runRef.current && im && c && im.complete && im.naturalWidth) {
        try {
          const t0 = performance.now(); const dets = await detectPersons(im, st.minConfidence, undefined, actx); const t1 = performance.now()
          fps = fps ? fps * 0.8 + (1000 / (t1 - lastT)) * 0.2 : 1000 / (t1 - lastT); lastT = t1; frames++
          const W = im.naturalWidth, H = im.naturalHeight; const tracks = tracker.update(dets); const regions = regionCounts(dets, W, H, st.gridRows, st.gridCols)
          c.width = W; c.height = H; const ctx = c.getContext('2d')!; ctx.clearRect(0, 0, W, H); ctx.lineWidth = Math.max(2, W / 320); ctx.font = `bold ${Math.max(11, H / 34)}px monospace`
          for (const t of tracks) { ctx.strokeStyle = `hsl(${(t.id * 67) % 360} 90% 60%)`; ctx.strokeRect(t.x, t.y, t.w, t.h); ctx.fillStyle = ctx.strokeStyle; ctx.fillText(`ID ${t.id}`, t.x + 2, Math.max(12, t.y - 4)) }
          const n = st.smoothCounts ? smoother.push(dets.length) : dets.length; setCount(n); onStats?.({ count: n, fps, regions, tracks, inferMs: t1 - t0, frames, t: t1 / 1000, uniqueIds: tracker.nextId - 1 })
          if (t1 - last >= st.sampleEveryMs) { last = t1; addMeasurement({ cameraId, count: n, source, regions, grid: [st.gridRows, st.gridCols], fps }) }
        } catch (e) { const m = String((e as Error)?.message || e); if (/tainted|cross-origin|SecurityError/i.test(m)) setCors(false); else setErr(m) }
      }
      setTimeout(loop, Math.max(250, st.detectIntervalMs * 3))
    }
    loop(); return () => { alive = false }
  }, [video, running, cors, cameraId, modelKey])
  if (video) return <DetectorView testid={testid} src={running ? url : undefined} loop running={running} cameraId={cameraId} source="live" onStats={onStats} />
  const src = running ? url + (snap ? (url.includes('?') ? '&' : '?') + '_t=' + tick : '') : ''
  return <div className="relative overflow-hidden rounded-xl bg-black" data-testid={testid}>
    {running ? <img key={String(cors)} ref={img} src={src} crossOrigin={cors ? 'anonymous' : undefined} alt="IP camera (direct)" className="block aspect-video w-full object-contain" data-testid={testid ? testid + '-img' : undefined}
      onError={() => { if (cors) setCors(false); else setErr('Camera did not respond. Check the URL, that the camera is reachable from this device, and that it serves MJPEG/JPEG over HTTPS.') }} />
      : <div className="flex aspect-video items-center justify-center text-sm text-slate-500">Stopped</div>}
    <canvas ref={cv} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
    <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
      <span className="rounded bg-black/70 px-2 py-0.5 text-sky-300" data-testid={testid ? testid + '-badge' : undefined}>{badge || 'DIRECT BROWSER STREAM'}</span>
      {running && cors && count !== null && <span className="rounded bg-black/70 px-2 py-0.5 text-emerald-300" data-testid={testid ? testid + '-count' : undefined} data-count={count}>PEOPLE {count}</span>}
      {running && !cors && !err && <span className="rounded bg-amber-900/80 px-2 py-0.5 text-amber-200" data-testid={testid ? testid + '-viewonly' : undefined}>VIEW ONLY – camera sends no CORS header, so AI counting needs the backend</span>}
    </div>
    {err && <div className="absolute inset-x-2 bottom-2 rounded bg-red-900/80 px-2 py-1 text-xs text-red-100">{err}</div>}
  </div>
}
