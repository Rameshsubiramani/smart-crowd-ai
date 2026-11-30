// Optional connection to the Python FastAPI backend (YOLOv8 + ByteTrack + RTSP workers). Falls back to in-browser mode when unavailable.
import { addMeasurement, cameraDisconnected, getState, log, setState } from './store'

let ws: WebSocket | null = null
let retry: ReturnType<typeof setTimeout> | undefined
export const backendBase = () => getState().settings.backendUrl.replace(/\/+$/, '')

export async function backendLogin(username: string, password: string) {
  const body = new URLSearchParams({ username, password })
  const r = await fetch(backendBase() + '/api/auth/token', { method: 'POST', body })
  if (!r.ok) throw new Error(`Login failed (${r.status})`)
  const j = await r.json(); setState((s) => ({ backend: { ...s.backend, token: j.access_token } })); return j.access_token as string
}
export async function backendHealth() {
  const r = await fetch(backendBase() + '/api/health', { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error('HTTP ' + r.status); return r.json()
}
export async function backendFetch(path: string, init: RequestInit = {}) {
  const token = getState().backend.token
  const r = await fetch(backendBase() + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) } })
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`); return r.json()
}
export function connectBackend() {
  disconnectBackend(false)
  const base = backendBase(); if (!base) { setState({ backend: { status: 'error', message: 'No backend URL set' } }); return }
  const token = getState().backend.token || ''
  setState((s) => ({ backend: { ...s.backend, status: 'connecting', message: undefined } }))
  try {
    ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws/live' + (token ? `?token=${encodeURIComponent(token)}` : ''))
  } catch (e) { setState((s) => ({ backend: { ...s.backend, status: 'error', message: String(e) } })); return }
  ws.onopen = () => { setState((s) => ({ backend: { ...s.backend, status: 'connected', message: 'WebSocket connected' } })); log('system', 'backend-connected', base) }
  ws.onmessage = (ev) => {
    try {
      const m = JSON.parse(ev.data)
      const cams = getState().cameras
      const cam = cams.find((c) => c.backendStreamId === String(m.camera_id) || c.id === String(m.camera_id))
      if (m.type === 'measurement' && cam) addMeasurement({ cameraId: cam.id, count: Number(m.count) || 0, source: 'backend', ts: m.ts ? Date.parse(m.ts) || Date.now() : Date.now(), regions: m.regions, grid: m.grid, fps: m.fps })
      if (m.type === 'camera_status' && cam && m.status === 'offline') cameraDisconnected(cam.id, 'backend', m.reason || 'backend reported offline')
    } catch { /* ignore */ }
  }
  ws.onerror = () => setState((s) => ({ backend: { ...s.backend, status: 'error', message: 'WebSocket error – using in-browser mode' } }))
  ws.onclose = () => { if (getState().settings.backendEnabled) { setState((s) => ({ backend: { ...s.backend, status: 'error', message: 'Disconnected – retrying in 10 s (in-browser mode active)' } })); retry = setTimeout(connectBackend, 10000) } }
}
export function disconnectBackend(update = true) { clearTimeout(retry); if (ws) { ws.onclose = null; ws.close(); ws = null } if (update) setState((s) => ({ backend: { ...s.backend, status: 'off', message: undefined } })) }
export const mjpegUrl = (streamId: string) => `${backendBase()}/api/streams/${encodeURIComponent(streamId)}/mjpeg?token=${encodeURIComponent(getState().backend.token || '')}`
