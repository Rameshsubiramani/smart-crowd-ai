import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock, ShieldCheck } from 'lucide-react'
import { login } from '../lib/store'
import { demoAccounts } from '../lib/seed'

export default function Login() {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const submit = async (user = u, pass = p) => { setBusy(true); setErr(''); const ok = await login(user, pass); setBusy(false); if (ok) nav('/dashboard'); else setErr('Invalid username or password.') }
  return <div className="flex min-h-screen items-center justify-center p-4">
    <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-navy-700 bg-navy-900/80 shadow-2xl md:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-gradient-to-br from-blue-700/40 via-navy-850 to-navy-950 p-10 md:flex">
        <div className="flex items-center gap-3"><img src="./logo.svg" className="h-12 w-12" alt="" /><div className="text-xl font-extrabold text-white">SMART CROWD <span className="text-sky-400">AI</span></div></div>
        <div><h1 className="text-4xl font-extrabold leading-tight text-white">Intelligent Vision.<br /><span className="text-sky-400">Safer Crowds.</span></h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">Multi-location, multi-camera crowd monitoring with real deep-learning person detection, density heatmaps, LSTM/GRU congestion prediction, intelligent alerts and verified crowd diversion.</p>
          <ul className="mt-6 space-y-2 text-sm text-slate-300">{['Real in-browser AI (TensorFlow.js) + Python YOLOv8/ByteTrack backend', 'Role-based access: Administrator · Security Officer · Viewer', 'No facial recognition · video stays on your device'].map((t) => <li key={t} className="flex gap-2"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-400" />{t}</li>)}</ul></div>
        <div className="text-xs text-slate-500">Prototype for research & public-safety demonstration</div>
      </div>
      <form className="p-8 md:p-10" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <div className="mb-6 md:hidden"><div className="text-xl font-extrabold text-white">SMART CROWD <span className="text-sky-400">AI</span></div><div className="text-xs text-slate-400">Intelligent Vision. Safer Crowds.</div></div>
        <h2 className="flex items-center gap-2 text-2xl font-bold text-white"><Lock size={20} className="text-sky-400" />Secure sign in</h2>
        <p className="mt-1 text-sm text-slate-400">Authorised personnel only. All access is logged.</p>
        <div className="mt-6 space-y-4">
          <label className="block"><span className="label">Username</span><input className="input" data-testid="login-user" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" /></label>
          <label className="block"><span className="label">Password</span><input className="input" type="password" data-testid="login-pass" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" /></label>
          {err && <div className="text-sm text-red-400" data-testid="login-error">{err}</div>}
          <button className="btn-primary w-full" disabled={busy} data-testid="login-submit">{busy ? 'Signing in…' : 'Sign in'}</button>
        </div>
        <div className="mt-8 rounded-2xl border border-navy-700 bg-navy-850 p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Demo accounts (one click)</div>
          <div className="grid gap-2">{demoAccounts.map((a) => <button type="button" key={a.username} data-testid={`demo-${a.username}`} className="btn-ghost justify-between" onClick={() => { setU(a.username); setP(a.password); submit(a.username, a.password) }}>
            <span>{a.role === 'admin' ? 'Administrator' : a.role === 'officer' ? 'Security Officer' : 'Viewer'}</span><span className="font-mono text-xs text-slate-400">{a.username} / {a.password}</span></button>)}</div>
        </div>
      </form>
    </div>
  </div>
}
