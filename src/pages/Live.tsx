import { useEffect, useState } from 'react'
import { Camera, Cctv, Copy, Globe, Link2, Play, Plus, RefreshCw, Smartphone, Square, SwitchCamera, Trash2, Film } from 'lucide-react'
import { Link } from 'react-router-dom'
import { DirectView, directBlocker } from '../components/DirectView'
import { LinkView, linkPlatform } from '../components/LinkView'
import { phoneUrl } from '../lib/phone'
import { DetectorView, type FrameStats } from '../components/DetectorView'
import { Notice, PageHeader, RiskBadge } from '../components/ui'
import { addTile, listVideoDevices, newPhoneCode, removeTile, setDirect, setTileLink, setFacing, setTileCamera, setTileDevice, startTile, stopAll, stopTile, switchTile, useTiles, type Tile } from '../lib/live'
import { cameraCapacityShare, editLinkZone, useStore, visibleLocations } from '../lib/store'
import { classify } from '../lib/risk'
import { mjpegUrl } from '../lib/backend'
import { backendName } from '../lib/detector'

export default function LiveWall() {
  const tiles = useTiles()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [consent, setConsent] = useState(() => sessionStorage.getItem('sca-cam-consent') === '1')
  const refresh = async () => setDevices(await listVideoDevices())
  useEffect(() => { refresh(); navigator.mediaDevices?.addEventListener?.('devicechange', refresh); return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refresh) }, [])
  useEffect(() => { if (!tiles.length) addTile('webcam') }, [])
  const running = tiles.filter((t) => t.running).length

  return <div>
    <PageHeader title="Live Camera Monitoring" subtitle="Real-time person detection on your cameras with the in-browser COCO-SSD model (TensorFlow.js). IP/RTSP CCTV is processed by the Python backend.">
      <button className="btn-primary" data-testid="add-camera" onClick={() => addTile('webcam')}><Plus size={15} />Add Camera</button>
      <button className="btn-primary" data-testid="add-phone" onClick={() => addTile('phone')}><Smartphone size={15} />Add Phone Camera (QR)</button>
      <button className="btn-primary" data-testid="add-link" onClick={() => addTile('link')}><Link2 size={15} />Add Video / Live link</button>
      <button className="btn-ghost" data-testid="add-sample" onClick={() => addTile('sample')}><Film size={15} />Add Sample Feed</button>
      <button className="btn-ghost" data-testid="add-cctv" onClick={() => addTile('backend')}><Cctv size={15} />Add IP/RTSP</button>
      <button className="btn-danger" disabled={!running} onClick={stopAll} data-testid="stop-all"><Square size={15} />Stop All</button>
    </PageHeader>
    {!consent && <div className="card mb-4 border-amber-500/40" data-testid="consent-card">
      <div className="font-semibold text-amber-200">Camera permission & privacy</div>
      <p className="mt-1 text-sm text-slate-300">Starting a camera asks your browser for permission. Frames are analysed locally on this device for <b>person detection only</b> (no facial recognition, no identity) and are <b>not uploaded or recorded</b>. Only aggregate counts are stored. Use only cameras you are authorised to monitor.</p>
      <button className="btn-primary mt-3" data-testid="consent-accept" onClick={() => { sessionStorage.setItem('sca-cam-consent', '1'); setConsent(true) }}>I understand – enable camera controls</button></div>}
    <SpeedBar />
    <Notice>Detected cameras on this device: <b data-testid="device-count">{devices.length}</b>{devices.length === 0 && ' (labels appear after permission is granted)'}. Several tiles can run at once if your device has several cameras; a single webcam can only be opened by one tile in most browsers. <b>Mobile camera:</b> open this site on the phone and pick “Mobile rear camera”, or use <b>Add Phone Camera (QR)</b> to stream a phone’s camera into this computer’s dashboard. The sample feed runs the same real AI on a recorded pedestrian clip (OpenCV sample, labelled as such).</Notice>
    <div className="mt-4 grid gap-4 xl:grid-cols-2" data-testid="tiles">
      {tiles.map((t) => <TileCard key={t.id} t={t} devices={devices} consent={consent} onConsent={() => { sessionStorage.setItem('sca-cam-consent', '1'); setConsent(true) }} onRefresh={refresh} />)}
    </div>
  </div>
}

