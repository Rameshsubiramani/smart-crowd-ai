import { useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { Field, Modal, PageHeader, RiskBadge, SourceBadge } from '../components/ui'
import { actor, locationStatus, log, setState, useStore } from '../lib/store'
import type { Location } from '../lib/types'
import { useView, ViewToggle } from '../lib/view'

const blank = (): Location => ({ id: '', name: '', category: 'Event', address: '', lat: 11.0, lng: 77.5, capacity: 1000, areaM2: 1000, createdAt: Date.now() })
export default function Locations() {
  const s = useStore((x) => x); const view = useView()
  const [edit, setEdit] = useState<Location | null>(null); const [err, setErr] = useState('')
  const save = () => {
    if (!edit) return
    if (!edit.name.trim() || !(edit.capacity > 0) || !(edit.areaM2 > 0) || Math.abs(edit.lat) > 90 || Math.abs(edit.lng) > 180) { setErr('Name, positive capacity/area and valid GPS are required.'); return }
    const isNew = !edit.id
    const id = edit.id || `LOC-${String(Math.max(0, ...s.locations.map((l) => parseInt(l.id.replace(/\D/g, '')) || 0)) + 1).padStart(3, '0')}`
    setState((st) => ({ locations: isNew ? [...st.locations, { ...edit, id }] : st.locations.map((l) => (l.id === id ? { ...edit, id } : l)) }))
    log(actor(), isNew ? 'location-create' : 'location-update', `${id} ${edit.name} cap=${edit.capacity}`); setEdit(null); setErr('')
  }
  const del = (l: Location) => { if (!confirm(`Delete ${l.name} and its ${s.cameras.filter((c) => c.locationId === l.id).length} cameras?`)) return
    setState((st) => ({ locations: st.locations.filter((x) => x.id !== l.id), cameras: st.cameras.filter((c) => c.locationId !== l.id), routes: st.routes.filter((r) => r.fromLocationId !== l.id) })); log(actor(), 'location-delete', l.id) }
  return <div className="fade-in">
    <PageHeader title="Multi-Location Management" subtitle="Register unlimited monitoring locations with GPS, capacity and calibrated area. Density = people ÷ calibrated camera coverage (m²)."><ViewToggle /><button className="btn-primary" data-testid="add-location" onClick={() => setEdit(blank())}><Plus size={15} />Add Location</button></PageHeader>
    <div className="card overflow-x-auto"><table className="tbl" data-testid="locations-table"><thead><tr><th>ID</th><th>Name</th><th>Address / GPS</th><th>Capacity</th><th>Area m²</th><th>Cameras</th><th>Count</th><th>Density</th><th>Occupancy</th><th>Risk</th><th></th></tr></thead>
      <tbody>{s.locations.map((l) => { const st = locationStatus(s, l.id, view); return <tr key={l.id}>
        <td className="font-mono text-xs">{l.id}</td><td className="font-semibold text-white">{l.name}<div className="text-xs font-normal text-slate-500">{l.category}</div></td>
        <td className="text-xs">{l.address}<div className="font-mono text-slate-500">{l.lat.toFixed(4)}, {l.lng.toFixed(4)}</div></td><td className="font-mono">{l.capacity.toLocaleString('en-IN')}</td><td className="font-mono">{l.areaM2.toLocaleString('en-IN')}</td>
        <td>{s.cameras.filter((c) => c.locationId === l.id).length}</td><td className="font-mono">{st.reporting ? st.count : '–'} <SourceBadge source={st.source} /></td><td className="font-mono">{st.reporting ? st.density.toFixed(2) : '–'}</td><td className="font-mono">{st.reporting ? st.occupancyPct.toFixed(1) + '%' : '–'}</td>
        <td>{st.reporting ? <RiskBadge risk={st.risk} /> : '–'}</td>
        <td className="whitespace-nowrap"><button className="btn-ghost btn-xs" data-testid={`edit-${l.id}`} onClick={() => setEdit({ ...l })} aria-label={`Edit ${l.name}`} title="Edit"><Pencil size={12} /></button> <button className="btn-ghost btn-xs" onClick={() => del(l)} data-testid={`del-${l.id}`} aria-label={`Delete ${l.name}`} title="Delete"><Trash2 size={12} /></button></td></tr> })}</tbody></table></div>
    {edit && <Modal title={edit.id ? `Edit ${edit.id}` : 'Register location'} onClose={() => setEdit(null)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name"><input className="input" data-testid="loc-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Category"><input className="input" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} /></Field>
        <div className="sm:col-span-2"><Field label="Address"><input className="input" data-testid="loc-address" value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field></div>
        <Field label="Latitude"><input className="input" type="number" step="0.0001" value={edit.lat} onChange={(e) => setEdit({ ...edit, lat: +e.target.value })} /></Field>
        <Field label="Longitude"><input className="input" type="number" step="0.0001" value={edit.lng} onChange={(e) => setEdit({ ...edit, lng: +e.target.value })} /></Field>
        <Field label="Max occupancy capacity"><input className="input" data-testid="loc-capacity" type="number" value={edit.capacity} onChange={(e) => setEdit({ ...edit, capacity: +e.target.value })} /></Field>
        <Field label="Calibrated area (m²)"><input className="input" type="number" value={edit.areaM2} onChange={(e) => setEdit({ ...edit, areaM2: +e.target.value })} /></Field>
        <button type="button" className="btn-ghost sm:col-span-2" onClick={() => navigator.geolocation?.getCurrentPosition((p) => setEdit({ ...edit, lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }))}>Use my current GPS position</button>
      </div>
      {err && <div className="mt-2 text-sm text-red-400">{err}</div>}
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" data-testid="loc-save" onClick={save}>Save</button></div>
    </Modal>}
  </div>
}
