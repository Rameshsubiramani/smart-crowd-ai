import { useEffect, useRef, useState } from 'react'
import { CountSmoother, Heat, Tracker, detectPersons, loadDetector, regionCounts, backendName, type AutoCtx, type Det, type Track } from '../lib/detector'
import { addMeasurement, getState, useStore } from '../lib/store'
import type { Source } from '../lib/types'

export interface FrameStats { count: number; fps: number; regions: number[]; tracks: Track[]; inferMs: number; frames: number; t: number; uniqueIds: number; mode?: string; backend?: string }
const noGpu = typeof navigator !== 'undefined' && !(navigator as unknown as { gpu?: unknown }).gpu

/** Video + canvas overlay that runs real COCO-SSD person detection, tracking, region counting and heatmap. */
export function DetectorView({ stream, src, hlsSrc, running, cameraId, source, onStats, onEnded, onMediaError, onDetectError, loop = false, testid, controls = false, wideHint = false }: {
  wideHint?: boolean; stream?: MediaStream | null; src?: string; hlsSrc?: string; onMediaError?: (msg: string) => void; onDetectError?: (msg: string) => void; running: boolean; cameraId?: string; source: Source; onStats?: (s: FrameStats) => void; onEnded?: () => void; loop?: boolean; testid?: string; controls?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null); const canvasRef = useRef<HTMLCanvasElement>(null)
  const settings = useStore((s) => s.settings)
  const [status, setStatus] = useState<'loading-model' | 'ready' | 'error'>('loading-model')
  const [err, setErr] = useState(''); const [stats, setStats] = useState<FrameStats | null>(null)
  const runRef = useRef(running); runRef.current = running
  const cbRef = useRef(onStats); cbRef.current = onStats
  const mErrRef = useRef(onMediaError); mErrRef.current = onMediaError; const dErrRef = useRef(onDetectError); dErrRef.current = onDetectError

  useEffect(() => { setStatus('loading-model'); loadDetector(settings.modelBase).then(() => setStatus('ready')).catch((e) => { setStatus('error'); setErr(String(e?.message || e)) }) }, [settings.modelBase])
  const [vidErr, setVidErr] = useState('')
  useEffect(() => { setVidErr('') }, [src])
  useEffect(() => { const v = videoRef.current; if (v && (src || hlsSrc) && running && v.paused && !v.ended) v.play().catch(() => {}) }, [running, src, hlsSrc])
  // HLS (.m3u8) playback via hls.js (Chrome/Edge/Firefox/Android) or native HLS (Safari / iPhone).
  useEffect(() => {
    const v = videoRef.current; if (!v || !hlsSrc) return
    let hls: { destroy: () => void } | null = null; let dead = false
    ;(async () => {
      const Hls = (await import('hls.js')).default
      if (dead) return
      if (Hls.isSupported()) {
        const mk = getState().settings.modelBase; const tiled = mk === 'yolo-640-tiled' || mk === 'auto'; const maxH = tiled ? 1080 : mk === 'yolo-960' ? 720 : 480 // small/far people need real pixels
        const h = new Hls({ capLevelToPlayerSize: maxH <= 480, maxMaxBufferLength: 20, liveSyncDurationCount: 3, maxBufferLength: 12, backBufferLength: 6, enableWorker: true, fragLoadingMaxRetry: 4, manifestLoadingMaxRetry: 2 })
        hls = h
        h.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) { mErrRef.current?.(`HLS ${d.type}: ${d.details}${d.response?.code ? ' (HTTP ' + d.response.code + ')' : ''}`); h.destroy(); hls = null } })
        h.on(Hls.Events.MANIFEST_PARSED, (_e, d) => { // keep bandwidth low: single-pass detection works on ≤480p frames; tiled mode uses up to 1080p
          let cap = -1; d.levels.forEach((l, i) => { if (l.height && l.height <= maxH) cap = i }); if (cap >= 0) { h.autoLevelCapping = cap; if (maxH > 480) { h.startLevel = cap; h.nextLevel = cap } }
          if (runRef.current) v.play().catch(() => {}) })
        h.loadSource(hlsSrc); h.attachMedia(v)
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = hlsSrc; v.play().catch(() => {}) }
      else mErrRef.current?.('This browser cannot play HLS streams.')
    })().catch((e) => mErrRef.current?.('HLS player failed to load: ' + String(e?.message || e)))
    return () => { dead = true; hls?.destroy(); if (v.src && !src) { v.removeAttribute('src'); v.load() } }
  }, [hlsSrc])
  useEffect(() => { const v = videoRef.current!; if (stream) { v.srcObject = stream; v.play().catch(() => {}) } else if (!src) v.srcObject = null }, [stream, src])

  useEffect(() => {
    if (status !== 'ready') return
    let alive = true; const tracker = new Tracker(); const smoother = new CountSmoother(); const heat = new Heat(); const actx: AutoCtx = { hint: wideHint }; let last = performance.now(); let fps = 0; let lastSample = 0; let frames = 0
    const tick = async () => {
      if (!alive) return
      const v = videoRef.current, c = canvasRef.current
      const st = getState().settings
      if (v && c && runRef.current && v.readyState >= 2 && !v.paused && !v.ended && v.videoWidth) {
        const t0 = performance.now()
        try {
          const dets = await detectPersons(v, st.minConfidence, undefined, actx)
          const t1 = performance.now(); const dt = t1 - last; last = t1; fps = fps ? fps * 0.8 + (1000 / dt) * 0.2 : 1000 / dt; frames++
          const W = v.videoWidth, H = v.videoHeight
          const tracks = tracker.update(dets)
          const regions = regionCounts(dets, W, H, st.gridRows, st.gridCols)
          heat.add(dets, W, H)
          draw(c, W, H, tracks, dets, regions, st.gridRows, st.gridCols, st.showHeatmap ? heat.render() : null)
          const count = st.smoothCounts ? smoother.push(dets.length) : dets.length // = boxes on the current frame (a short mean only when frames are < 0.7 s apart)
          const s: FrameStats = { count, fps, regions, tracks, inferMs: t1 - t0, frames, t: v.currentTime, uniqueIds: tracker.nextId - 1, mode: actx.mode, backend: backendName }
          setStats(s); cbRef.current?.(s)
          if (cameraId && t1 - lastSample >= st.sampleEveryMs) { lastSample = t1; addMeasurement({ cameraId, count, source, regions, grid: [st.gridRows, st.gridCols], fps }) }
        } catch (e) { const m = String((e as Error)?.message || e); setErr(m); dErrRef.current?.(m) }
      } else if (!runRef.current && c) { c.getContext('2d')?.clearRect(0, 0, c.width, c.height); last = performance.now() }
      setTimeout(tick, st.detectIntervalMs)
    }
    tick(); return () => { alive = false }
  }, [status, cameraId, source])

  return <div className="relative overflow-hidden rounded-xl bg-black" data-testid={testid}>
    <video ref={videoRef} src={src} muted playsInline loop={loop} controls={controls} autoPlay={!!stream} crossOrigin="anonymous" onEnded={onEnded} onError={() => { if (src) { const m = 'Video could not be loaded – the URL is unreachable from this device, not a browser-playable format, or the server sends no CORS header.'; if (mErrRef.current) mErrRef.current(m); else setVidErr(m) } }} className="block aspect-video w-full object-contain" data-testid={testid ? testid + '-video' : undefined} />
    <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full object-contain" style={controls ? { height: 'calc(100% - 40px)' } : undefined} />
    <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
      {status === 'loading-model' && <span className="rounded bg-black/70 px-2 py-0.5 text-sky-300">Loading AI model…</span>}
      {vidErr && <span className="rounded bg-red-900/80 px-2 py-0.5 text-red-200" data-testid={testid ? testid + '-error' : undefined}>{vidErr}</span>}
      {status === 'error' && <span className="rounded bg-red-900/80 px-2 py-0.5 text-red-200">Model error: {err}</span>}
      {status === 'ready' && running && stats && <>
        <span className="rounded bg-black/70 px-2 py-0.5 text-emerald-300" data-testid={testid ? testid + '-count' : undefined} data-count={stats.count} title="People detected on the current frame = boxes drawn">PEOPLE NOW {stats.count}</span>
        <span className="rounded bg-black/70 px-2 py-0.5 text-sky-300" data-testid={testid ? testid + '-fps' : undefined}>FPS {stats.fps.toFixed(1)}</span>
        <span className="rounded bg-black/70 px-2 py-0.5 text-slate-300">{stats.inferMs.toFixed(0)} ms</span>
        {stats.mode && stats.mode !== 'single-pass' && <span className="rounded bg-black/70 px-2 py-0.5 text-violet-300" data-testid={testid ? testid + '-mode' : undefined}>WIDE-AREA · {stats.mode}</span>}
        {noGpu && stats.inferMs > 1200 && <span className="rounded bg-amber-900/80 px-2 py-0.5 text-amber-200" data-testid={testid ? testid + '-speedhint' : undefined}>Slow on this browser – use Chrome / Edge (WebGPU) or the ‘fast mode’ button above</span>}
      </>}
    </div>
  </div>
}

