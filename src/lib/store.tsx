import { useRef, useSyncExternalStore } from 'react'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import type { ActivityLog, Alert, AlertType, Camera, DiversionRoute, Location, Measurement, Notification, PredictionRecord, ResearchResult, Restriction, Risk, Settings, Source, User } from './types'
import { defaultSettings, demoAccounts, seedCameras, seedLocations, seedRoutes } from './seed'
import { classify, recommendedAction, riskIdx } from './risk'
import { mean, sha256, std, uid } from './util'

export interface State {
  users: User[]; locations: Location[]; cameras: Camera[]; measurements: Measurement[]; alerts: Alert[]
  routes: DiversionRoute[]; restrictions: Restriction[]; notifications: Notification[]; logs: ActivityLog[]
  predictions: PredictionRecord[]; research: ResearchResult[]; settings: Settings
  sessionUserId: string | null
  /** runtime only */
  activeStreams: Record<string, { cameraId: string; label: string; since: number }>
  backend: { status: 'off' | 'connecting' | 'connected' | 'error'; message?: string; token?: string }
}
const LS = 'sca-state-v1', SESSION = 'sca-session'
let state: State
const listeners = new Set<() => void>()
const emit = () => { listeners.forEach((l) => l()); scheduleSave() }
export const getState = () => state
export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...p }; emit()
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** Selector results are cached per state version (selectors must depend only on state). */
export function useStore<T>(sel: (s: State) => T): T {
  const ref = useRef<{ s?: State; v?: T }>({})
  return useSyncExternalStore(subscribe, () => { if (ref.current.s !== state) ref.current = { s: state, v: sel(state) }; return ref.current.v as T })
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
let lastSavedMeasurements: Measurement[] | null = null
function saveNow() {
  clearTimeout(saveTimer); saveTimer = undefined
  if (!state) return
  const { measurements, activeStreams, backend, sessionUserId, ...rest } = state
  try { localStorage.setItem(LS, JSON.stringify(rest)) } catch { /* quota */ }
  if (measurements !== lastSavedMeasurements) { lastSavedMeasurements = measurements; idbSet('sca-measurements', measurements).catch(() => {}) }
}
function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(saveNow, 600)
}
// Never lose a pending save (e.g. a reload right after signing in) – flush when the page is hidden or closed.
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { if (saveTimer) saveNow() })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveTimer) saveNow() })
}

export async function hashPassword(password: string, salt: string) { return sha256(salt + ':' + password) }

export async function loadState() {
  let saved: Partial<State> = {}
  try { const v = JSON.parse(localStorage.getItem(LS) || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) saved = v } catch { saved = {} }
  if (!saved.settings || typeof saved.settings !== 'object') saved.settings = undefined
  for (const k of ['locations', 'cameras', 'alerts', 'routes', 'restrictions', 'notifications', 'logs', 'predictions', 'research'] as const) if (saved[k] !== undefined && !Array.isArray(saved[k])) delete saved[k]
  let users = Array.isArray(saved.users) ? saved.users.filter((u) => u && typeof u === 'object' && typeof u.id === 'string' && typeof u.username === 'string' && typeof u.salt === 'string' && typeof u.hash === 'string') : []
  if (!users.length) {
    users = await Promise.all(demoAccounts.map(async (a) => { const salt = uid(); return {
      id: uid('U-'), username: a.username, name: a.name, role: a.role, email: a.email, salt, hash: await hashPassword(a.password, salt).catch(() => 'sha-unavailable'),
      assignedLocations: 'assigned' in a ? a.assigned! : [], active: true, createdAt: Date.now() } as User }))
  }
  const settings: Settings = { ...defaultSettings, ...(saved.settings || {}), thresholds: { ...defaultSettings.thresholds, ...(saved.settings?.thresholds || {}) } }
  // v2 detector upgrade: move saved COCO-SSD settings to the new YOLO default once (the user can switch back in AI Human Detection).
  if ((settings.detectorVersion || 1) < 2) { settings.modelBase = defaultSettings.modelBase; settings.minConfidence = defaultSettings.minConfidence; settings.smoothCounts = true; settings.detectorVersion = 2 }
  let measurements: Measurement[] = []
  // IndexedDB can hang (private mode, blocked storage, a stuck upgrade in another tab) – never let it hold back the login page.
  try { const m = await Promise.race([idbGet('sca-measurements'), new Promise((r) => setTimeout(r, 3000))]); measurements = Array.isArray(m) ? (m as Measurement[]) : [] } catch { measurements = [] }
  const cutoff = Date.now() - settings.retentionDays * 86400e3
  measurements = measurements.filter((m) => m.ts >= cutoff)
  lastSavedMeasurements = measurements
  let sessionUserId: string | null = null
  try { const s = JSON.parse(localStorage.getItem(SESSION) || 'null'); if (s && s.exp > Date.now() && users.some((u) => u.id === s.uid && u.active)) sessionUserId = s.uid } catch { /* */ }
  state = {
    users, locations: saved.locations || seedLocations,
    cameras: (saved.cameras || seedCameras).map((c) => ({ ...c, status: c.kind === 'ip' || c.kind === 'rtsp' ? (c.status === 'online' ? 'requires-backend' : c.status === 'error' ? 'error' : 'requires-backend') : 'idle' })),
    measurements, alerts: saved.alerts || [], routes: saved.routes || seedRoutes, restrictions: saved.restrictions || [],
    notifications: saved.notifications || [], logs: saved.logs || [], predictions: saved.predictions || [], research: saved.research || [],
    settings, sessionUserId, activeStreams: {}, backend: { status: 'off' },
  }
}

