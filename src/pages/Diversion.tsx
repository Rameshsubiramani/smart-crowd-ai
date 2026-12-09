import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, BellRing, CheckCircle2, MapPinned, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { Field, Modal, Notice, PageHeader, RiskBadge, SourceBadge } from '../components/ui'
import { actor, can, currentUser, locationStatus, log, setState, useStore, visibleLocations } from '../lib/store'
import { riskIdx } from '../lib/risk'
import type { DiversionRoute } from '../lib/types'
import { fmtTime, uid } from '../lib/util'
import { ViewNote, ViewToggle, useView } from '../lib/view'

export default function Diversion() {
  const s = useStore((x) => x); const view = useView(); const user = currentUser(s)
  const locs = visibleLocations(s); const isAdmin = user?.role === 'admin'
  const ranked = locs.map((l) => ({ l, st: locationStatus(s, l.id, view) })).sort((a, b) => riskIdx(b.st.risk) - riskIdx(a.st.risk) || b.st.occupancyPct - a.st.occupancyPct)
  const [sel, setSel] = useState(ranked[0]?.l.id || ''); const [edit, setEdit] = useState<DiversionRoute | null>(null); const [msg, setMsg] = useState('')
  const loc = s.locations.find((l) => l.id === sel); const st = sel ? locationStatus(s, sel, view) : null
  const routes = s.routes.filter((r) => r.fromLocationId === sel)
  const usable = routes.filter((r) => r.verified && (!r.toLocationId || riskIdx(locationStatus(s, r.toLocationId, view).risk) < 2))
  const blocked = routes.filter((r) => r.verified && r.toLocationId && riskIdx(locationStatus(s, r.toLocationId, view).risk) >= 2)
  const unverified = routes.filter((r) => !r.verified)
  const restriction = s.restrictions.find((r) => r.locationId === sel && r.active)
  const notify = () => {
    const officers = s.users.filter((u) => u.role === 'officer' && u.active && (!u.assignedLocations.length || u.assignedLocations.includes(sel)))
    const text = `${loc?.name}: ${st?.risk} – ${st?.count} people (${st?.occupancyPct.toFixed(0)}%). Use: ${usable.map((r) => r.name).join('; ') || 'no verified alternative – hold inflow'}.`
    setState((x) => ({ notifications: [...officers.map((o) => ({ id: uid('N-'), ts: Date.now(), to: o.username, message: text, by: actor(), locationId: sel })), ...x.notifications].slice(0, 500) }))
    log(actor(), 'notify-officers', `${sel} → ${officers.map((o) => o.username).join(',')}`); setMsg(`In-app notification sent to ${officers.length} security officer(s). (External SMS/radio integration is not connected in this prototype.)`)
  }
  const restrict = () => { const reason = prompt('Reason for temporary access restriction (authorised action, logged):', `Congestion ${st?.risk}`); if (!reason) return
    setState((x) => ({ restrictions: [{ id: uid('X-'), locationId: sel, reason, by: actor(), ts: Date.now(), active: true }, ...x.restrictions] })); log(actor(), 'restriction-apply', `${sel}: ${reason}`) }
  const lift = () => { setState((x) => ({ restrictions: x.restrictions.map((r) => (r.locationId === sel && r.active ? { ...r, active: false } : r)) })); log(actor(), 'restriction-lift', sel) }
  const saveRoute = () => { if (!edit) return; const r = { ...edit, id: edit.id || uid('RT-'), verifiedBy: edit.verified ? edit.verifiedBy || actor() : undefined, verifiedAt: edit.verified ? edit.verifiedAt || Date.now() : undefined }
    setState((x) => ({ routes: x.routes.some((y) => y.id === r.id) ? x.routes.map((y) => (y.id === r.id ? r : y)) : [...x.routes, r] })); log(actor(), 'route-save', `${r.id} verified=${r.verified}`); setEdit(null) }
  const myNotes = s.notifications.filter((n) => n.to === user?.username).slice(0, 5)
  return <div className="fade-in">
    <PageHeader title="Crowd Diversion Recommendations" subtitle="Decision support using only administrator-configured, verified entrances, exits, routes and queue zones. Nothing is automatically directed.">
      <ViewToggle />{isAdmin && <button className="btn-primary" data-testid="add-route" onClick={() => setEdit({ id: '', fromLocationId: sel, name: '', kind: 'route', description: '', capacityPerMin: 60, verified: false })}><Plus size={15} />Add route</button>}
    </PageHeader>
    <ViewNote />
    {myNotes.length > 0 && <div className="mb-4"><Notice tone="warn"><b>Your notifications:</b>{myNotes.map((n) => <div key={n.id} className="text-xs">{fmtTime(n.ts)} – {n.message} (from {n.by})</div>)}</Notice></div>}
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="card"><div className="card-title">Locations by congestion</div>
        <div className="space-y-1">{ranked.map(({ l, st }) => <button key={l.id} onClick={() => setSel(l.id)} data-testid={`div-loc-${l.id}`} className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm ${sel === l.id ? 'bg-accent/20 ring-1 ring-accent/40' : 'hover:bg-navy-800'}`}>
          <span className="flex-1 font-semibold text-white">{l.name}</span>{st.reporting ? <RiskBadge risk={st.risk} /> : <span className="text-xs text-slate-500">no data</span>}</button>)}</div></div>
      {loc && st && <div className="space-y-4 xl:col-span-2">
        <div className="card"><div className="flex flex-wrap items-center gap-2"><h3 className="text-lg font-bold text-white">{loc.name}</h3>{st.reporting && <RiskBadge risk={st.risk} pulse />}<SourceBadge source={st.source} />
          <span className="font-mono text-sm text-slate-300">{st.count} people · {st.occupancyPct.toFixed(1)}%</span>
          {restriction && <span className="chip border border-red-500/60 bg-red-500/15 text-red-300" data-testid="restriction-active">ACCESS RESTRICTED · {restriction.by}</span>}</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={notify} data-testid="notify-officers"><BellRing size={15} />Notify security officers</button>
            <Link to={`/map?loc=${sel}`} className="btn-ghost" data-testid="highlight-map"><MapPinned size={15} />Highlight on map</Link>
            {can('diversion') && (restriction ? <button className="btn-ghost" onClick={lift} data-testid="lift-restriction"><CheckCircle2 size={15} />Lift restriction</button>
              : <button className="btn-danger" onClick={restrict} disabled={riskIdx(st.risk) < 2 && !isAdmin} title={riskIdx(st.risk) < 2 && !isAdmin ? 'Only for High/Critical risk unless administrator' : ''} data-testid="apply-restriction"><Ban size={15} />Temporary access restriction</button>)}
          </div>
          {msg && <div className="mt-3"><Notice tone="ok">{msg}</Notice></div>}
        </div>
        <div className="card"><div className="card-title"><ShieldAlert size={14} />Recommended verified alternatives</div>
          {riskIdx(st.risk) < 2 && <p className="mb-2 text-sm text-slate-400">Location is not currently congested – alternatives listed for preparedness.</p>}
          <div className="space-y-2" data-testid="verified-routes">{usable.map((r) => <div key={r.id} className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3"><div className="flex items-center gap-2"><span className="chip border border-emerald-500/50 text-emerald-300">VERIFIED</span><b className="text-white">{r.name}</b><span className="text-xs uppercase text-slate-400">{r.kind}</span><span className="ml-auto font-mono text-xs">{r.capacityPerMin}/min</span></div>
            <div className="mt-1 text-sm text-slate-300">{r.description}</div><div className="text-[11px] text-slate-500">Verified by {r.verifiedBy} {r.verifiedAt ? fmtTime(r.verifiedAt) : ''}{r.toLocationId ? ` · leads to ${s.locations.find((l) => l.id === r.toLocationId)?.name}` : ''}</div>
            {r.kind === 'queue-zone' && <div className="mt-1 text-xs text-sky-300">Suggest distributing queue across this designated zone.</div>}</div>)}
            {!usable.length && <Notice tone="warn">No verified alternative is available. Recommend holding/metering inflow and dispatching officers – do not divert through unverified routes.</Notice>}</div>
          {blocked.length > 0 && <div className="mt-3 text-sm text-amber-300">Not recommended now (destination congested): {blocked.map((r) => r.name).join(', ')}</div>}
          {unverified.length > 0 && <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3 text-sm"><b className="text-red-300">Unverified – never recommended:</b>{unverified.map((r) => <div key={r.id} className="text-slate-400">• {r.name} – {r.description}</div>)}</div>}
        </div>
        {isAdmin && <div className="card overflow-x-auto"><div className="card-title">Configured routes (admin)</div><table className="tbl"><thead><tr><th>Name</th><th>Type</th><th>Verified</th><th></th></tr></thead><tbody>{routes.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.kind}</td><td>{r.verified ? 'Yes' : 'No'}</td>
          <td className="whitespace-nowrap"><button className="btn-ghost btn-xs" onClick={() => setEdit({ ...r })}>Edit</button> <button className="btn-ghost btn-xs" onClick={() => setState((x) => ({ routes: x.routes.filter((y) => y.id !== r.id) }))} aria-label="Delete" title="Delete"><Trash2 size={12} /></button></td></tr>)}</tbody></table></div>}
      </div>}
    </div>
    {edit && <Modal title={edit.id ? 'Edit route' : 'Add route'} onClose={() => setEdit(null)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="From location"><select className="input" value={edit.fromLocationId} onChange={(e) => setEdit({ ...edit, fromLocationId: e.target.value })}>{s.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="Type"><select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as DiversionRoute['kind'] })}>{['entrance', 'exit', 'route', 'queue-zone'].map((k) => <option key={k}>{k}</option>)}</select></Field>
        <Field label="Name"><input className="input" data-testid="route-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Leads to (optional)"><select className="input" value={edit.toLocationId || ''} onChange={(e) => setEdit({ ...edit, toLocationId: e.target.value || undefined })}><option value="">—</option>{s.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <div className="sm:col-span-2"><Field label="Description"><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field></div>
        <Field label="Capacity (people/min)"><input className="input" type="number" value={edit.capacityPerMin} onChange={(e) => setEdit({ ...edit, capacityPerMin: +e.target.value })} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.verified} onChange={(e) => setEdit({ ...edit, verified: e.target.checked })} data-testid="route-verified" />Physically inspected & verified safe</label>
      </div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" disabled={!edit.name} onClick={saveRoute} data-testid="route-save">Save</button></div>
    </Modal>}
  </div>
}
