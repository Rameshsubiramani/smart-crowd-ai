import { useState } from 'react'
import { Download, FlaskConical, Upload } from 'lucide-react'
import { Field, Notice, PageHeader } from '../components/ui'
import { actor, log, setState, useStore } from '../lib/store'
import { MODELS, backendName, detectPersons, loadDetector } from '../lib/detector'
import { detectionMetrics, mae, mse, rmse, type Box } from '../lib/metrics'
import { download, fmtTime, parseCSV, toCSV, uid } from '../lib/util'
import type { ResearchResult } from '../lib/types'

const fileKey = (n: string) => n.split(/[\\/]/).pop()!.toLowerCase()
async function loadImg(f: File) { const url = URL.createObjectURL(f); const im = new Image(); im.src = url; await im.decode(); return { im, url } }

export default function Research() {
  const research = useStore((s) => s.research); const base = useStore((s) => s.settings.modelBase); const minConf = useStore((s) => s.settings.minConfidence)
  const [imgs, setImgs] = useState<File[]>([]); const [gtBoxes, setGtBoxes] = useState<Record<string, Box[]>>({}); const [gtCounts, setGtCounts] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(''); const [ds, setDs] = useState('My dataset')
  const [extModel, setExtModel] = useState('YOLOv8 (backend)'); const [extPred, setExtPred] = useState<Record<string, string>[]>([])
  const add = (r: Omit<ResearchResult, 'id' | 'ts'>) => { setState((s) => ({ research: [{ ...r, id: uid('R-'), ts: Date.now() }, ...s.research].slice(0, 300) })); log(actor(), 'research-eval', `${r.kind} ${r.model}`) }
  const readGtBoxes = async (f?: File) => { if (!f) return; const rows = parseCSV(await f.text()); const m: Record<string, Box[]> = {}; for (const r of rows) (m[fileKey(r.filename || r.image || '')] ||= []).push({ x: +r.x, y: +r.y, w: +r.w || +r.width, h: +r.h || +r.height }); setGtBoxes(m) }
  const readGtCounts = async (f?: File) => { if (!f) return; const rows = parseCSV(await f.text()); setGtCounts(Object.fromEntries(rows.map((r) => [fileKey(r.filename || r.image || ''), +(r.count ?? r.gt_count ?? r.gt)]))) }
  const loadSample = async () => {
    setBusy('Loading sample dataset…')
    try {
      const b = './samples/research/'; const names = ['frame_2.jpg', 'frame_6.jpg', 'frame_10.jpg']
      const files = await Promise.all(names.map(async (n) => { const r = await fetch(b + n); if (!r.ok) throw new Error(n + ' ' + r.status); return new File([await r.blob()], n, { type: 'image/jpeg' }) }))
      const [gb, gc] = await Promise.all(['gt_boxes.csv', 'gt_counts.csv'].map(async (n) => { const r = await fetch(b + n); if (!r.ok) throw new Error(n + ' ' + r.status); return new File([await r.text()], n, { type: 'text/csv' }) }))
      setImgs(files); await readGtBoxes(gb); await readGtCounts(gc); setDs('Sample: OpenCV vtest frames (approx. hand annotations)')
      setBusy('Sample dataset loaded: 3 frames from the OpenCV pedestrian clip with approximate hand-made annotations (for trying the pipeline – not a benchmark).')
    } catch (e) { setBusy('Could not load sample dataset: ' + String((e as Error).message)) }
  }
  const runBrowser = async (kind: 'detection' | 'counting') => { try { await runBrowserInner(kind) } catch (e) { setBusy('Evaluation failed: ' + String((e as Error)?.message || e)) } }
  const runBrowserInner = async (kind: 'detection' | 'counting') => {
    if (!imgs.length) { setBusy('Upload images first (or click “Load sample dataset”).'); return }
    const list = imgs.filter((f) => (kind === 'detection' ? gtBoxes : gtCounts)[fileKey(f.name)] !== undefined)
    if (!list.length) { setBusy('No uploaded image matches a ground-truth row (match by filename).'); return }
    await loadDetector(base); const evalImgs: { gt: Box[]; pred: Box[] }[] = []; const gt: number[] = [], pr: number[] = []; let total = 0
    for (let i = 0; i < list.length; i++) { setBusy(`Running ${MODELS[base]?.label || base} ${i + 1}/${list.length}…`); const { im, url } = await loadImg(list[i]); const t0 = performance.now()
      const d = await detectPersons(im, kind === 'detection' ? 0.05 : minConf); total += performance.now() - t0; URL.revokeObjectURL(url)
      if (kind === 'detection') evalImgs.push({ gt: gtBoxes[fileKey(list[i].name)], pred: d.map((b) => ({ ...b, score: b.score })) })
      else { gt.push(gtCounts[fileKey(list[i].name)]); pr.push(d.length) } }
    const fps = (1000 * list.length) / total; const model = `${MODELS[base]?.label || base} (browser, ${backendName})`
    if (kind === 'detection') { const m = detectionMetrics(evalImgs.map((e) => ({ gt: e.gt, pred: e.pred }))); const atThr = detectionMetrics(evalImgs.map((e) => ({ gt: e.gt, pred: e.pred.filter((p) => (p.score ?? 0) >= minConf) })))
      add({ kind, model, dataset: ds, n: list.length, metrics: { precision: atThr.precision, recall: atThr.recall, f1: atThr.f1, map50: m.ap50, fps, gt_boxes: m.nGt }, note: `P/R/F1 at conf ≥ ${minConf}; AP@50 over all scores ≥ 0.05` }) }
    else add({ kind, model, dataset: ds, n: list.length, metrics: { mae: mae(gt, pr), mse: mse(gt, pr), rmse: rmse(gt, pr), fps } })
    setBusy('Done.')
  }
  const runExternal = async (kind: 'detection' | 'counting') => {
    if (!extPred.length) { setBusy('Upload a predictions CSV first.'); return }
    if (kind === 'counting') { const pairs = extPred.map((r) => [gtCounts[fileKey(r.filename || r.image || '')], +(r.predicted ?? r.count ?? r.pred)]).filter(([g, p]) => Number.isFinite(g) && Number.isFinite(p))
      if (!pairs.length) { setBusy('No prediction rows match the ground-truth counts.'); return }
      add({ kind, model: extModel, dataset: ds, n: pairs.length, metrics: { mae: mae(pairs.map((p) => p[0]), pairs.map((p) => p[1])), mse: mse(pairs.map((p) => p[0]), pairs.map((p) => p[1])), rmse: rmse(pairs.map((p) => p[0]), pairs.map((p) => p[1])) }, note: 'external predictions imported' }) }
    else { const by: Record<string, Box[]> = {}; for (const r of extPred) (by[fileKey(r.filename || r.image || '')] ||= []).push({ x: +r.x, y: +r.y, w: +r.w, h: +r.h, score: +(r.score ?? 1) })
      const keys = Object.keys(gtBoxes); if (!keys.length) { setBusy('Upload ground-truth boxes first.'); return }
      const m = detectionMetrics(keys.map((k) => ({ gt: gtBoxes[k], pred: by[k] || [] }))); add({ kind, model: extModel, dataset: ds, n: keys.length, metrics: { precision: m.precision, recall: m.recall, f1: m.f1, map50: m.ap50 }, note: 'external predictions imported' }) }
    setBusy('Done.')
  }
  const latest = (kind: ResearchResult['kind']) => { const seen = new Set<string>(); return research.filter((r) => r.kind === kind && !seen.has(r.model + r.dataset) && seen.add(r.model + r.dataset)) }
  const fmt = (v?: number) => (v === undefined || !Number.isFinite(v) ? '—' : Math.abs(v) < 1 && v !== 0 ? v.toFixed(3) : v.toFixed(2))
  return <div className="fade-in">
    <PageHeader title="Research Model Evaluation" subtitle="All metrics below are computed from data you upload or generate in this app. Nothing is pre-filled or invented.">
      <button className="btn-ghost" disabled={!research.length} data-testid="research-csv" onClick={() => download(`research-results-${Date.now()}.csv`, toCSV(research.map((r) => ({ time: fmtTime(r.ts), kind: r.kind, model: r.model, dataset: r.dataset, n: r.n, ...Object.fromEntries(Object.entries(r.metrics).map(([k, v]) => [k, +v.toFixed(4)])), note: r.note || '' }))), 'text/csv')}><Download size={15} />Results CSV</button>
    </PageHeader>
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="card space-y-3"><div className="card-title"><Upload size={14} />1 · Upload research dataset</div>
        <Field label="Dataset name"><input className="input" value={ds} onChange={(e) => setDs(e.target.value)} data-testid="ds-name" /></Field>
        <Field label={`Images (${imgs.length} selected)`}><input type="file" multiple accept="image/*" className="input" data-testid="ds-images" onChange={(e) => setImgs([...(e.target.files || [])])} /></Field>
        <Field label={`Ground-truth boxes CSV: filename,x,y,w,h (${Object.keys(gtBoxes).length} images)`}><input type="file" accept=".csv" className="input" data-testid="ds-gtboxes" onChange={(e) => readGtBoxes(e.target.files?.[0])} /></Field>
        <Field label={`Ground-truth counts CSV: filename,count (${Object.keys(gtCounts).length} rows)`}><input type="file" accept=".csv" className="input" data-testid="ds-gtcounts" onChange={(e) => readGtCounts(e.target.files?.[0])} /></Field>
        <button className="btn-ghost btn-xs" data-testid="ds-sample" onClick={loadSample}>Load sample dataset (3 frames)</button>
        <div className="flex flex-wrap gap-2"><button className="btn-primary" data-testid="eval-det" onClick={() => runBrowser('detection')}><FlaskConical size={15} />Evaluate detection (COCO-SSD)</button><button className="btn-primary" data-testid="eval-count" onClick={() => runBrowser('counting')}><FlaskConical size={15} />Evaluate counting (COCO-SSD)</button></div>
        <div className="border-t border-navy-700 pt-3"><div className="label">Evaluate external model outputs (YOLOv8 / CSRNet / MCNN from the backend scripts)</div>
          <div className="grid gap-2 sm:grid-cols-2"><select aria-label="External model" className="input" value={extModel} onChange={(e) => setExtModel(e.target.value)} data-testid="ext-model">{['YOLOv8 (backend)', 'YOLOv8 + ByteTrack (backend)', 'CSRNet', 'MCNN', 'Other'].map((m) => <option key={m}>{m}</option>)}</select>
            <input type="file" accept=".csv" aria-label="Predictions CSV file" className="input" data-testid="ext-pred" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setExtPred(parseCSV(await f.text())) }} /></div>
          <p className="mt-1 text-[11px] text-slate-500">Counting CSV: filename,predicted · Detection CSV: filename,x,y,w,h,score</p>
          <div className="mt-2 flex gap-2"><button className="btn-ghost btn-xs" data-testid="ext-count" onClick={() => runExternal('counting')}>Score counts</button><button className="btn-ghost btn-xs" data-testid="ext-boxes" onClick={() => runExternal('detection')}>Score boxes</button></div></div>
        {busy && <div className="text-sm text-sky-300" data-testid="research-busy">{busy}</div>}
      </div>
      <div className="card space-y-3 text-sm"><div className="card-title">Suggested public datasets</div>
        <div><a className="font-semibold text-sky-300 underline" href="https://www.crowdhuman.org/" target="_blank" rel="noreferrer">CrowdHuman</a> – human detection in crowds; 15,000 train / 4,370 val / 5,000 test images, ~470K annotated humans (Shao et al., 2018, arXiv:1805.00123). Use for detection precision/recall/mAP@50.</div>
        <div><span className="font-semibold text-sky-300">ShanghaiTech</span> – crowd counting; Part A 482 images, Part B 716 images, 330,165 annotated heads (Zhang et al., “Single-Image Crowd Counting via Multi-Column CNN”, CVPR 2016). Use for counting MAE/MSE.</div>
        <div><a className="font-semibold text-sky-300 underline" href="https://www.crcv.ucf.edu/data/ucf-qnrf/" target="_blank" rel="noreferrer">UCF-QNRF</a> – dense crowd counting; 1,535 images, ~1.25 million head annotations (Idrees et al., ECCV 2018).</div>
        <Notice tone="warn">Published reference results (reported by the original authors on ShanghaiTech; <b>not reproduced in this app</b>): MCNN – Part A MAE 110.2 / MSE 173.2, Part B MAE 26.4 / MSE 41.3 (Zhang et al., CVPR 2016). CSRNet – Part A MAE 68.2 / MSE 115.0, Part B MAE 10.6 / MSE 16.0 (Li, Zhang & Chen, CVPR 2018). Compare your own runs only on the same split.</Notice>
        <p className="text-slate-400">Point-annotated datasets (ShanghaiTech, UCF-QNRF) give head counts → use the counting evaluation. CrowdHuman full-body boxes → convert to filename,x,y,w,h for detection evaluation. The backend’s <span className="font-mono">scripts/eval_counting.py</span> exports YOLO/CSRNet/MCNN predictions in the CSV format accepted here.</p>
      </div>
    </div>
    <div className="mt-4 grid gap-4">
      {([['detection', 'Human detection', ['precision', 'recall', 'f1', 'map50', 'fps']], ['counting', 'Crowd counting', ['mae', 'mse', 'rmse', 'fps']], ['prediction', 'Crowd prediction (holdout, people)', ['mae_5m', 'rmse_5m', 'mae_10m', 'rmse_10m', 'mae_15m', 'rmse_15m']]] as const).map(([k, title, cols]) =>
        <div key={k} className="card overflow-x-auto" data-testid={`results-${k}`}><div className="card-title">{title} – model comparison (your runs)</div>
          {latest(k).length ? <table className="tbl"><thead><tr><th>Model</th><th>Dataset</th><th>n</th>{cols.map((c) => <th key={c}>{c}</th>)}<th>When</th></tr></thead><tbody>{latest(k).slice(0, 20).map((r) => <tr key={r.id}><td className="font-semibold text-white">{r.model}</td><td className="text-xs">{r.dataset}</td><td>{r.n}</td>{cols.map((c) => <td key={c} className="font-mono">{fmt(r.metrics[c])}</td>)}<td className="text-xs text-slate-500">{fmtTime(r.ts)}</td></tr>)}</tbody></table>
            : <div className="text-sm text-slate-500">Not evaluated yet. {k === 'prediction' ? 'Train models on the Congestion Prediction page.' : 'Upload a dataset above.'} YOLO / CSRNet / MCNN rows appear once you import their outputs.</div>}</div>)}
    </div>
  </div>
}