// ---------- auth / RBAC ----------
export const currentUser = (s: State = state) => s.users.find((u) => u.id === s.sessionUserId) || null
export async function login(username: string, password: string) {
  const u = state.users.find((x) => x.username.toLowerCase() === username.trim().toLowerCase())
  if (!u || !u.active || (await hashPassword(password, u.salt)) !== u.hash) { log(username || 'unknown', 'login-failed'); return false }
  localStorage.setItem(SESSION, JSON.stringify({ uid: u.id, exp: Date.now() + 8 * 3600e3 }))
  setState({ sessionUserId: u.id }); log(u.username, 'login', `role=${u.role}`); saveNow(); return true
}
export function logout() { const u = currentUser(); if (u) log(u.username, 'logout'); localStorage.removeItem(SESSION); setState({ sessionUserId: null }) }
export function log(user: string, action: string, detail?: string) {
  const entry: ActivityLog = { id: uid('L-'), ts: Date.now(), user, action, detail }
  state = { ...state, logs: [entry, ...state.logs].slice(0, 2000) }; emit()
}
export const actor = () => currentUser()?.username || 'system'

export type PageKey = 'dashboard' | 'locations' | 'cameras' | 'live' | 'upload' | 'detection' | 'heatmap' | 'map' | 'prediction' | 'alerts' | 'diversion' | 'reports' | 'research' | 'users' | 'settings'
export const ACCESS: Record<PageKey, User['role'][]> = {
  dashboard: ['admin', 'officer', 'viewer'], locations: ['admin'], cameras: ['admin'], live: ['admin', 'officer'], upload: ['admin', 'officer'],
  detection: ['admin', 'officer'], heatmap: ['admin', 'officer', 'viewer'], map: ['admin', 'officer', 'viewer'], prediction: ['admin', 'officer', 'viewer'],
  alerts: ['admin', 'officer'], diversion: ['admin', 'officer'], reports: ['admin', 'officer', 'viewer'], research: ['admin', 'officer'], users: ['admin'], settings: ['admin'],
}
export const can = (page: PageKey, u = currentUser()) => !!u && ACCESS[page].includes(u.role)
/** Locations visible to the user: officers only see assigned locations (if any assigned). */
export function visibleLocations(s: State = state) {
  const u = currentUser(s)
  if (u?.role === 'officer' && u.assignedLocations.length) return s.locations.filter((l) => u.assignedLocations.includes(l.id))
  return s.locations
}

// ---------- measurements ----------
export const isReal = (src: Source) => src !== 'simulated'
export function cameraCapacityShare(cam: Camera, loc: Location) { return Math.max(1, loc.capacity * Math.min(1, cam.coverageM2 / Math.max(1, loc.areaM2))) }

