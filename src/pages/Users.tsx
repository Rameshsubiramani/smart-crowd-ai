import { useState } from 'react'
import { Plus, Pencil, Trash2, Download } from 'lucide-react'
import { Field, Modal, Notice, PageHeader } from '../components/ui'
import { actor, currentUser, hashPassword, log, setState, useStore } from '../lib/store'
import type { Role, User } from '../lib/types'
import { download, fmtTime, toCSV, uid } from '../lib/util'

const roleName: Record<Role, string> = { admin: 'Administrator', officer: 'Security Officer', viewer: 'Viewer' }
export default function Users() {
  const users = useStore((s) => s.users); const locations = useStore((s) => s.locations); const logs = useStore((s) => s.logs); const me = useStore((s) => currentUser(s))
  const [edit, setEdit] = useState<(User & { password?: string }) | null>(null); const [err, setErr] = useState('')
  const save = async () => {
    if (!edit) return; const isNew = !edit.id
    if (!edit.username.trim() || !edit.name.trim()) return setErr('Username and name are required.')
    if (users.some((u) => u.username.toLowerCase() === edit.username.toLowerCase() && u.id !== edit.id)) return setErr('Username already exists.')
    if (isNew && (!edit.password || edit.password.length < 8)) return setErr('Password must be at least 8 characters.')
    let u: User = { ...edit, id: edit.id || uid('U-') }; delete (u as { password?: string }).password
    if (edit.password) { const salt = uid(); u = { ...u, salt, hash: await hashPassword(edit.password, salt) } }
    setState((s) => ({ users: isNew ? [...s.users, u] : s.users.map((x) => (x.id === u.id ? u : x)) })); log(actor(), isNew ? 'user-create' : 'user-update', `${u.username} role=${u.role}`); setEdit(null); setErr('')
  }
  return <div className="fade-in">
    <PageHeader title="User Management" subtitle="Role-based access control: Administrator, Security Officer, Viewer. Officers see only their assigned locations.">
      <button className="btn-primary" data-testid="add-user" onClick={() => setEdit({ id: '', username: '', name: '', role: 'officer', email: '', salt: '', hash: '', assignedLocations: [], active: true, createdAt: Date.now(), password: '' })}><Plus size={15} />Add user</button>
    </PageHeader>
    <Notice>Passwords are stored only as salted SHA-256 hashes in this browser (demo). In production use the FastAPI backend: bcrypt-hashed passwords + JWT access tokens with server-side role checks on every API call.</Notice>
    <div className="card mt-4 overflow-x-auto"><table className="tbl" data-testid="users-table"><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Email</th><th>Assigned locations</th><th>Status</th><th></th></tr></thead>
      <tbody>{users.map((u) => <tr key={u.id}><td className="font-mono">{u.username}</td><td className="text-white">{u.name}</td><td><span className={`chip border ${u.role === 'admin' ? 'border-sky-500/50 text-sky-300' : u.role === 'officer' ? 'border-amber-500/50 text-amber-300' : 'border-slate-500 text-slate-300'}`}>{roleName[u.role]}</span></td><td className="text-xs">{u.email}</td>
        <td className="text-xs">{u.role === 'officer' ? (u.assignedLocations.length ? u.assignedLocations.map((id) => locations.find((l) => l.id === id)?.name || id).join(', ') : 'All') : '—'}</td><td>{u.active ? 'Active' : 'Disabled'}</td>
        <td className="whitespace-nowrap"><button className="btn-ghost btn-xs" data-testid={`edit-user-${u.username}`} onClick={() => setEdit({ ...u, password: '' })} aria-label="Edit" title="Edit"><Pencil size={12} /></button> <button className="btn-ghost btn-xs" disabled={u.id === me?.id} onClick={() => { if (confirm(`Delete ${u.username}?`)) { setState((s) => ({ users: s.users.filter((x) => x.id !== u.id) })); log(actor(), 'user-delete', u.username) } }} aria-label="Delete" title="Delete"><Trash2 size={12} /></button></td></tr>)}</tbody></table></div>
    <div className="card mt-4"><div className="mb-2 flex items-center"><div className="card-title !mb-0">User activity & access log</div><button className="btn-ghost btn-xs ml-auto" data-testid="logs-csv" onClick={() => download(`access-log-${Date.now()}.csv`, toCSV(logs.map((l) => ({ time: fmtTime(l.ts), user: l.user, action: l.action, detail: l.detail || '' }))), 'text/csv')}><Download size={12} />Export</button></div>
      <div className="max-h-80 overflow-auto"><table className="tbl" data-testid="logs-table"><thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th></tr></thead><tbody>{logs.slice(0, 300).map((l) => <tr key={l.id}><td className="font-mono text-xs">{fmtTime(l.ts)}</td><td>{l.user}</td><td className="font-mono text-xs">{l.action}</td><td className="text-xs text-slate-400">{l.detail}</td></tr>)}</tbody></table></div></div>
    {edit && <Modal title={edit.id ? `Edit ${edit.username}` : 'Add user'} onClose={() => setEdit(null)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Username"><input className="input" data-testid="user-username" value={edit.username} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></Field>
        <Field label="Full name"><input className="input" data-testid="user-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <Field label="Email"><input className="input" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
        <Field label="Role"><select className="input" data-testid="user-role" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value as Role })}>{(Object.keys(roleName) as Role[]).map((r) => <option key={r} value={r}>{roleName[r]}</option>)}</select></Field>
        <Field label={edit.id ? 'New password (optional)' : 'Password (min 8)'}><input className="input" type="password" data-testid="user-pass" value={edit.password || ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} autoComplete="new-password" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} />Active</label>
        {edit.role === 'officer' && <div className="sm:col-span-2"><span className="label">Assigned locations (none = all)</span><div className="grid grid-cols-2 gap-1 text-sm">{locations.map((l) => <label key={l.id} className="flex items-center gap-2"><input type="checkbox" checked={edit.assignedLocations.includes(l.id)} onChange={(e) => setEdit({ ...edit, assignedLocations: e.target.checked ? [...edit.assignedLocations, l.id] : edit.assignedLocations.filter((x) => x !== l.id) })} />{l.name}</label>)}</div></div>}
      </div>
      {err && <div className="mt-2 text-sm text-red-400" data-testid="user-err">{err}</div>}
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn-primary" onClick={save} data-testid="user-save">Save</button></div>
    </Modal>}
  </div>
}
