import { useState } from 'react'
import { CheckCircle2, Download, Eye } from 'lucide-react'
import { PageHeader, RiskBadge, SourceBadge } from '../components/ui'
import { actor, currentUser, isReal, log, setState, useStore, visibleLocations } from '../lib/store'
import { RISKS } from '../lib/risk'
import type { Alert, AlertType } from '../lib/types'
import { download, fmtTime, toCSV } from '../lib/util'
import { ViewNote, ViewToggle, useView } from '../lib/view'

const types: AlertType[] = ['critical', 'density', 'capacity', 'rapid-increase', 'abnormal', 'camera-disconnected']
export default function Alerts() {
  const s = useStore((x) => x); const view = useView(); const sim = view === 'simulated'
  const locs = visibleLocations(s)
  const [st, setSt] = useState<'active' | 'acknowledged' | 'resolved' | 'all'>('active'); const [risk, setRisk] = useState('ALL'); const [type, setType] = useState('ALL'); const [loc, setLoc] = useState('ALL')
  const list = s.alerts.filter((a) => (sim ? a.source === 'simulated' : isReal(a.source)) && locs.some((l) => l.id === a.locationId) && (st === 'all' || a.status === st) && (risk === 'ALL' || a.risk === risk) && (type === 'ALL' || a.type === type) && (loc === 'ALL' || a.locationId === loc))
  const upd = (a: Alert, status: Alert['status']) => { const note = status === 'resolved' ? prompt('Resolution note (action taken):', '') ?? '' : undefined
    setState((x) => ({ alerts: x.alerts.map((y) => (y.id === a.id ? { ...y, status, handledBy: currentUser()?.username, handledAt: Date.now(), note: note ?? y.note } : y)) })); log(actor(), `alert-${status}`, a.id) }
  const ackAll = () => { const ids = new Set(list.filter((a) => a.status === 'active').map((a) => a.id)); setState((x) => ({ alerts: x.alerts.map((y) => (ids.has(y.id) ? { ...y, status: 'acknowledged', handledBy: currentUser()?.username, handledAt: Date.now() } : y)) })); log(actor(), 'alert-ack-all', `${ids.size}`) }
  const name = (id: string) => s.locations.find((l) => l.id === id)?.name || id
  return <div className="fade-in">
    <PageHeader title="Intelligent Alert Management" subtitle="Automatic alerts: density limit, approaching capacity, rapid increase, critical congestion, camera disconnection and abnormal accumulation.">
      <ViewToggle /><button className="btn-ghost" onClick={ackAll} data-testid="ack-all"><Eye size={15} />Acknowledge visible</button>
      <button className="btn-ghost" data-testid="alerts-csv" onClick={() => download(`alerts-${Date.now()}.csv`, toCSV(list.map((a) => ({ id: a.id, time: fmtTime(a.ts), location: name(a.locationId), camera: a.cameraId, people: a.count, risk: a.risk, type: a.type, description: a.description, recommended_action: a.action, status: a.status, handled_by: a.handledBy || '', source: a.source }))), 'text/csv')}><Download size={15} />CSV</button>
    </PageHeader>
    <ViewNote />
    <div className="card mb-4 flex flex-wrap gap-2">
      <select aria-label="Alert status" className="input !w-40" value={st} onChange={(e) => setSt(e.target.value as typeof st)} data-testid="alert-status">{['active', 'acknowledged', 'resolved', 'all'].map((x) => <option key={x}>{x}</option>)}</select>
      <select aria-label="Risk level" className="input !w-40" value={risk} onChange={(e) => setRisk(e.target.value)}><option>ALL</option>{RISKS.map((r) => <option key={r}>{r}</option>)}</select>
      <select aria-label="Alert type" className="input !w-48" value={type} onChange={(e) => setType(e.target.value)}><option>ALL</option>{types.map((r) => <option key={r}>{r}</option>)}</select>
      <select aria-label="Location" className="input !w-52" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="ALL">All locations</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <span className="ml-auto self-center text-sm text-slate-400"><b className="text-white" data-testid="alert-count">{list.length}</b> alerts</span>
    </div>
    <div className="space-y-2" data-testid="alert-list">
      {list.slice(0, 200).map((a) => <div key={a.id} className={`card flex flex-wrap items-start gap-3 ${a.risk === 'RED' && a.status === 'active' ? 'border-red-500/60' : ''}`} data-testid="alert-item">
        <div className="min-w-[180px]"><RiskBadge risk={a.risk} pulse={a.status === 'active'} /><div className="mt-1 text-xs font-semibold uppercase text-slate-400">{a.type.replace('-', ' ')}</div><SourceBadge source={a.source} /></div>
        <div className="min-w-[240px] flex-1"><div className="font-semibold text-white">{name(a.locationId)} · <span className="font-mono text-xs text-slate-400">{a.cameraId}</span></div>
          <div className="text-sm text-slate-300">{a.description}</div><div className="mt-1 text-sm text-sky-300">➜ Recommended: {a.action}</div>
          {a.note && <div className="mt-1 text-xs text-emerald-300">Note: {a.note}</div>}</div>
        <div className="text-right text-xs text-slate-400"><div className="font-mono">{fmtTime(a.ts)}</div><div>People: <b className="font-mono text-white">{a.count}</b></div><div className="uppercase">{a.status}{a.handledBy ? ` · ${a.handledBy}` : ''}</div>
          <div className="mt-2 flex justify-end gap-1">{a.status === 'active' && <button className="btn-ghost btn-xs" data-testid="ack" onClick={() => upd(a, 'acknowledged')}><Eye size={12} />Ack</button>}{a.status !== 'resolved' && <button className="btn-success btn-xs" data-testid="resolve" onClick={() => upd(a, 'resolved')}><CheckCircle2 size={12} />Resolve</button>}</div></div>
      </div>)}
      {!list.length && <div className="card text-center text-sm text-slate-500">No alerts match the filters.</div>}
    </div>
  </div>
}