/** Detection speed: Firefox / Safari have no WebGPU, so the CPU (WebAssembly) path is used. Multi-threading needs cross-origin isolation (COOP/COEP), which
 *  blocks third-party embed players, so it is offered as a separate "fast mode" page (/fast/) instead of being forced on every page. */
function SpeedBar() {
  const isolated = typeof self !== 'undefined' && self.crossOriginIsolated
  const gpu = !!(navigator as unknown as { gpu?: unknown }).gpu
  const canOffer = !isolated && !gpu && /Firefox\/|Chrome\//.test(navigator.userAgent) && window.isSecureContext
  const base = location.pathname.replace(/fast\/?$/, '')
  if (!isolated && !canOffer) return null
  return <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-950/30 px-3 py-2 text-xs text-violet-100" data-testid="speed-bar">
    {isolated
      ? <><b>Fast mode</b> – multi-threaded detection ({navigator.hardwareConcurrency ? Math.min(4, navigator.hardwareConcurrency) : 2} threads{backendName ? ', ' + backendName : ''}). Embedded players (YouTube/Vimeo/… shown only when a link can’t be analysed directly) are blocked by the browser in this mode.
        <button className="btn-ghost btn-xs ml-auto" data-testid="fast-off" onClick={() => { location.href = base + location.hash }}>Back to normal mode</button></>
      : <><b>Faster detection:</b> this browser has no WebGPU, so detection runs on one CPU thread. Fast mode uses up to 4 threads (about 2–3× faster) – or use Chrome / Edge with WebGPU.
        <button className="btn-primary btn-xs ml-auto" data-testid="fast-on" onClick={() => { location.href = base + 'fast/' + location.hash }}>Switch to fast mode</button></>}
  </div>
}

/** Zone of a link source: its own name, ground area and capacity (defaults for a wide street camera). Density = people now ÷ area. */
function ZoneEditor({ camId, name, area, capacity, tid }: { camId: string; name: string; area: number; capacity: number; tid: string }) {
  const [n, setN] = useState(name), [a, setA] = useState(String(area)), [c, setC] = useState(String(capacity))
  useEffect(() => setN(name), [name]); useEffect(() => setA(String(area)), [area]); useEffect(() => setC(String(capacity)), [capacity])
  return <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid={`zone-${tid}`}>
    <label className="col-span-2 text-[11px] text-slate-400">Zone name<input className="input mt-0.5 !text-xs" data-testid={`zone-name-${tid}`} value={n} onChange={(e) => setN(e.target.value)} onBlur={() => n.trim() && editLinkZone(camId, { name: n.trim() })} /></label>
    <label className="text-[11px] text-slate-400">Area in view (m²)<input className="input mt-0.5 !text-xs" type="number" min={1} data-testid={`zone-area-${tid}`} value={a} onChange={(e) => setA(e.target.value)} onBlur={() => editLinkZone(camId, { areaM2: +a })} /></label>
    <label className="text-[11px] text-slate-400">Capacity (people)<input className="input mt-0.5 !text-xs" type="number" min={1} data-testid={`zone-cap-${tid}`} value={c} onChange={(e) => setC(e.target.value)} onBlur={() => editLinkZone(camId, { capacity: +c })} /></label>
  </div>
}

