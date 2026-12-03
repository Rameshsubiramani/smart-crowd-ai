import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { can, currentUser, useStore, type PageKey } from './lib/store'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'

const Locations = lazy(() => import('./pages/Locations'))
const Cameras = lazy(() => import('./pages/Cameras'))
const VideoUpload = lazy(() => import('./pages/VideoUpload'))
const Detection = lazy(() => import('./pages/Detection'))
const Heatmap = lazy(() => import('./pages/Heatmap'))
const MapPage = lazy(() => import('./pages/MapPage'))
const Prediction = lazy(() => import('./pages/Prediction'))
const Alerts = lazy(() => import('./pages/Alerts'))
const Diversion = lazy(() => import('./pages/Diversion'))
const Reports = lazy(() => import('./pages/Reports'))
const Research = lazy(() => import('./pages/Research'))
const UsersPage = lazy(() => import('./pages/Users'))
const SettingsPage = lazy(() => import('./pages/Settings'))
const PhoneCam = lazy(() => import('./pages/PhoneCam'))

function Guard({ page, children }: { page: PageKey; children: ReactNode }) {
  const user = useStore((s) => currentUser(s))
  if (!user) return <Navigate to="/login" replace />
  if (!can(page, user)) return <div className="card mx-auto mt-16 max-w-md text-center" data-testid="access-denied"><div className="text-4xl">🔒</div><h2 className="mt-2 text-lg font-bold text-white">Access denied</h2><p className="mt-1 text-sm text-slate-400">Your role ({user.role}) is not permitted to open this page. Contact an administrator.</p></div>
  return <>{children}</>
}
const pages: [PageKey, string, ReactNode][] = [
  ['dashboard', '/dashboard', <Dashboard />], ['locations', '/locations', <Locations />], ['cameras', '/cameras', <Cameras />], ['live', '/live', null],
  ['upload', '/upload', <VideoUpload />], ['detection', '/detection', <Detection />], ['heatmap', '/heatmap', <Heatmap />], ['map', '/map', <MapPage />],
  ['prediction', '/prediction', <Prediction />], ['alerts', '/alerts', <Alerts />], ['diversion', '/diversion', <Diversion />], ['reports', '/reports', <Reports />],
  ['research', '/research', <Research />], ['users', '/users', <UsersPage />], ['settings', '/settings', <SettingsPage />],
]
export default function App() {
  const user = useStore((s) => currentUser(s))
  return <Routes>
    <Route path="/phone/:code" element={<Suspense fallback={<div className="p-6 text-slate-400">Loading…</div>}><PhoneCam /></Suspense>} />
    <Route path="/login" element={user ? <Navigate to="/dashboard" replace /> : <Login />} />
    <Route element={user ? <Layout /> : <Navigate to="/login" replace />}>
      {pages.map(([k, p, el]) => <Route key={k} path={p} element={<Guard page={k}>{el}</Guard>} />)}
    </Route>
    <Route path="*" element={<Navigate to={user ? '/dashboard' : '/login'} replace />} />
  </Routes>
}
