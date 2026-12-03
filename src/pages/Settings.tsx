import { useState } from 'react'
import { Save, Server, Trash2 } from 'lucide-react'
import { Field, Notice, PageHeader, SimBadge } from '../components/ui'
import { actor, clearSimulated, getState, log, seedSimulatedHistory, setState, useStore } from '../lib/store'
import { backendHealth, backendLogin, connectBackend, disconnectBackend } from '../lib/backend'
import { defaultSettings } from '../lib/seed'
import type { Settings as S } from '../lib/types'

export default function Settings() {
  const saved = useStore((s) => s.settings); const backend = useStore((s) => s.backend)
  const [d, setD] = useState<S>(saved); const [msg, setMsg] = useState(''); const [bu, setBu] = useState({ u: 'admin', p: '' }); const [bmsg, setBmsg] = useState('')
  const t = d.thresholds; const setT = (k: keyof S['thresholds'], v: number) => setD({ ...d, thresholds: { ...t, [k]: v } })
  const save = () => {
    const ok = t.occYellow < t.occOrange && t.occOrange < t.occRed && t.denYellow < t.denOrange && t.denOrange < t.denRed
    if (!ok) { setMsg('Thresholds must increase: Yellow < Orange < Red.'); return }
    setState({ settings: d }); log(actor(), 'settings-update', JSON.stringify({ demoMode: d.demoMode, retentionDays: d.retentionDays, thresholds: d.thresholds }))
    if (d.retentionDays !== saved.retentionDays) { const cut = Date.now() - d.retentionDays * 86400e3; setState((s) => ({ measurements: s.measurements.filter((m) => m.ts >= cut) })) }
    setMsg('Settings saved.')
  }
  const num = (k: keyof S['thresholds'], label: string, step = 1) => <Field label={label}><input className="input" type="number" step={step} value={t[k]} onChange={(e) => setT(k, +e.target.value)} data-testid={`th-${k}`} /></Field>
  const testBackend = async () => { if (!/^https?:\/\//i.test(d.backendUrl.trim())) { setBmsg('Enter the backend URL first (e.g. https://your-server:8000). Without a backend the app keeps working fully in the browser (in-browser AI, local storage).'); return } setBmsg('Checking…'); setState({ settings: { ...getState().settings, backendUrl: d.backendUrl } })
    try { const h = await backendHealth(); if (bu.p) await backendLogin(bu.u, bu.p); setBmsg(`Backend OK: ${JSON.stringify(h)}${bu.p ? ' · logged in (JWT kept in memory only)' : ''}`) } catch (e) { setBmsg('Backend unreachable: ' + (e as Error).message + ' – the app keeps working in in-browser mode.') } }
  return <div className="fade-in">
    <PageHeader title="Application Settings" subtitle="Risk thresholds, detection, demo mode, data retention and backend connection."><button className="btn-primary" onClick={save} data-testid="settings-save"><Save size={15} />Save settings</button></PageHeader>
    {msg && <div className="mb-4"><Notice tone={msg.includes('saved') ? 'ok' : 'warn'}>{msg}</Notice></div>}
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="card"><div className="card-title">Risk thresholds (GREEN → YELLOW → ORANGE → RED)</div>
        <div className="grid grid-cols-3 gap-3">{num('occYellow', 'Occupancy Yellow %')}{num('occOrange', 'Occupancy Orange %')}{num('occRed', 'Occupancy Red %')}{num('denYellow', 'Density Yellow p/m²', 0.1)}{num('denOrange', 'Density Orange p/m²', 0.1)}{num('denRed', 'Density Red p/m²', 0.1)}</div>
        <div className="mt-3 grid grid-cols-3 gap-3">{num('capacityWarnPct', 'Capacity alert %')}{num('rapidIncreasePct', 'Rapid increase %')}{num('rapidWindowSec', 'Rapid window (s)')}{num('abnormalSigma', 'Abnormal σ', 0.5)}{num('cooldownSec', 'Alert cooldown (s)')}</div>
        <p className="mt-2 text-xs text-slate-500">Risk = worse of occupancy and density classes. Calibrate per venue: capacity and area in Locations, camera ground coverage (m²) in Cameras to account for perspective.</p></div>
      <div className="card space-y-3"><div className="card-title">Detection & region grid</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Region grid rows"><input className="input" type="number" min={1} max={8} value={d.gridRows} onChange={(e) => setD({ ...d, gridRows: Math.max(1, Math.min(8, +e.target.value)) })} data-testid="grid-rows" /></Field>
          <Field label="Region grid columns"><input className="input" type="number" min={1} max={8} value={d.gridCols} onChange={(e) => setD({ ...d, gridCols: Math.max(1, Math.min(8, +e.target.value)) })} /></Field>
          <Field label="Min confidence"><input className="input" type="number" step={0.05} min={0.1} max={0.95} value={d.minConfidence} onChange={(e) => setD({ ...d, minConfidence: +e.target.value })} /></Field>
          <Field label="Detection interval (ms)"><input className="input" type="number" step={20} min={0} value={d.detectIntervalMs} onChange={(e) => setD({ ...d, detectIntervalMs: +e.target.value })} /></Field>
          <Field label="Save measurement every (ms)"><input className="input" type="number" step={500} min={500} value={d.sampleEveryMs} onChange={(e) => setD({ ...d, sampleEveryMs: +e.target.value })} /></Field>
          <label className="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" checked={d.showHeatmap} onChange={(e) => setD({ ...d, showHeatmap: e.target.checked })} />Live heatmap overlay</label>
        </div></div>
      <div className="card space-y-3"><div className="card-title">Demo mode <SimBadge /></div>
        <label className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={d.demoMode} onChange={(e) => setD({ ...d, demoMode: e.target.checked })} data-testid="demo-toggle" />Enable demonstration mode (simulated feeds, counts, alerts and history)</label>
        <p className="text-xs text-slate-400">Simulated data is tagged <b>SIMULATED</b> everywhere, stored with source “simulated” and kept separate from real AI measurements in every view, chart, alert list and report.</p>
        <div className="flex flex-wrap gap-2"><button className="btn-ghost btn-xs" disabled={!saved.demoMode} data-testid="settings-seed" onClick={() => setMsg(`Generated ${seedSimulatedHistory(6)} simulated points.`)}>Generate 6 h simulated history</button>
          <button className="btn-ghost btn-xs" data-testid="clear-sim" onClick={() => { clearSimulated(); setMsg('All simulated data cleared.') }}><Trash2 size={12} />Clear simulated data</button></div></div>
      <div className="card space-y-3"><div className="card-title">Privacy & retention</div>
        <Field label="Measurement retention (days)"><input className="input" type="number" min={1} max={365} value={d.retentionDays} onChange={(e) => setD({ ...d, retentionDays: Math.max(1, +e.target.value) })} data-testid="retention" /></Field>
        <Field label="Video retention"><select className="input" value={d.videoRetention} onChange={(e) => setD({ ...d, videoRetention: e.target.value as S['videoRetention'] })}><option value="none">Do not retain video (process in memory only)</option><option value="session">Keep loaded video for current session only</option></select></Field>
        <p className="text-xs text-slate-400">No facial recognition. Camera frames never leave this device in in-browser mode. Uploaded videos are opened locally via object URLs and are never transmitted. Access and actions are logged (User Management).</p>
        <button className="btn-danger btn-xs" onClick={() => { if (confirm('Erase ALL local data (measurements, alerts, logs) and reset to defaults?')) { localStorage.clear(); indexedDB.deleteDatabase('keyval-store'); location.reload() } }}>Erase all local data</button></div>
      <div className="card space-y-3 xl:col-span-2"><div className="card-title"><Server size={14} />Python backend (optional)</div>
        <p className="text-sm text-slate-300">Connect the FastAPI backend for YOLOv8 + ByteTrack processing of IP/RTSP CCTV, PostgreSQL storage and WebSocket broadcast. Without it, the app runs fully in the browser.</p>
        <div className="grid gap-3 md:grid-cols-4"><div className="md:col-span-2"><Field label="Backend URL"><input className="input font-mono" placeholder="http://localhost:8000" value={d.backendUrl} onChange={(e) => setD({ ...d, backendUrl: e.target.value })} data-testid="backend-url" /></Field></div>
          <Field label="Backend username"><input className="input" value={bu.u} onChange={(e) => setBu({ ...bu, u: e.target.value })} /></Field><Field label="Backend password"><input className="input" type="password" data-testid="backend-pass" value={bu.p} onChange={(e) => setBu({ ...bu, p: e.target.value })} autoComplete="off" /></Field></div>
        <div className="flex flex-wrap items-center gap-2"><button className="btn-ghost" onClick={testBackend} data-testid="backend-test">Test & log in</button>
          <button className="btn-primary" data-testid="backend-connect" onClick={() => { if (!/^https?:\/\//i.test(d.backendUrl.trim())) { setBmsg('Enter a backend URL (http:// or https://) to connect. In-browser mode stays active meanwhile.'); return } const s = { ...getState().settings, backendUrl: d.backendUrl, backendEnabled: true }; setD({ ...d, backendEnabled: true }); setState({ settings: s }); connectBackend() }}>Connect WebSocket</button>
          <button className="btn-ghost" onClick={() => { setD({ ...d, backendEnabled: false }); setState({ settings: { ...getState().settings, backendEnabled: false } }); disconnectBackend() }}>Disconnect</button>
          <span className="text-sm text-slate-400" data-testid="backend-status">Status: {backend.status}{backend.message ? ` – ${backend.message}` : ''}</span></div>
        {bmsg && <Notice tone={bmsg.startsWith('Backend OK') ? 'ok' : 'warn'}>{bmsg}</Notice>}
        <p className="text-[11px] text-slate-500">A page served over HTTPS (e.g. Vercel) can only reach a backend over HTTPS/WSS (or localhost). Set CORS_ORIGINS in the backend .env.</p></div>
      <div className="card xl:col-span-2"><button className="btn-ghost btn-xs" onClick={() => setD(defaultSettings)}>Restore default settings</button></div>
    </div>
  </div>
}
