import { useState } from 'react'
import { Plus, Pencil, Trash2, Server } from 'lucide-react'
import { Field, Modal, Notice, PageHeader } from '../components/ui'
import { actor, log, setState, useStore } from '../lib/store'
import type { Camera, CameraKind } from '../lib/types'
import { backendFetch } from '../lib/backend'
import { fmtTime } from '../lib/util'

const kinds: [CameraKind, string][] = [['webcam', 'Laptop webcam'], ['usb', 'Desktop USB webcam'], ['mobile-front', 'Mobile front camera'], ['mobile-rear', 'Mobile rear camera'], ['ip', 'IP CCTV (HTTP/MJPEG)'], ['rtsp', 'RTSP network camera'], ['link', 'Video / Live link (YouTube, HLS, MP4, MJPEG)']]
const isNet = (k: CameraKind) => k === 'ip' || k === 'rtsp'
/** Remove any user:password@ part so credentials never persist in the browser. */
export function stripCredentials(url: string) { try { const u = new URL(url); const had = !!(u.username || u.password); u.username = ''; u.password = ''; return { url: u.toString(), had } } catch { return { url, had: /\/\/[^/]*@/.test(url) } } }

export default function Cameras() {
  const s = useStore((x) => x)
  const [edit, setEdit] = useState<Camera | null>(null); const [msg, setMsg] = useState('')
  const [reg, setReg] = useState<Camera | null>(null); const [cred, setCred] = useState({ username: '', password: '' }); const [regMsg, setRegMsg] = useState('')
  const save = () => {
    if (!edit) return
    let streamUrl = edit.streamUrl
    if (isNet(edit.kind) || edit.kind === 'link') { const r = stripCredentials(streamUrl || ''); streamUrl = r.url; if (r.had) setMsg('Credentials were removed from the URL. Enter them only in “Register on backend” – they are encrypted server-side and never stored in the browser.') }
    const isNew = !edit.id
    const id = edit.id || `CAM-${String(Math.max(0, ...s.cameras.map((c) => parseInt(c.id.replace(/\D/g, '')) || 0)) + 1).padStart(3, '0')}`
    const cam: Camera = { ...edit, id, streamUrl: isNet(edit.kind) || edit.kind === 'link' ? streamUrl : undefined, status: isNet(edit.kind) ? 'requires-backend' : 'idle' }
    setState((st) => ({ cameras: isNew ? [...st.cameras, cam] : st.cameras.map((c) => (c.id === id ? cam : c)) }))
    log(actor(), isNew ? 'camera-register' : 'camera-update', `${id} ${cam.kind} @ ${cam.locationId}`); setEdit(null)
  }
  const registerBackend = async () => {
    if (!reg) return; setRegMsg('Registering…')
    try {
      const r = await backendFetch('/api/cameras', { method: 'POST', body: JSON.stringify({ name: reg.name, location_code: reg.locationId, kind: reg.kind, stream_url: reg.streamUrl, username: cred.username || null, password: cred.password || null, coverage_m2: reg.coverageM2 }) })
      setState((st) => ({ cameras: st.cameras.map((c) => (c.id === reg.id ? { ...c, backendStreamId: String(r.id) } : c)) }))
      log(actor(), 'camera-backend-register', `${reg.id} → backend #${r.id}`); setRegMsg(`Registered as backend camera #${r.id}. Credentials were sent over your connection to the backend and are stored there encrypted (Fernet).`)
    } catch (e) { setRegMsg('Backend not reachable or rejected the request: ' + (e as Error).message + '. Connect a backend in Settings first.') }
    setCred({ username: '', password: '' })
  }
  return <div className="fade-in">
    <PageHeader title="Camera Management" subtitle="Register webcams, mobile cameras, USB, IP CCTV and RTSP cameras under each location."><button className="btn-primary" data-testid="add-cam" onClick={() => setEdit({ id: '', locationId: s.locations[0]?.id || '', name: '', kind: 'webcam', coverageM2: 100, status: 'idle', createdAt: Date.now() })}><Plus size={15} />Add Camera</button></PageHeader>
    {msg && <div className="mb-3"><Notice tone="warn">{msg}</Notice></div>}
    <Notice>Browser cameras (webcam / USB / mobile) are opened with the MediaDevices API on the Live Monitoring page. IP and RTSP cameras are <b>handled by the Python backend</b> (FastAPI + OpenCV); their passwords are never stored or shown in this frontend.</Notice>
    <div className="card mt-4 overflow-x-auto"><table className="tbl" data-testid="cameras-table"><thead><tr><th>ID</th><th>Name</th><th>Location</th><th>Type</th><th>Coverage m²</th><th>Stream</th><th>Status</th><th>Last seen</th><th></th></tr></thead>
      <tbody>{s.cameras.map((c) => <tr key={c.id}><td className="font-mono text-xs">{c.id}</td><td className="font-semibold text-white">{c.name}</td><td>{s.locations.find((l) => l.id === c.locationId)?.name}</td>
        <td>{kinds.find((k) => k[0] === c.kind)?.[1]}</td><td className="font-mono">{c.coverageM2}</td>
        <td className="max-w-[220px] truncate font-mono text-xs text-slate-400">{c.streamUrl || 'MediaDevices'}{c.backendStreamId && <span className="chip ml-1 border border-emerald-500/50 text-emerald-300">backend #{c.backendStreamId}</span>}</td>
        <td><span className={`chip border ${c.status === 'online' ? 'border-emerald-500/50 text-emerald-300' : c.status === 'offline' || c.status === 'error' ? 'border-red-500/50 text-red-300' : c.status === 'requires-backend' ? 'border-amber-500/50 text-amber-300' : 'border-slate-600 text-slate-400'}`}>{c.status === 'requires-backend' ? 'REQUIRES BACKEND' : c.status.toUpperCase()}</span></td>
        <td className="font-mono text-xs text-slate-500">{c.lastSeen ? fmtTime(c.lastSeen) : '–'}</td>
        <td className="whitespace-nowrap">{isNet(c.kind) && <button className="btn-ghost btn-xs" title="Register on backend" data-testid={`reg-${c.id}`} onClick={() => { setReg(c); setRegMsg('') }} aria-label={`Register on backend ${c.name}`}><Server size={12} /></button>} <button className="btn-ghost btn-xs" onClick={() => setEdit({ ...c })} aria-label="Edit" title="Edit"><Pencil size={12} /></button> <button className="btn-ghost btn-xs" data-testid={`delcam-${c.id}`} onClick={() => { if (confirm(`Remove ${c.name}?`)) { setState((st) => ({ cameras: st.cameras.filter((x) => x.id !== c.id) })); log(actor(), 'camera-remove', c.id) } }} aria-label={`Delete ${c.name}`} title="Delete"><Trash2 size={12} /></button></td></tr>)}</tbody></table></div>
    {edit && <Modal title={edit.id ? `Edit ${edit.id}` : 'Register camera'} onClose={() => setEdit(null)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Camera name"><input className="input" data-testid="cam-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Location"><select className="input" value={edit.locationId} onChange={(e) => setEdit({ ...edit, locationId: e.target.value })}>{s.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
        <Field label="Camera type"><select className="input" data-testid="cam-kind" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as CameraKind })}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Calibrated coverage (m²)"><input className="input" type="number" value={edit.coverageM2} onChange={(e) => setEdit({ ...edit, coverageM2: Math.max(1, +e.target.value) })} /></Field>
        {isNet(edit.kind) && <div className="sm:col-span-2"><Field label="Stream URL (no credentials)"><input className="input font-mono" data-testid="cam-url" placeholder="rtsp://192.168.1.10:554/stream1" value={edit.streamUrl || ''} onChange={(e) => setEdit({ ...edit, streamUrl: e.target.value })} /></Field>
          <p className="mt-1 text-xs text-amber-300">Do not put user:password in the URL – it will be stripped. Use “Register on backend”.</p></div>}
        {edit.kind === 'link' && <div className="sm:col-span-2"><Field label="Video / live link"><input className="input font-mono" data-testid="cam-link" placeholder="https://www.youtube.com/watch?v=…  ·  https://…/stream.m3u8  ·  https://…/video.mp4" value={edit.streamUrl || ''} onChange={(e) => setEdit({ ...edit, streamUrl: e.target.value })} /></Field>
          <p className="mt-1 text-xs text-slate-400">Played and analysed on Live Monitoring → “Add Video / Live link”. YouTube links are resolved to a low-resolution stream by this site’s server so the AI can read the frames.</p></div>}
      </div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" data-testid="cam-save" disabled={!edit.name.trim()} onClick={save}>Save</button></div>
    </Modal>}
    {reg && <Modal title={`Register ${reg.id} on backend`} onClose={() => setReg(null)}>
      <p className="text-sm text-slate-300">Sends the stream URL and (optional) credentials directly to your FastAPI backend at <span className="font-mono">{s.settings.backendUrl || '(not set)'}</span>. The backend encrypts credentials with Fernet; this browser does not keep them.</p>
      {s.backend.status !== 'connected' && <div className="mt-3"><Notice tone="warn"><span data-testid="reg-no-backend">No backend is connected, so there is nowhere safe to store camera credentials (they are never kept in this browser). Connect the FastAPI backend in Settings to register RTSP/IP cameras. Without it, HTTPS camera URLs can still be opened directly from Live Monitoring, and phones/webcams work fully in the browser.</span></Notice></div>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2"><Field label="Username"><input className="input" autoComplete="off" value={cred.username} onChange={(e) => setCred({ ...cred, username: e.target.value })} /></Field>
        <Field label="Password"><input className="input" type="password" autoComplete="new-password" value={cred.password} onChange={(e) => setCred({ ...cred, password: e.target.value })} /></Field></div>
      {regMsg && <div className="mt-3"><Notice tone={regMsg.startsWith('Registered') ? 'ok' : 'warn'}>{regMsg}</Notice></div>}
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setReg(null)}>Close</button><button className="btn-primary" onClick={registerBackend} disabled={s.backend.status !== 'connected'} title={s.backend.status !== 'connected' ? 'Connect a backend in Settings first' : ''} data-testid="reg-submit">Register on backend</button></div>
    </Modal>}
  </div>
}
