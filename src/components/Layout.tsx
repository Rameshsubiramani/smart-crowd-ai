import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Activity, Bell, Camera, FileChartColumn, Flame, FlaskConical, LayoutDashboard, LogOut, Map, MapPin, Menu, Route, ScanSearch, Server, Settings, TrendingUp, Upload, Users, Video, X } from 'lucide-react'
import { can, currentUser, ensureSimulatedHistory, logout, simulateTick, useStore, type PageKey } from '../lib/store'
import { connectBackend, disconnectBackend } from '../lib/backend'
import { stopAll } from '../lib/live'
import LiveWall from '../pages/Live'

export const NAV: { key: PageKey; to: string; label: string; icon: ReactNode }[] = [
  { key: 'dashboard', to: '/dashboard', label: 'Command Center', icon: <LayoutDashboard size={17} /> },
  { key: 'locations', to: '/locations', label: 'Locations', icon: <MapPin size={17} /> },
  { key: 'cameras', to: '/cameras', label: 'Cameras', icon: <Camera size={17} /> },
  { key: 'live', to: '/live', label: 'Live Monitoring', icon: <Video size={17} /> },
  { key: 'upload', to: '/upload', label: 'Video Processing', icon: <Upload size={17} /> },
  { key: 'detection', to: '/detection', label: 'AI Human Detection', icon: <ScanSearch size={17} /> },
  { key: 'heatmap', to: '/heatmap', label: 'Density Heatmap', icon: <Flame size={17} /> },
  { key: 'map', to: '/map', label: 'Multi-Area Map', icon: <Map size={17} /> },
  { key: 'prediction', to: '/prediction', label: 'Congestion Prediction', icon: <TrendingUp size={17} /> },
  { key: 'alerts', to: '/alerts', label: 'Alert Management', icon: <Bell size={17} /> },
  { key: 'diversion', to: '/diversion', label: 'Crowd Diversion', icon: <Route size={17} /> },
  { key: 'reports', to: '/reports', label: 'Analytics & Reports', icon: <FileChartColumn size={17} /> },
  { key: 'research', to: '/research', label: 'Research Evaluation', icon: <FlaskConical size={17} /> },
  { key: 'users', to: '/users', label: 'User Management', icon: <Users size={17} /> },
  { key: 'settings', to: '/settings', label: 'Settings', icon: <Settings size={17} /> },
]

