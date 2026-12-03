import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Camera, MapPin, Users, WifiOff, Bell } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader, RiskBadge, SimBadge, SourceBadge, Stat } from '../components/ui'
import { isReal, locationStatus, useStore, visibleLocations } from '../lib/store'
import { RISKS, riskColor, riskIdx } from '../lib/risk'
import type { Risk } from '../lib/types'
import { fmtClock, fmtNum } from '../lib/util'
import { ViewNote, ViewToggle, useView } from '../lib/view'

export default function Dashboard() {
  const s = useStore((x) => x)
  const view = useView(); const sim = view === 'simulated'
  const locs = visibleLocations(s)
  const [riskF, setRiskF] = useState<Risk | 'ALL'>('ALL'); const [q, setQ] = useState(''); const [sel, setSel] = useState<string | null>(null)
  const rows = useMemo(() => locs.map((l) => ({ l, st: locationStatus(s, l.id, view) })), [s, view])
  const filtered = rows.filter((r) => (riskF === 'ALL' || r.st.risk === riskF) && (r.l.name + r.l.address + r.l.id).toLowerCase().includes(q.toLowerCase()))
  const camsVisible = s.cameras.filter((c) => locs.some((l) => l.id === c.locationId))
  const connected = sim ? camsVisible.length : camsVisible.filter((c) => c.status === 'online').length
  const offline = camsVisible.filter((c) => c.status === 'offline' || c.status === 'error')
  const total = rows.reduce((a, r) => a + r.st.count, 0)
  const high = rows.filter((r) => r.st.reporting && riskIdx(r.st.risk) >= 2).length
  const alerts = s.alerts.filter((a) => a.status === 'active' && locs.some((l) => l.id === a.locationId) && (sim ? a.source === 'simulated' : isReal(a.source)))
  const trend = useMemo(() => {
    const now = Date.now(); const buckets: Record<number, Record<string, number>> = {}
    for (const m of s.measurements) { if (now - m.ts > 30 * 60e3 || (sim ? m.source !== 'simulated' : !isReal(m.source)) || !locs.some((l) => l.id === m.locationId)) continue
      const b = Math.floor(m.ts / 60e3) * 60e3; (buckets[b] ||= {})[m.cameraId] = m.count }
    return Object.entries(buckets).sort((a, b) => +a[0] - +b[0]).map(([t, v]) => ({ t: fmtClock(+t).slice(0, 5), people: Object.values(v).reduce((a, b) => a + b, 0) }))
  }, [s.measurements, view])
  const selRow = rows.find((r) => r.l.id === sel)

  return <div className="fade-in">
    <PageHeader title="Smart City Command Center" subtitle="Centralised multi-location crowd monitoring – updates in real time as AI measurements (or backend WebSocket messages) arrive."><ViewToggle /></PageHeader>
    <ViewNote />
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat testid="stat-locations" label="Monitored locations" value={locs.length} icon={<MapPin size={18} />} />
      <Stat testid="stat-cameras" label={sim ? 'Cameras (simulated feeds)' : 'Connected cameras'} value={`${connected}/${camsVisible.length}`} icon={<Camera size={18} />} tone="green" />
      <Stat testid="stat-people" label={sim ? 'People (simulated)' : 'People detected (AI)'} value={fmtNum(total)} sub={sim ? <SimBadge /> : 'latest per camera, last 2 min'} icon={<Users size={18} />} tone={sim ? 'violet' : 'blue'} />
      <Stat testid="stat-high" label="High-risk locations" value={high} icon={<AlertTriangle size={18} />} tone="amber" />
      <Stat testid="stat-alerts" label="Active alerts" value={alerts.length} icon={<Bell size={18} />} tone="red" />
      <Stat testid="stat-offline" label="Camera disconnections" value={offline.length} sub={offline.slice(0, 2).map((c) => c.id).join(', ') || 'none'} icon={<WifiOff size={18} />} tone={offline.length ? 'red' : 'green'} />
    </div>
    <div className="mt-4 grid gap-4 xl:grid-cols-3">
      <div className="card xl:col-span-2">
        <div className="card-title">Location-wise occupancy {sim && <SimBadge />}</div>
        <div className="h-64"><ResponsiveContainer><BarChart data={rows.map((r) => ({ name: r.l.name.replace('Temple ', 'T. '), occ: +r.st.occupancyPct.toFixed(1), risk: r.st.risk }))}>
          <CartesianGrid stroke="#1b2e55" strokeDasharray="3 3" /><XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} interval={0} angle={-20} height={50} textAnchor="end" /><YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} unit="%" />
          <Tooltip contentStyle={{ background: '#0d1a33', border: '1px solid #26406f' }} /><Bar dataKey="occ" name="Occupancy %" radius={[6, 6, 0, 0]}>{rows.map((r) => <Cell key={r.l.id} fill={riskColor[r.st.risk]} />)}</Bar></BarChart></ResponsiveContainer></div>
      </div>
      <div className="card">
        <div className="card-title">Total crowd – last 30 min {sim && <SimBadge />}</div>
        <div className="h-64">{trend.length ? <ResponsiveContainer><LineChart data={trend}><CartesianGrid stroke="#1b2e55" strokeDasharray="3 3" /><XAxis dataKey="t" tick={{ fill: '#94a3b8', fontSize: 10 }} /><YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
          <Tooltip contentStyle={{ background: '#0d1a33', border: '1px solid #26406f' }} /><Line dataKey="people" stroke={sim ? '#d946ef' : '#38bdf8'} strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer>
          : <div className="flex h-full items-center justify-center text-sm text-slate-500">No {view} measurements yet.</div>}</div>
      </div>
    </div>
    <div className="card mt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="card-title !mb-0">Area-wise monitoring</div>
        <input className="input !w-56" placeholder="Search location…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="dash-search" />
        <div className="flex flex-wrap gap-1" data-testid="risk-filter">{(['ALL', ...RISKS] as const).map((r) => <button key={r} data-testid={`filter-${r}`} className={`btn-xs btn ${riskF === r ? 'bg-accent text-white' : 'border border-navy-600 text-slate-300'}`} onClick={() => setRiskF(r)}>{r}</button>)}</div>
      </div>
      <div className="overflow-x-auto"><table className="tbl" data-testid="area-table"><thead><tr><th>ID</th><th>Location</th><th>Cameras</th><th>Count</th><th>Density (p/m²)</th><th>Occupancy</th><th>Risk</th><th>Source</th><th>Updated</th><th></th></tr></thead>
        <tbody>{filtered.map(({ l, st }) => <tr key={l.id} className="cursor-pointer" onClick={() => setSel(l.id)} data-testid={`row-${l.id}`}>
          <td className="font-mono text-xs text-slate-400">{l.id}</td><td><div className="font-semibold text-white">{l.name}</div><div className="text-xs text-slate-500">{l.address}</div></td>
          <td>{st.reporting}/{st.cameras}</td><td className="font-mono text-white">{st.reporting ? fmtNum(st.count) : '–'}</td><td className="font-mono">{st.reporting ? st.density.toFixed(2) : '–'}</td>
          <td><div className="w-28"><div className="h-1.5 rounded bg-navy-800"><div className="h-1.5 rounded" style={{ width: `${Math.min(100, st.occupancyPct)}%`, background: riskColor[st.risk] }} /></div><div className="mt-0.5 font-mono text-xs">{st.reporting ? st.occupancyPct.toFixed(1) + '%' : '–'}</div></div></td>
          <td>{st.reporting ? <RiskBadge risk={st.risk} pulse /> : <span className="text-xs text-slate-500">no data</span>}</td><td><SourceBadge source={st.source} /></td>
          <td className="font-mono text-xs text-slate-400">{st.lastTs ? fmtClock(st.lastTs) : '–'}</td><td><button className="btn-ghost btn-xs">View</button></td></tr>)}
          {!filtered.length && <tr><td colSpan={10} className="py-6 text-center text-slate-500">No locations match the filter.</td></tr>}</tbody></table></div>
    </div>
    {selRow && <div className="card mt-4 fade-in" data-testid="location-detail">
      <div className="mb-2 flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-white">{selRow.l.name}</h3><RiskBadge risk={selRow.st.risk} /><SourceBadge source={selRow.st.source} />
        <Link to={`/map?loc=${selRow.l.id}`} className="btn-ghost btn-xs ml-auto" data-testid="show-on-map">Show on map</Link><Link to="/live" className="btn-ghost btn-xs">Open live feeds</Link><button className="btn-ghost btn-xs" onClick={() => setSel(null)}>Close</button></div>
      <div className="grid gap-3 md:grid-cols-3">{s.cameras.filter((c) => c.locationId === selRow.l.id).map((c) => { const last = [...s.measurements].reverse().find((m) => m.cameraId === c.id && (sim ? m.source === 'simulated' : isReal(m.source)))
        return <div key={c.id} className="rounded-xl border border-navy-700 bg-navy-850 p-3"><div className="flex items-center justify-between"><span className="font-semibold text-white">{c.name}</span><span className="font-mono text-xs text-slate-500">{c.id}</span></div>
          <div className="mt-1 text-xs text-slate-400">{c.kind.toUpperCase()} · {c.status}</div>
          <div className="mt-2 flex items-center gap-2 font-mono text-xl text-white">{last ? last.count : '–'} <span className="text-xs text-slate-500">people</span>{last && <RiskBadge risk={last.risk} />}</div>
          {last && <div className="mt-1"><SourceBadge source={last.source} /> <span className="font-mono text-[11px] text-slate-500">{fmtClock(last.ts)}</span></div>}</div> })}</div>
    </div>}
  </div>
}
