import { useSyncExternalStore } from 'react'
import { useStore } from './store'
import { SimBadge } from '../components/ui'

/** Global data-view switch: 'real' = live/video/backend AI measurements, 'simulated' = demo data. They are never combined. */
let view: 'real' | 'simulated' = (sessionStorage.getItem('sca-view') as 'real' | 'simulated') || 'simulated' // demo mode opens on the (labelled) simulated view; starting a camera switches to real
const ls = new Set<() => void>()
export function setView(v: 'real' | 'simulated') { view = v; sessionStorage.setItem('sca-view', v); ls.forEach((l) => l()) }
export function useView() {
  const v = useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l) }, () => view)
  const demo = useStore((s) => s.settings.demoMode)
  return !demo && v === 'simulated' ? 'real' : v
}
export function ViewToggle() {
  const v = useView(); const demo = useStore((s) => s.settings.demoMode)
  return <div className="inline-flex items-center gap-1 rounded-xl border border-navy-600 bg-navy-850 p-1 text-xs" data-testid="view-toggle">
    <button data-testid="view-real" className={`rounded-lg px-2.5 py-1 font-semibold ${v === 'real' ? 'bg-emerald-600 text-white' : 'text-slate-400'}`} onClick={() => setView('real')}>Real AI measurements</button>
    <button data-testid="view-sim" disabled={!demo} title={demo ? '' : 'Enable demo mode in Settings'} className={`rounded-lg px-2.5 py-1 font-semibold disabled:opacity-40 ${v === 'simulated' ? 'bg-fuchsia-600 text-white' : 'text-slate-400'}`} onClick={() => setView('simulated')}>Simulated (demo)</button>
  </div>
}
export function ViewNote() {
  const v = useView()
  return v === 'simulated'
    ? <div className="mb-4 flex items-center gap-2 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 px-3 py-2 text-sm text-fuchsia-200" data-testid="sim-note"><SimBadge />All values on this view are SIMULATED demo data – not camera measurements and not AI inference.</div>
    : <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-200" data-testid="real-note">Showing only <b>real</b> measurements from AI detection (live cameras, processed videos, backend YOLO or imported data). Start a camera or process a video to populate.</div>
}