export default function Layout() {
  const user = useStore((s) => currentUser(s))
  const demo = useStore((s) => s.settings.demoMode)
  const backendEnabled = useStore((s) => s.settings.backendEnabled)
  const backend = useStore((s) => s.backend)
  const active = useStore((s) => Object.keys(s.activeStreams).length)
  const activeAlerts = useStore((s) => s.alerts.filter((a) => a.status === 'active' && (s.settings.demoMode || a.source !== 'simulated')).length)
  const loc = useLocation(); const nav = useNavigate(); const [open, setOpen] = useState(false)
  const [clock, setClock] = useState(Date.now())
  useEffect(() => { const i = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(i) }, [])
  useEffect(() => { if (!demo) return; ensureSimulatedHistory(); simulateTick(); const i = setInterval(simulateTick, 5000); return () => clearInterval(i) }, [demo])
  useEffect(() => { if (backendEnabled) connectBackend(); else disconnectBackend(); return () => disconnectBackend(false) }, [backendEnabled])
  useEffect(() => setOpen(false), [loc.pathname])
  const onLive = loc.pathname === '/live'
  const canLive = can('live', user || undefined)

  return <div className="flex min-h-screen">
    <aside className={`fixed inset-y-0 left-0 z-[1100] w-64 transform border-r border-navy-700/70 bg-navy-900/95 backdrop-blur transition lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="flex items-center gap-3 border-b border-navy-700/70 px-4 py-4">
        <img src="./logo.svg" className="h-10 w-10" alt="" />
        <div><div className="text-[15px] font-extrabold tracking-wide text-white">SMART CROWD <span className="text-sky-400">AI</span></div>
          <div className="text-[11px] text-slate-400">Intelligent Vision. Safer Crowds.</div></div>
        <button className="btn-ghost btn-xs ml-auto lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu"><X size={14} /></button>
      </div>
      <nav className="h-[calc(100vh-140px)] space-y-0.5 overflow-y-auto p-2" data-testid="sidebar">
        {NAV.filter((n) => can(n.key, user || undefined)).map((n) => (
          <NavLink key={n.key} to={n.to} data-testid={`nav-${n.key}`} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${isActive ? 'bg-accent/20 text-white ring-1 ring-accent/40' : 'text-slate-400 hover:bg-navy-800 hover:text-slate-100'}`}>
            {n.icon}<span>{n.label}</span>
            {n.key === 'alerts' && activeAlerts > 0 && <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{activeAlerts > 99 ? '99+' : activeAlerts}</span>}
            {n.key === 'live' && active > 0 && <span className="ml-auto h-2 w-2 rounded-full bg-red-500 blink" />}
          </NavLink>))}
      </nav>
      <div className="absolute bottom-0 w-full border-t border-navy-700/70 p-3 text-xs">
        <div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/30 font-bold text-sky-200">{user?.name[0]}</div>
          <div className="min-w-0"><div className="truncate font-semibold text-slate-200" data-testid="current-user">{user?.name}</div><div className="uppercase tracking-wider text-slate-500" data-testid="current-role">{user?.role === 'officer' ? 'Security Officer' : user?.role === 'admin' ? 'Administrator' : 'Viewer'}</div></div>
          <button className="btn-ghost btn-xs ml-auto" data-testid="logout" title="Sign out" onClick={() => { stopAll(); logout(); nav('/login') }} aria-label="Sign out"><LogOut size={14} /></button></div>
      </div>
    </aside>
    <div className="flex min-w-0 flex-1 flex-col lg:pl-64">
      <header className="sticky top-0 z-[1000] flex flex-wrap items-center gap-2 border-b border-navy-700/70 bg-navy-950/95 px-4 py-2.5 backdrop-blur">
        <button className="btn-ghost btn-xs lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={16} /></button>
        <div className="hidden items-center gap-2 text-xs text-slate-400 md:flex"><Activity size={14} className="text-sky-400" /> Smart City Command Center</div>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
          {demo && <span data-testid="demo-banner" className="chip border border-fuchsia-400/50 bg-fuchsia-500/15 text-fuchsia-300" title="Demo mode generates SIMULATED readings for cameras without a live AI feed"><span className="sm:hidden">DEMO · SIMULATED</span><span className="hidden sm:inline">DEMO MODE · SIMULATED DATA SHOWN WITH LABELS</span></span>}
          <span data-testid="camera-indicator" className={`chip border ${active ? 'border-red-500/60 bg-red-500/15 text-red-300' : 'border-slate-600 text-slate-400'}`}>
            <span className={`h-2 w-2 rounded-full ${active ? 'bg-red-500 blink' : 'bg-slate-500'}`} />{active ? <><span className="sm:hidden">CAM · {active}</span><span className="hidden sm:inline">CAMERA ACTIVE · {active}</span></> : <><span className="sm:hidden">NO CAM</span><span className="hidden sm:inline">NO CAMERA ACTIVE</span></>}</span>
          <span className={`chip border ${backend.status === 'connected' ? 'border-emerald-500/50 text-emerald-300' : 'border-slate-600 text-slate-400'}`} title={backend.message}><Server size={11} /><span className="hidden min-[400px]:inline">{backend.status === 'connected' ? 'BACKEND LIVE' : 'IN-BROWSER AI'}</span></span>
          <span className="hidden font-mono text-slate-400 sm:inline">{new Date(clock).toLocaleString('en-IN', { hour12: false })}</span>
        </div>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-6">
        {(!onLive || !canLive) && <Suspense fallback={<div className="muted">Loading…</div>}><Outlet /></Suspense>}
        {canLive && <div className={onLive ? '' : 'pointer-events-none fixed -left-[10000px] top-0 w-[900px] opacity-0'} aria-hidden={!onLive} inert={!onLive}><LiveWall /></div>}
      </main>
      <footer className="border-t border-navy-800 px-6 py-3 text-[11px] text-slate-500">SMART CROWD AI · No facial recognition · Video is processed locally in your browser and is not uploaded or stored · Prototype for research & demonstration</footer>
    </div>
  </div>
}
