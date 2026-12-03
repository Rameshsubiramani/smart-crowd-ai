import { useMemo, useState } from 'react'
import { Brain, Database, Download, Upload } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Field, Notice, PageHeader, RiskBadge, SimBadge, Stat } from '../components/ui'
import { actor, addMeasurementsBulk, can, isReal, log, seedSimulatedHistory, setState, useStore, visibleLocations, cameraCapacityShare } from '../lib/store'
import { buildSeries, HORIZONS, trainAll, type TrainOutput } from '../lib/predict'
import { phi } from '../lib/metrics'
import { classify } from '../lib/risk'
import { download, fmtClock, parseCSV, uid } from '../lib/util'
import { ViewToggle, useView } from '../lib/view'
import type { Measurement } from '../lib/types'

export default function Prediction() {
  const s = useStore((x) => x); const view = useView(); const sim = view === 'simulated'
  const locs = visibleLocations(s)
  const [locId, setLocId] = useState(locs[0]?.id || ''); const [epochs, setEpochs] = useState(30)
  const [out, setOut] = useState<TrainOutput | null>(null); const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [hIdx, setHIdx] = useState(0)
  const loc = s.locations.find((l) => l.id === locId)
  const series = useMemo(() => buildSeries(s.measurements, locId, (m) => (sim ? m.source === 'simulated' : isReal(m.source))), [s.measurements.length, locId, view])
  const cams = s.cameras.filter((c) => c.locationId === locId)
  const capShare = loc ? cams.reduce((a, c) => a + cameraCapacityShare(c, loc), 0) || loc.capacity : 1
  const coverage = cams.reduce((a, c) => a + c.coverageM2, 0) || 1
  const train = async () => {
    setErr(''); setOut(null); setBusy('Preparing data…')
    try { const o = await trainAll(series, { epochs, onProgress: setBusy }); setOut(o); log(actor(), 'prediction-train', `${locId} (${view}) n=${series.y.length}`)
      const best = [...o.results].sort((a, b) => a.mae[0] - b.mae[0])[0]
      setState((st) => ({ research: [...o.results.map((r) => ({ id: uid('R-'), ts: Date.now(), kind: 'prediction' as const, model: r.name, dataset: `${loc?.name} ${sim ? '(SIMULATED history)' : '(real history)'}`, n: o.nTest,
        metrics: Object.fromEntries(HORIZONS.flatMap((h, i) => [[`mae_${h}m`, r.mae[i]], [`rmse_${h}m`, r.rmse[i]]])) })), ...st.research].slice(0, 300),
        predictions: [...HORIZONS.map((h, i) => { const p = best.forecast[i]; const occ = (p / capShare) * 100; const thr = (s.settings.thresholds.occOrange / 100) * capShare
          return { id: uid('P-'), ts: Date.now(), locationId: locId, model: best.name, horizonMin: h, current: o.last, predicted: p, occupancyPct: occ, probability: 1 - phi((thr - p) / Math.max(1e-6, best.rmse[i])), risk: classify(occ, p / coverage, s.settings.thresholds), dataSource: sim ? 'simulated' as const : 'real' as const } }), ...st.predictions].slice(0, 2000) }))
    } catch (e) { setErr((e as Error).message + (sim ? '' : ' Real history comes from live cameras / processed videos (saved every few seconds) or an imported CSV. To try the models now, switch to “Simulated (demo)”.')) }
    setBusy('')
  }
  const importCSV = async (f?: File) => {
    if (!f) return; const rows = parseCSV(await f.text()); const list: Measurement[] = []
    for (const r of rows) { const cam = s.cameras.find((c) => c.id === (r.camera_id || '')) || s.cameras.find((c) => c.locationId === (r.location_id || locId)); const ts = Date.parse(r.timestamp || r.ts || ''); const count = Number(r.count ?? r.people)
      if (!cam || !Number.isFinite(ts) || !Number.isFinite(count)) continue
      const l = s.locations.find((x) => x.id === cam.locationId)!; const density = count / cam.coverageM2; const occ = (count / cameraCapacityShare(cam, l)) * 100
      list.push({ id: uid('M-'), ts, locationId: l.id, cameraId: cam.id, count, density, occupancyPct: occ, risk: classify(occ, density, s.settings.thresholds), source: 'upload' }) }
    addMeasurementsBulk(list); log(actor(), 'history-import', `${list.length} rows from ${f.name}`); alert(`Imported ${list.length} real/historical measurements (source: IMPORTED).`)
  }
  const best = out ? [...out.results].sort((a, b) => a.mae[hIdx] - b.mae[hIdx])[0] : null
  const chart = out ? out.testT.map((t, i) => ({ t: fmtClock(t + HORIZONS[hIdx] * 60e3).slice(0, 5), actual: out.testActual[i][hIdx], ...Object.fromEntries(out.results.map((r) => [r.name, +r.testPred[i][hIdx].toFixed(1)])) })) : []
  const colors = ['#94a3b8', '#22c55e', '#38bdf8', '#f59e0b']
  return <div className="fade-in">
    <PageHeader title="Congestion Prediction" subtitle="LSTM and GRU networks plus a Random Forest baseline, trained here in your browser (TensorFlow.js) on stored per-minute history and evaluated on a chronological 20% holdout."><ViewToggle /></PageHeader>
    {sim && <div className="mb-4"><Notice tone="sim"><SimBadge /> Training on SIMULATED demo history. Metrics show how the models fit synthetic data only – they are not evidence of real-world accuracy.</Notice></div>}
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="card space-y-3">
        <Field label="Location"><select className="input" value={locId} onChange={(e) => { setLocId(e.target.value); setOut(null) }} data-testid="pred-loc">{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label={`Epochs: ${epochs}`}><input type="range" min={10} max={80} step={5} value={epochs} onChange={(e) => setEpochs(+e.target.value)} className="w-full" /></Field>
        <div className="text-sm text-slate-300"><Database size={14} className="inline" /> History: <b data-testid="pred-n">{series.y.length}</b> per-minute points ({sim ? 'simulated' : 'real'}) · window 12 min → +5/+10/+15 min</div>
        <button className="btn-primary w-full" disabled={!!busy || !locId} onClick={train} data-testid="pred-train"><Brain size={15} />Train & evaluate models</button>
        {busy && <div className="text-sm text-sky-300" data-testid="pred-busy">{busy}</div>}
        {err && <div className="text-sm text-amber-300" data-testid="pred-err">{err}</div>}
        <div className="flex flex-wrap gap-2">
          {s.settings.demoMode && <button className="btn-ghost btn-xs" data-testid="seed-history" onClick={() => { const n = seedSimulatedHistory(6); alert(`Generated ${n} SIMULATED history points (6 h). Switch the view to “Simulated”.`) }}>Generate 6 h simulated history</button>}
          <button className="btn-ghost btn-xs" data-testid="pred-template" onClick={() => download('history-template.csv', 'timestamp,location_id,camera_id,count\n' + new Date(Date.now() - 120e3).toISOString() + ',' + (locId || 'LOC-001') + ',,0\n' + new Date(Date.now() - 60e3).toISOString() + ',' + (locId || 'LOC-001') + ',,0\n', 'text/csv')}><Download size={12} />CSV template</button>
          {can('upload') && <label className="btn-ghost btn-xs cursor-pointer"><Upload size={12} />Import history CSV<input type="file" accept=".csv" className="hidden" data-testid="pred-import" onChange={(e) => importCSV(e.target.files?.[0])} /></label>}
        </div>
        <p className="text-[11px] text-slate-500">CSV columns: timestamp, location_id or camera_id, count. Imported data counts as real history.</p>
      </div>
      <div className="xl:col-span-2 space-y-4">
        {out && best ? <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Current count (measured)" value={out.last} sub={`at ${fmtClock(out.lastT)}`} tone={sim ? 'violet' : 'green'} />
            {HORIZONS.map((h, i) => { const r = [...out.results].sort((a, b) => a.mae[i] - b.mae[i])[0]; const p = r.forecast[i]; const occ = (p / capShare) * 100; const thr = (s.settings.thresholds.occOrange / 100) * capShare; const prob = 1 - phi((thr - p) / Math.max(1e-6, r.rmse[i]))
              return <div key={h} className="card border-dashed" data-testid={`forecast-${h}`}><div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">PREDICTION · +{h} min</div>
                <div className="mt-1 font-mono text-2xl font-bold text-white">{p.toFixed(0)}</div><div className="text-xs text-slate-400">{r.name} · ±{r.rmse[i].toFixed(1)} (holdout RMSE)</div>
                <div className="mt-1 text-xs">Expected occupancy <b>{occ.toFixed(1)}%</b></div><div className="text-xs">P(≥ High risk) <b>{(prob * 100).toFixed(0)}%</b></div>
                <div className="mt-1"><RiskBadge risk={classify(occ, p / coverage, s.settings.thresholds)} /></div></div> })}
          </div>
          <div className="card overflow-x-auto"><div className="card-title">Holdout evaluation (computed now · train n={out.nTrain}, test n={out.nTest})</div>
            <table className="tbl" data-testid="pred-metrics"><thead><tr><th>Model</th>{HORIZONS.map((h) => <th key={h}>MAE +{h}m</th>)}{HORIZONS.map((h) => <th key={h}>RMSE +{h}m</th>)}<th>Train time</th></tr></thead>
              <tbody>{out.results.map((r) => <tr key={r.name}><td className="font-semibold text-white">{r.name}</td>{r.mae.map((v, i) => <td key={i} className="font-mono">{v.toFixed(2)}</td>)}{r.rmse.map((v, i) => <td key={i} className="font-mono">{v.toFixed(2)}</td>)}<td className="font-mono text-xs">{(r.trainMs / 1000).toFixed(1)} s</td></tr>)}</tbody></table>
            <p className="mt-2 text-[11px] text-slate-500">Error units: people. Results vary between runs (random initialisation / bootstrap). Probability assumes Gaussian errors with the holdout RMSE.</p></div>
          <div className="card"><div className="mb-2 flex items-center gap-2"><div className="card-title !mb-0">Actual vs predicted (holdout)</div><div className="ml-auto flex gap-1">{HORIZONS.map((h, i) => <button key={h} className={`btn btn-xs ${hIdx === i ? 'bg-accent text-white' : 'border border-navy-600'}`} onClick={() => setHIdx(i)}>+{h} min</button>)}</div></div>
            <div className="h-72"><ResponsiveContainer><LineChart data={chart}><CartesianGrid stroke="#1b2e55" strokeDasharray="3 3" /><XAxis dataKey="t" tick={{ fill: '#94a3b8', fontSize: 10 }} /><YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} /><Tooltip contentStyle={{ background: '#0d1a33', border: '1px solid #26406f' }} /><Legend />
              <Line dataKey="actual" name="Actual (measured)" stroke="#ffffff" strokeWidth={2.5} dot={false} />{out.results.map((r, i) => <Line key={r.name} dataKey={r.name} stroke={colors[i]} strokeDasharray="5 3" dot={false} />)}</LineChart></ResponsiveContainer></div></div>
        </> : <div className="card flex h-64 items-center justify-center text-center text-sm text-slate-400">Train the models to see predictions for the next 5, 10 and 15 minutes.<br />Predictions are always labelled and shown separately from measurements.</div>}
      </div>
    </div>
  </div>
}