function TileCard({ t, devices, consent, onConsent, onRefresh }: { t: Tile; devices: MediaDeviceInfo[]; consent: boolean; onConsent: () => void; onRefresh: () => void }) {
  const cameras = useStore((s) => s.cameras); const locs = useStore((s) => visibleLocations(s)); const thresholds = useStore((s) => s.settings.thresholds)
  const backend = useStore((s) => s.backend)
  const [stats, setStats] = useState<FrameStats | null>(null)
  const cam = cameras.find((c) => c.id === t.cameraId); const loc = locs.find((l) => l.id === cam?.locationId)
  const pool = cameras.filter((c) => locs.some((l) => l.id === c.locationId) && (t.kind === 'backend' ? c.kind === 'ip' || c.kind === 'rtsp' : c.kind !== 'ip' && c.kind !== 'rtsp'))
  const occ = stats && cam && loc ? (stats.count / cameraCapacityShare(cam, loc)) * 100 : 0
  const den = stats && cam ? stats.count / cam.coverageM2 : 0
  const risk = classify(occ, den, thresholds)
  return <div className="card min-w-0 scroll-mt-28" data-testid={`tile-${t.id}`}>
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <span className={`h-2.5 w-2.5 rounded-full ${t.running ? 'bg-red-500 blink' : 'bg-slate-500'}`} />
      <span className="font-semibold text-white">{t.id} · {t.kind === 'sample' ? 'Sample feed' : t.kind === 'backend' ? 'IP / RTSP CCTV' : t.kind === 'phone' ? 'Phone camera' : t.kind === 'link' ? 'Video / Live link' : 'Live camera'}</span>
      <span className={`chip border ${t.running ? 'border-emerald-500/50 text-emerald-300' : t.error ? 'border-red-500/50 text-red-300' : 'border-slate-600 text-slate-400'}`} data-testid={`tile-status-${t.id}`}>{t.running ? 'CONNECTED' : t.error ? 'ERROR' : 'STOPPED'}</span>
      {t.kind === 'sample' && <span className="chip border border-sky-500/50 text-sky-300">RECORDED SAMPLE · REAL AI</span>}
      {t.running && stats && <RiskBadge risk={risk} pulse />}
      <button className="btn-ghost btn-xs ml-auto" data-testid={`remove-${t.id}`} onClick={() => removeTile(t.id)} title="Remove camera"><Trash2 size={13} />Remove</button>
    </div>
    <div className="mb-3 grid gap-2 sm:grid-cols-2">
      <select className="input" value={t.cameraId} onChange={(e) => setTileCamera(t.id, e.target.value)} data-testid={`tile-cam-${t.id}`} aria-label="Registered camera">
        {pool.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name} ({locs.find((l) => l.id === c.locationId)?.name})</option>)}</select>
      {t.kind === 'webcam' && <select className="input" value={t.deviceId || (t.facingMode ? 'facing:' + t.facingMode : '')} onFocus={onRefresh} data-testid={`tile-device-${t.id}`} aria-label="Camera device"
        onChange={(e) => { const v = e.target.value; if (v.startsWith('facing:')) setFacing(t.id, v.slice(7) as 'user' | 'environment'); else setTileDevice(t.id, v) }}>
        <option value="">Default camera</option>
        <option value="facing:user">Mobile front camera</option><option value="facing:environment">Mobile rear camera</option>
        {devices.filter((d) => d.deviceId).map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${i + 1}`}</option>)}</select>}
    </div>
    {t.kind === 'link' && <LinkInput t={t} />}
    {t.kind === 'link' && cam?.kind === 'link' && loc && <ZoneEditor camId={cam.id} name={cam.name} area={cam.coverageM2} capacity={loc.capacity} tid={t.id} />}
    {t.kind === 'link' ? <LinkView testid={`link-${t.id}`} url={t.linkUrl || ''} running={t.running} cameraId={t.cameraId} onStats={setStats} />
    : t.kind === 'backend' ? (
      backend.status === 'connected' && cam?.backendStreamId && t.running && !t.direct
        ? <div className="relative overflow-hidden rounded-xl bg-black"><img data-testid={`mjpeg-${t.id}`} src={mjpegUrl(cam.backendStreamId)} className="aspect-video w-full object-contain" alt="Backend annotated stream" /></div>
        : t.direct && cam?.streamUrl ? <DirectView testid={`direct-${t.id}`} url={cam.streamUrl} running={t.running} cameraId={cam.id} onStats={setStats} />
        : <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-navy-600 bg-navy-950 p-4 text-center text-sm text-slate-400" data-testid={`tile-requires-backend-${t.id}`}>
          <Cctv size={28} className="text-slate-500" /><b className="text-slate-200">{backend.status === 'connected' ? 'Backend connected' : 'Browser-only mode'}</b>
          <span className="font-mono text-xs text-slate-500">{cam?.streamUrl || 'no stream URL'}</span>
          {backend.status === 'connected'
            ? <span>{cam?.backendStreamId ? 'Press Start to view the YOLOv8 + ByteTrack annotated stream.' : 'Register this camera on the backend in Camera Management (credentials are stored only on the backend, encrypted).'}</span>
            : directBlocker(cam?.streamUrl)
              ? <span data-testid={`direct-blocked-${t.id}`}>{directBlocker(cam?.streamUrl)} <Link to="/cameras" className="text-sky-300 underline">Edit URL</Link> · <Link to="/settings" className="text-sky-300 underline">Connect backend</Link></span>
              : <span>HTTPS camera URL – can be opened directly in this browser (MJPEG / JPEG snapshot / MP4-WebM). AI counting runs here if the camera allows CORS.</span>}</div>
    ) : t.kind === 'phone' ? (t.running && t.stream
      ? <DetectorView testid={`det-${t.id}`} stream={t.stream} running={t.running} cameraId={t.cameraId} source="live" onStats={setStats} />
      : <PhonePair t={t} />)
      : <DetectorView testid={`det-${t.id}`} stream={t.kind === 'webcam' ? t.stream : undefined} src={t.kind === 'sample' ? './samples/pedestrians-opencv-vtest.webm' : undefined} loop running={t.running} cameraId={t.cameraId} source={t.kind === 'sample' ? 'video' : 'live'} onStats={setStats} />}
    {t.error && <div className="mt-2 text-sm text-red-400" data-testid={`tile-error-${t.id}`}>{t.error}</div>}
    <div className="mt-3 flex flex-wrap gap-2">
      {t.kind === 'link' ? (t.running ? <button className="btn-danger" data-testid={`stop-${t.id}`} onClick={() => stopTile(t.id)}><Square size={14} />Stop</button>
          : <button className="btn-success" data-testid={`start-${t.id}`} disabled={!t.linkUrl?.trim()} onClick={() => startTile(t.id)}><Play size={14} />Play &amp; analyze</button>)
        : t.kind === 'phone' ? (t.running ? <button className="btn-danger" data-testid={`stop-${t.id}`} onClick={() => stopTile(t.id)}><Square size={14} />Disconnect phone</button>
          : <button className="btn-ghost" data-testid={`newcode-${t.id}`} onClick={() => newPhoneCode(t.id)}><RefreshCw size={14} />New pairing code</button>)
        : t.kind === 'backend' && backend.status !== 'connected' ? (t.running ? <button className="btn-danger" data-testid={`stop-${t.id}`} onClick={() => stopTile(t.id)}><Square size={14} />Stop</button>
          : <button className="btn-success" disabled={!!directBlocker(cam?.streamUrl)} data-testid={`direct-${t.id}-start`} onClick={() => setDirect(t.id, true)} title={directBlocker(cam?.streamUrl)}><Globe size={14} />Open directly in browser</button>)
        : !t.running ? <button className="btn-success" data-testid={`start-${t.id}`} onClick={async () => { if (!consent) onConsent(); await startTile(t.id); if (t.kind === 'sample') { const v = document.querySelector<HTMLVideoElement>(`[data-testid="det-${t.id}-video"]`); v?.play().catch(() => {}) } onRefresh() }}><Play size={14} />Start Camera</button>
        : <button className="btn-danger" data-testid={`stop-${t.id}`} onClick={() => { stopTile(t.id); if (t.kind === 'sample') document.querySelector<HTMLVideoElement>(`[data-testid="det-${t.id}-video"]`)?.pause() }}><Square size={14} />Stop Camera</button>}
      {t.kind === 'webcam' && <button className="btn-ghost" data-testid={`switch-${t.id}`} onClick={() => switchTile(t.id)}><SwitchCamera size={14} />Switch Camera</button>}
      {stats && t.running && <div className="ml-auto grid grid-cols-4 gap-3 text-center font-mono text-xs">
        <div title="People detected on the current frame (= boxes drawn)"><div className="text-slate-500">PEOPLE NOW</div><div className="text-lg font-bold text-white">{stats.count}</div></div>
        <div title="Cumulative number of different track IDs handed out since Start – it only grows, it is NOT the number of people now"><div className="text-slate-500">UNIQUE TRACKED</div><div className="text-lg font-bold text-white">{stats.uniqueIds}</div></div>
        <div title="People now ÷ coverage area of this camera zone (people per m²)"><div className="text-slate-500">DENSITY p/m²</div><div className="text-lg font-bold text-white">{den.toFixed(2)}</div></div>
        <div><div className="text-slate-500">FPS</div><div className="text-lg font-bold text-white">{stats.fps.toFixed(1)}</div></div></div>}
    </div>
    {cam && <div className="mt-2 text-[11px] text-slate-500"><Camera size={11} className="inline" /> {cam.name} · coverage {cam.coverageM2} m² · zone capacity ≈ {loc ? Math.round(cameraCapacityShare(cam, loc)) : '–'} · samples saved every few seconds as <b>real</b> measurements</div>}
  </div>
}

function PhonePair({ t }: { t: Tile }) {
  const [qr, setQr] = useState(''); const [copied, setCopied] = useState(false)
  const url = t.pairCode ? phoneUrl(t.pairCode) : ''
  useEffect(() => { if (!url) return; import('qrcode').then((q) => q.toDataURL(url, { margin: 1, width: 360, color: { dark: '#020617', light: '#ffffff' } })).then(setQr).catch(() => setQr('')) }, [url])
  return <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-sky-500/40 bg-navy-950 p-3 text-center sm:flex-row sm:text-left" data-testid={`phone-pair-${t.id}`}>
    {qr ? <img src={qr} alt="Scan with phone camera" className="h-40 w-40 rounded-lg bg-white p-1" data-testid={`phone-qr-${t.id}`} /> : <div className="flex h-40 w-40 items-center justify-center rounded-lg bg-navy-800 text-xs text-slate-500">Generating QR…</div>}
    <div className="min-w-0 max-w-xs space-y-1.5 text-sm">
      <div className="font-semibold text-white"><Smartphone size={14} className="inline" /> Use a phone as a live camera</div>
      <ol className="list-decimal space-y-0.5 pl-4 text-xs text-slate-300"><li>Scan this QR with the phone camera (iPhone Safari or Android Chrome).</li><li>Tap <b>Start camera</b> and allow camera access.</li><li>The phone’s video appears here and is analysed by the AI.</li></ol>
      <div className="flex items-center gap-1"><input readOnly value={url} className="input !py-1 font-mono !text-[10px]" data-testid={`phone-link-${t.id}`} onFocus={(e) => e.target.select()} />
        <button className="btn-ghost btn-xs" title="Copy link" onClick={() => { navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => {}) }}><Copy size={12} />{copied ? 'Copied' : 'Copy'}</button></div>
      <div className="text-xs text-sky-300" data-testid={`phone-status-${t.id}`}>{t.phoneStatus}</div>
    </div></div>
}

const EXAMPLES: [string, string][] = [
  ['Shibuya Crossing (YouTube live)', 'https://www.youtube.com/watch?v=dfVK7ld38Ys'],
  ['Jackson Hole Town Square (YouTube live)', 'https://www.youtube.com/watch?v=1EiC9bvVGnk'],
  ['Abbey Road crossing (YouTube live)', 'https://www.youtube.com/watch?v=zMCea32gpmg'],
  ['Times Square (EarthCam page)', 'https://www.earthcam.com/usa/newyork/timessquare/'],
  ['Piazza San Marco (SkylineWebcams)', 'https://www.skylinewebcams.com/en/webcam/italia/veneto/venezia/piazza-san-marco.html'],
  ['Pedestrian clip (MP4/WebM sample)', 'SAMPLE'],
]
function LinkInput({ t }: { t: Tile }) {
  const [v, setV] = useState(t.linkUrl || ''); useEffect(() => setV(t.linkUrl || ''), [t.linkUrl])
  const k = v.trim() ? linkPlatform(v.trim()) : null
  return <div className="mb-3 space-y-1.5">
    <div className="flex gap-2"><input className="input font-mono !text-xs" data-testid={`link-url-${t.id}`} disabled={t.running} placeholder="Paste any video link: YouTube, Twitch, Vimeo, webcam/news page, Facebook/Instagram/X, .m3u8, .mp4, MJPEG…" value={v} onChange={(e) => { setV(e.target.value); setTileLink(t.id, e.target.value) }} aria-label="Video or live link" /></div>
    <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">{k && <span className="chip border border-sky-500/40 text-sky-300" data-testid={`link-kind-${t.id}`}>{k.toUpperCase()}</span>}
      {!t.running && <>Examples (live streams can go offline):{EXAMPLES.map(([l, u]) => <button key={l} className="btn-ghost btn-xs !px-1.5 !py-0.5" onClick={() => { const url = u === 'SAMPLE' ? new URL('./samples/pedestrians-opencv-vtest.webm', location.href).toString() : u; setV(url); setTileLink(t.id, url) }}>{l}</button>)}</>}</div>
  </div>
}