export function addMeasurement(input: { cameraId: string; count: number; source: Source; ts?: number; regions?: number[]; grid?: [number, number]; fps?: number }, opts: { silent?: boolean } = {}) {
  const cam = state.cameras.find((c) => c.id === input.cameraId); if (!cam) return null
  const loc = state.locations.find((l) => l.id === cam.locationId); if (!loc) return null
  const density = input.count / Math.max(1, cam.coverageM2)
  const occupancyPct = (input.count / cameraCapacityShare(cam, loc)) * 100
  const m: Measurement = { id: uid('M-'), ts: input.ts ?? Date.now(), locationId: loc.id, cameraId: cam.id, count: input.count, density, occupancyPct,
    risk: classify(occupancyPct, density, state.settings.thresholds), source: input.source, regions: input.regions, grid: input.grid, fps: input.fps }
  const ms = state.measurements.length > 60000 ? state.measurements.slice(-50000) : state.measurements
  state = { ...state, measurements: [...ms, m] }
  if (isReal(input.source)) state = { ...state, cameras: state.cameras.map((c) => (c.id === cam.id ? { ...c, lastSeen: m.ts, status: 'online' } : c)) }
  if (!opts.silent) evaluateAlerts(m)
  emit(); return m
}
export function addMeasurementsBulk(list: Measurement[]) { state = { ...state, measurements: [...state.measurements, ...list].sort((a, b) => a.ts - b.ts) }; emit() }

export interface LocStatus { count: number; density: number; occupancyPct: number; risk: Risk; cameras: number; reporting: number; lastTs: number; source: Source | null }
/** Latest per-camera reading (within freshness window) aggregated per location. kind selects real vs simulated – never both. */
export function locationStatus(s: State, locId: string, kind: 'real' | 'simulated', freshMs = 120000): LocStatus {
  const loc = s.locations.find((l) => l.id === locId)!
  const cams = s.cameras.filter((c) => c.locationId === locId)
  const now = Date.now(); let count = 0, cover = 0, lastTs = 0, reporting = 0; let source: Source | null = null
  for (const c of cams) {
    for (let i = s.measurements.length - 1; i >= 0; i--) {
      const m = s.measurements[i]
      if (now - m.ts > freshMs) break
      if (m.cameraId !== c.id || (kind === 'real') !== isReal(m.source)) continue
      count += m.count; cover += c.coverageM2; reporting++; lastTs = Math.max(lastTs, m.ts); source = m.source; break
    }
  }
  const density = cover ? count / cover : 0
  // Occupancy is relative to the capacity share of the zones actually covered by reporting cameras (no extrapolation).
  const occupancyPct = loc && cover ? (count / Math.max(1, loc.capacity * Math.min(1, cover / Math.max(1, loc.areaM2)))) * 100 : 0
  return { count, density, occupancyPct: reporting ? occupancyPct : 0, risk: reporting ? classify(occupancyPct, density, s.settings.thresholds) : 'GREEN', cameras: cams.length, reporting, lastTs, source }
}

// ---------- alerts ----------
function pushAlert(m: Measurement, type: AlertType, description: string, risk: Risk = m.risk) {
  const cd = state.settings.thresholds.cooldownSec * 1000
  if (state.alerts.some((a) => a.type === type && a.cameraId === m.cameraId && a.source === m.source && m.ts - a.ts < cd)) return
  const a: Alert = { id: uid('A-'), ts: m.ts, type, locationId: m.locationId, cameraId: m.cameraId, count: m.count, risk, description, action: recommendedAction[type], source: m.source, status: 'active' }
  state = { ...state, alerts: [a, ...state.alerts].slice(0, 3000) }
}
export function evaluateAlerts(m: Measurement) {
  const t = state.settings.thresholds
  const loc = state.locations.find((l) => l.id === m.locationId)!
  if (m.risk === 'RED') pushAlert(m, 'critical', `Critical congestion: ${m.count} people (${m.occupancyPct.toFixed(0)}% of camera-zone capacity, ${m.density.toFixed(2)} p/m²) at ${loc.name}.`)
  else if (riskIdx(m.risk) >= 2) pushAlert(m, 'density', `Crowd density ${m.density.toFixed(2)} p/m² exceeds configured limit at ${loc.name}.`)
  if (m.occupancyPct >= t.capacityWarnPct) pushAlert(m, 'capacity', `Crowd count approaching capacity: ${m.occupancyPct.toFixed(0)}% (warn at ${t.capacityWarnPct}%).`)
  const hist = state.measurements.filter((x) => x.cameraId === m.cameraId && x.source === m.source && x.id !== m.id)
  const win = hist.filter((x) => m.ts - x.ts <= t.rapidWindowSec * 1000)
  if (win.length) { const base = Math.min(...win.map((x) => x.count)); if (base >= 3 && m.count >= base * (1 + t.rapidIncreasePct / 100) && m.count - base >= 3) pushAlert(m, 'rapid-increase', `Rapid increase: ${base} → ${m.count} people within ${t.rapidWindowSec}s.`) }
  const recent = hist.slice(-120).map((x) => x.count)
  if (recent.length >= 30) { const mu = mean(recent), sd = std(recent); if (sd > 0 && m.count > mu + t.abnormalSigma * sd && m.count - mu >= 3) pushAlert(m, 'abnormal', `Abnormal accumulation: ${m.count} vs recent mean ${mu.toFixed(1)} (σ=${sd.toFixed(1)}).`) }
}
export function cameraDisconnected(cameraId: string, source: Source, reason: string) {
  const cam = state.cameras.find((c) => c.id === cameraId); if (!cam) return
  state = { ...state, cameras: state.cameras.map((c) => (c.id === cameraId ? { ...c, status: 'offline' } : c)) }
  const m = { id: 'x', ts: Date.now(), locationId: cam.locationId, cameraId, count: 0, density: 0, occupancyPct: 0, risk: 'YELLOW' as Risk, source }
  pushAlert(m, 'camera-disconnected', `Camera ${cam.name} (${cam.id}) disconnected: ${reason}.`, 'YELLOW'); emit()
}

