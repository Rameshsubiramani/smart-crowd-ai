import type { ReactNode } from 'react'
import type { Risk, Source } from '../lib/types'
import { riskColor, riskLabel } from '../lib/risk'

export function RiskBadge({ risk, pulse }: { risk: Risk; pulse?: boolean }) {
  return <span data-risk={risk} className={`chip ${pulse && risk === 'RED' ? 'pulse-red' : ''}`} style={{ background: riskColor[risk] + '26', color: riskColor[risk], border: `1px solid ${riskColor[risk]}66` }}>
    <span className="h-1.5 w-1.5 rounded-full" style={{ background: riskColor[risk] }} />{risk} · {riskLabel[risk]}</span>
}
export function SimBadge({ className = '' }: { className?: string }) {
  return <span data-testid="sim-badge" title="Demo mode – simulated values, not camera measurements or AI inference" className={`chip border border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-300 ${className}`}>SIMULATED</span>
}
const srcLabel: Record<Source, string> = { live: 'LIVE AI', video: 'VIDEO AI', backend: 'BACKEND YOLO', upload: 'IMPORTED', simulated: 'SIMULATED', stream: 'STREAM AI' }
export function SourceBadge({ source }: { source: Source | null }) {
  if (!source) return <span className="chip border border-slate-600 text-slate-400">NO DATA</span>
  if (source === 'simulated') return <SimBadge />
  return <span className="chip border border-emerald-400/50 bg-emerald-500/15 text-emerald-300">{srcLabel[source]}</span>
}
export function Stat({ label, value, sub, icon, tone = 'blue', testid }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'blue' | 'red' | 'amber' | 'green' | 'violet'; testid?: string }) {
  const tones = { blue: 'from-blue-500/20 text-sky-300', red: 'from-red-500/20 text-red-300', amber: 'from-amber-500/20 text-amber-300', green: 'from-emerald-500/20 text-emerald-300', violet: 'from-fuchsia-500/20 text-fuchsia-300' }
  return <div className="card relative overflow-hidden" data-testid={testid}>
    <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${tones[tone].split(' ')[0]} to-transparent opacity-60`} />
    <div className="relative flex items-start justify-between gap-2">
      <div><div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
        <div className="mt-1 font-mono text-2xl font-bold text-white">{value}</div>{sub && <div className="mt-1 text-xs text-slate-400">{sub}</div>}</div>
      {icon && <div className={`rounded-xl bg-navy-800 p-2 ${tones[tone].split(' ')[1]}`}>{icon}</div>}
    </div></div>
}
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-bold text-white" data-testid="page-title">{title}</h1>{subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}</div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}</div>
}
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'sim' | 'ok'; children: ReactNode }) {
  const c = { info: 'border-sky-500/40 bg-sky-500/10 text-sky-200', warn: 'border-amber-500/40 bg-amber-500/10 text-amber-200', sim: 'border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-200', ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' }[tone]
  return <div className={`rounded-xl border px-3 py-2 text-sm ${c}`}>{children}</div>
}
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block"><span className="label">{label}</span>{children}</label> }
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-[2000] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
    <div className="card max-h-[90vh] w-full max-w-lg overflow-auto fade-in" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
      <div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-bold text-white">{title}</h3><button className="btn-ghost btn-xs" onClick={onClose}>✕</button></div>{children}</div></div>
}