function draw(c: HTMLCanvasElement, W: number, H: number, tracks: Track[], dets: Det[], regions: number[], rows: number, cols: number, heat: HTMLCanvasElement | null) {
  if (c.width !== W) c.width = W; if (c.height !== H) c.height = H
  const ctx = c.getContext('2d')!; ctx.clearRect(0, 0, W, H)
  if (heat) { ctx.imageSmoothingEnabled = true; ctx.drawImage(heat, 0, 0, W, H) }
  ctx.strokeStyle = 'rgba(56,189,248,.35)'; ctx.lineWidth = 1; ctx.font = `${Math.round(H / 28)}px JetBrains Mono, monospace`
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = (k * W) / cols, y = (r * H) / rows; ctx.strokeRect(x, y, W / cols, H / rows)
    const n = regions[r * cols + k]; if (n) { ctx.fillStyle = 'rgba(2,6,23,.65)'; ctx.fillRect(x + 3, y + 3, ctx.measureText(`R${r * cols + k + 1}:${n}`).width + 8, H / 24); ctx.fillStyle = '#7dd3fc'; ctx.fillText(`R${r * cols + k + 1}:${n}`, x + 7, y + H / 34 + 3) }
  }
  const fs = Math.max(11, Math.round(H / 34)); ctx.font = `bold ${fs}px JetBrains Mono, monospace`
  // every detection is drawn (count = boxes); tracked ones carry an ID and a trail
  const tk = new Set(tracks.map((t) => `${t.x}|${t.y}|${t.w}`)); ctx.strokeStyle = 'rgba(250,250,250,.85)'; ctx.lineWidth = Math.max(1.5, W / 480)
  for (const d of dets) if (!tk.has(`${d.x}|${d.y}|${d.w}`)) ctx.strokeRect(d.x, d.y, d.w, d.h)
  for (const t of tracks) {
    const col = `hsl(${(t.id * 67) % 360} 90% 60%)`
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, W / 320); ctx.strokeRect(t.x, t.y, t.w, t.h)
    const label = `ID ${t.id} · ${(t.score * 100).toFixed(0)}%`; const tw = ctx.measureText(label).width + 8
    ctx.fillStyle = col; ctx.fillRect(t.x, Math.max(0, t.y - fs - 4), tw, fs + 4); ctx.fillStyle = '#020617'; ctx.fillText(label, t.x + 4, Math.max(fs, t.y - 4))
    if (t.trail.length > 1) { ctx.beginPath(); ctx.moveTo(...t.trail[0]); for (const p of t.trail) ctx.lineTo(...p); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke() }
  }
}