// ---------- demo-mode simulator (SIMULATED data only) ----------
const simPhase: Record<string, number> = {}
export function simulatedCount(cam: Camera, loc: Location, ts: number) {
  const share = cameraCapacityShare(cam, loc)
  const ph = (simPhase[cam.id] ??= (parseInt(cam.id.replace(/\D/g, '')) * 1.7) % (Math.PI * 2))
  const h = new Date(ts).getHours() + new Date(ts).getMinutes() / 60
  // Location busy-ness factor so the demo shows a spread of risk levels at any hour.
  const busy = [0.95, 0.6, 1.12, 0.75, 0.55, 0.45, 0.35, 0.8, 1.0, 0.5][(parseInt(loc.id.replace(/\D/g, '')) - 1) % 10] ?? 0.6
  const daily = busy * (0.62 + 0.22 * Math.sin(((h - 9) / 24) * Math.PI * 2) + 0.08 * Math.sin(((h - 18) / 6) * Math.PI * 2))
  const wave = 0.18 * Math.sin(ts / 9e5 + ph) + 0.08 * Math.sin(ts / 2.1e5 + ph * 2)
  const noise = (Math.random() - 0.5) * 0.06
  return Math.max(0, Math.round(share * Math.max(0.03, daily + wave + noise)))
}
export function simulateTick() {
  const ts = Date.now()
  for (const cam of state.cameras) {
    if (Object.values(state.activeStreams).some((a) => a.cameraId === cam.id)) continue
    const loc = state.locations.find((l) => l.id === cam.locationId); if (!loc) continue
    const count = simulatedCount(cam, loc, ts); const { gridRows: R, gridCols: C } = state.settings
    const regions = new Array(R * C).fill(0); const hot = (parseInt(cam.id.replace(/\D/g, '')) * 5) % (R * C)
    for (let i = 0; i < count; i++) { const k = Math.random() < 0.45 ? hot : Math.floor(Math.random() * R * C); regions[k]++ }
    addMeasurement({ cameraId: cam.id, count, source: 'simulated', ts, regions, grid: [R, C] })
  }
}
export function seedSimulatedHistory(hours = 6, stepMin = 1) {
  const now = Date.now(); const out: Measurement[] = []
  for (const cam of state.cameras) {
    const loc = state.locations.find((l) => l.id === cam.locationId); if (!loc) continue
    for (let t = now - hours * 3600e3; t < now - 30e3; t += stepMin * 60e3) {
      const count = simulatedCount(cam, loc, t); const density = count / Math.max(1, cam.coverageM2); const occ = (count / cameraCapacityShare(cam, loc)) * 100
      out.push({ id: uid('M-'), ts: t, locationId: loc.id, cameraId: cam.id, count, density, occupancyPct: occ, risk: classify(occ, density, state.settings.thresholds), source: 'simulated' })
    }
  }
  addMeasurementsBulk(out); return out.length
}
/** Demo mode: make sure a few hours of (labelled) simulated history exist so charts, reports and LSTM/GRU training work for every role. */
export function ensureSimulatedHistory(hours = 6) {
  const old = Date.now() - 65 * 60e3
  if (state.measurements.some((m) => m.source === 'simulated' && m.ts < old)) return 0
  return seedSimulatedHistory(hours)
}
export function clearSimulated() { setState((s) => ({ measurements: s.measurements.filter((m) => m.source !== 'simulated'), alerts: s.alerts.filter((a) => a.source !== 'simulated') })) }
