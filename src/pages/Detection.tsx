import { useRef, useState } from 'react'
import { Gauge, ImageUp, ScanSearch } from 'lucide-react'
import { Field, Notice, PageHeader, Stat } from '../components/ui'
import { MODELS, backendName, detectPersons, loadDetector, modelInfo, type Det } from '../lib/detector'
import { actor, log, setState, useStore } from '../lib/store'
import { backendFetch } from '../lib/backend'

export default function Detection() {
  const settings = useStore((s) => s.settings); const backend = useStore((s) => s.backend)
  const imgRef = useRef<HTMLImageElement>(null); const cRef = useRef<HTMLCanvasElement>(null)
  const [img, setImg] = useState(''); const [dets, setDets] = useState<Det[] | null>(null); const [ms, setMs] = useState(0); const [busy, setBusy] = useState('')
  const [bench, setBench] = useState<{ fps: number; n: number; ms: number } | null>(null); const [info, setInfo] = useState('')
  const set = (p: Partial<typeof settings>) => setState((s) => ({ settings: { ...s.settings, ...p } }))
  const run = async () => {
    const el = imgRef.current; if (!el) return; setBusy('Loading model & detecting…'); setInfo('')
    let d: Det[]
    try { await loadDetector(settings.modelBase); if (!el.complete) await el.decode(); const t0 = performance.now(); d = await detectPersons(el, settings.minConfidence); setMs(performance.now() - t0); setDets(d) }
    catch (e) { setBusy(''); setInfo('Detection failed: ' + String((e as Error)?.message || e)); return }
    setBusy('')
    setInfo(`${modelInfo.name} on ${backendName.toUpperCase()} backend`)
    const c = cRef.current!; c.width = el.naturalWidth; c.height = el.naturalHeight; const ctx = c.getContext('2d')!; ctx.clearRect(0, 0, c.width, c.height)
    ctx.lineWidth = Math.max(2, c.width / 300); ctx.font = `bold ${Math.max(12, c.width / 50)}px JetBrains Mono, monospace`
    d.forEach((b, i) => { ctx.strokeStyle = '#22d3ee'; ctx.strokeRect(b.x, b.y, b.w, b.h); const l = `#${i + 1} ${(b.score * 100).toFixed(0)}%`; ctx.fillStyle = '#22d3ee'; ctx.fillRect(b.x, b.y - 18, ctx.measureText(l).width + 8, 18); ctx.fillStyle = '#020617'; ctx.fillText(l, b.x + 4, b.y - 4) })
    log(actor(), 'image-detect', `${d.length} persons`)
  }
  const benchmark = async () => {
    const el = imgRef.current; if (!el) return; setBusy('Benchmarking…'); const n = 15; let total = 0
    try { await loadDetector(settings.modelBase); await detectPersons(el, settings.minConfidence); const t0 = performance.now(); for (let i = 0; i < n; i++) await detectPersons(el, settings.minConfidence); total = performance.now() - t0 }
    catch (e) { setBusy(''); setInfo('Benchmark failed: ' + String((e as Error)?.message || e)); return }
    setBench({ n, ms: total / n, fps: (1000 * n) / total }); setBusy('')
    setState((s) => ({ research: [{ id: 'R-' + Date.now(), ts: Date.now(), kind: 'detection', model: `${MODELS[settings.modelBase]?.label || settings.modelBase} (browser, ${backendName})`, dataset: 'FPS benchmark on user image', metrics: { fps: (1000 * n) / total, ms_per_frame: total / n }, n }, ...s.research] }))
  }
  const sampleFrame = async () => {
    setBusy('Loading sample frame…')
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = './samples/pedestrians-opencv-vtest.webm'
    try { await new Promise((r, j) => { v.onloadeddata = r; v.onerror = () => j(new Error('sample video could not be loaded')) }); v.currentTime = 3; await new Promise((r) => { v.onseeked = r }) }
    catch (e) { setBusy(''); setInfo(String((e as Error).message)); return }
    setBusy('')
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d')!.drawImage(v, 0, 0); setImg(c.toDataURL('image/jpeg', 0.92)); setDets(null)
  }
  const [yolo, setYolo] = useState('')
  return <div className="fade-in">
    <PageHeader title="AI Human Detection" subtitle="Deep-learning person detection. Browser: TensorFlow.js COCO-SSD (person class only). Backend: Ultralytics YOLOv8 + ByteTrack." />
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="card xl:col-span-2">
        <div className="mb-3 flex flex-wrap gap-2">
          <label className="btn-primary cursor-pointer"><ImageUp size={15} />Upload image<input type="file" accept="image/*" className="hidden" data-testid="det-file" onChange={(e) => { const f = e.target.files?.[0]; if (f) { const r = new FileReader(); r.onload = () => { setImg(String(r.result)); setDets(null) }; r.readAsDataURL(f) } }} /></label>
          <button className="btn-ghost" data-testid="det-sample" onClick={sampleFrame}>Use sample frame</button>
          <button className="btn-success" disabled={!img || !!busy} data-testid="det-run" onClick={run}><ScanSearch size={15} />Detect people</button>
          <button className="btn-ghost" disabled={!img || !!busy} data-testid="det-bench" onClick={benchmark}><Gauge size={15} />Benchmark FPS</button>
          {busy && <span className="text-sm text-sky-300">{busy}</span>}
        </div>
        <div className="relative overflow-hidden rounded-xl bg-black">{img ? <><img ref={imgRef} src={img} className="block w-full" alt="Input" /><canvas ref={cRef} className="pointer-events-none absolute inset-0 h-full w-full" /></> : <div className="flex aspect-video items-center justify-center text-slate-500">Upload an image or use a sample frame</div>}</div>
      </div>
      <div className="space-y-4">
        <div className="card space-y-3">
          <div className="card-title">Model configuration</div>
          <Field label="Browser model"><select className="input" value={settings.modelBase} onChange={(e) => { const k = e.target.value as typeof settings.modelBase; set({ modelBase: k, minConfidence: MODELS[k].conf }) }} data-testid="det-model">{(Object.keys(MODELS) as (keyof typeof MODELS)[]).map((k) => <option key={k} value={k}>{MODELS[k].label}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={settings.smoothCounts} onChange={(e) => set({ smoothCounts: e.target.checked })} data-testid="det-smooth" />Smooth live counts (median of last 3 frames – removes 1-frame flicker)</label>
          <Field label={`Min confidence: ${settings.minConfidence.toFixed(2)}`}><input type="range" min={0.1} max={0.9} step={0.05} value={settings.minConfidence} onChange={(e) => set({ minConfidence: +e.target.value })} className="w-full" /></Field>
          <Notice>No facial recognition: only the generic “person” class is used; no faces, identities or biometrics are extracted or stored.</Notice>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Stat testid="det-count" label="People detected" value={dets ? dets.length : '–'} />
          <Stat label="Inference time" value={dets ? `${ms.toFixed(0)} ms` : '–'} tone="green" />
          <Stat testid="det-fps" label="Benchmark FPS" value={bench ? bench.fps.toFixed(1) : '–'} sub={bench ? `${bench.n} runs, ${bench.ms.toFixed(0)} ms avg` : ''} tone="amber" />
          <Stat label="Runtime" value={backendName ? backendName.toUpperCase() : '–'} sub={info} tone="violet" />
        </div>
        <div className="card text-sm">
          <div className="card-title">Backend YOLOv8 + ByteTrack</div>
          <p className="text-slate-300">Status: <b>{backend.status === 'connected' ? 'connected' : 'not connected'}</b>. The Python backend runs <span className="font-mono">yolov8n.pt</span> (configurable) with ByteTrack for IP/RTSP streams and server-side video.</p>
          <button className="btn-ghost btn-xs mt-2" data-testid="det-model-info" onClick={async () => {
            if (backend.status === 'connected') { try { setYolo(JSON.stringify(await backendFetch('/api/model/info'), null, 1)) } catch (e) { setYolo(String(e)) } return }
            try { await loadDetector(settings.modelBase) } catch { /* reported below */ }
            setYolo(JSON.stringify({ mode: 'in-browser (backend not connected)', model: modelInfo.name || settings.modelBase, runtime: MODELS[settings.modelBase]?.yolo ? 'onnxruntime-web' : 'TensorFlow.js', backend: backendName || 'not loaded', count_smoothing: settings.smoothCounts, classes_used: ['person'], load_ms: Math.round(modelInfo.loadMs), min_confidence: settings.minConfidence, tracker: 'IoU + centroid (ByteTrack-style, browser)', face_recognition: false }, null, 1))
          }}>{backend.status === 'connected' ? 'Query backend model' : 'Show active model info'}</button>
          {yolo && <pre className="mt-2 overflow-auto rounded bg-navy-950 p-2 text-[11px]">{yolo}</pre>}
        </div>
      </div>
    </div>
    {dets && <div className="card mt-4 overflow-x-auto"><div className="card-title">Detections</div><table className="tbl" data-testid="det-table"><thead><tr><th>#</th><th>Class</th><th>Confidence</th><th>x</th><th>y</th><th>w</th><th>h</th></tr></thead>
      <tbody>{dets.map((d, i) => <tr key={i}><td>{i + 1}</td><td>person</td><td className="font-mono">{(d.score * 100).toFixed(1)}%</td><td className="font-mono">{d.x.toFixed(0)}</td><td className="font-mono">{d.y.toFixed(0)}</td><td className="font-mono">{d.w.toFixed(0)}</td><td className="font-mono">{d.h.toFixed(0)}</td></tr>)}</tbody></table></div>}
  </div>
}
