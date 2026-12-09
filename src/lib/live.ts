import { useSyncExternalStore } from 'react'
import { actor, cameraDisconnected, createLinkZone, getState, log, setState } from './store'
import { backendFetch } from './backend'
import { listenForPhone, newPairCode } from './phone'
import type { MediaConnection } from 'peerjs'
import { setView } from './view'

export interface Tile { id: string; kind: 'webcam' | 'sample' | 'backend' | 'phone' | 'link'; linkUrl?: string; pairCode?: string; phoneStatus?: string; direct?: boolean; cameraId: string; deviceId?: string; facingMode?: 'user' | 'environment'; stream?: MediaStream | null; running: boolean; error?: string; label: string }
let tiles: Tile[] = []
const ls = new Set<() => void>()
const emit = () => ls.forEach((l) => l())
export const useTiles = () => useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l) }, () => tiles)
const patch = (id: string, p: Partial<Tile>) => { tiles = tiles.map((t) => (t.id === id ? { ...t, ...p } : t)); emit() }
let n = 0
export function addTile(kind: Tile['kind'] = 'webcam', cameraId?: string) {
  const cams = getState().cameras
  const used = new Set(tiles.map((t) => t.cameraId))
  const cam = cameraId || (kind === 'link' ? (cams.find((c) => c.kind === 'link' && !used.has(c.id))?.id || createLinkZone()) : undefined) || cams.find((c) => (kind === 'backend' ? c.kind === 'ip' || c.kind === 'rtsp' : c.kind !== 'ip' && c.kind !== 'rtsp') && !used.has(c.id))?.id || cams[0]?.id || ''
  const t: Tile = { id: `T${++n}`, kind, cameraId: cam, running: false, label: kind === 'sample' ? 'Sample video feed' : kind === 'backend' ? 'IP / RTSP (backend)' : kind === 'phone' ? 'Phone camera' : kind === 'link' ? 'Video / Live link' : 'Webcam' }
  if (kind === 'link') t.linkUrl = cams.find((c) => c.id === cam)?.kind === 'link' ? cams.find((c) => c.id === cam)?.streamUrl || '' : ''
  tiles = [...tiles, t]; emit()
  if (kind === 'phone') startPhoneListener(t.id)
  return t
}
const phoneHandles: Record<string, { close: () => void; call?: MediaConnection }> = {}
function startPhoneListener(id: string) {
  const code = newPairCode(); patch(id, { pairCode: code, phoneStatus: 'Starting pairing…', error: undefined })
  listenForPhone(code, {
    onStatus: (m) => patch(id, { phoneStatus: m }),
    onError: (m) => patch(id, { error: m }),
    onStream: (stream, call) => { const t = tiles.find((x) => x.id === id); if (!t) { call.close(); return }
      if (phoneHandles[id]) phoneHandles[id].call = call
      patch(id, { stream, running: true, error: undefined, phoneStatus: 'Phone connected', label: 'Phone camera (WebRTC)' }); syncActive(); setView('real')
      log(actor(), 'camera-start', `${t.cameraId} via paired phone camera`) },
    onClose: () => { const t = tiles.find((x) => x.id === id); if (!t) return
      const was = t.running; patch(id, { stream: null, running: false, phoneStatus: 'Phone disconnected – scan the QR code again to reconnect' }); syncActive()
      if (was) cameraDisconnected(t.cameraId, 'live', 'phone stream ended') },
  }).then((h) => { if (tiles.some((x) => x.id === id)) phoneHandles[id] = h; else h.close() }).catch((e) => patch(id, { error: 'Pairing unavailable: ' + String(e?.message || e) }))
}
export function newPhoneCode(id: string) { phoneHandles[id]?.close(); delete phoneHandles[id]; patch(id, { stream: null, running: false }); syncActive(); startPhoneListener(id) }
export function setTileLink(id: string, url: string) { patch(id, { linkUrl: url }) }
export function startLink(id: string) {
  const t = tiles.find((x) => x.id === id); if (!t || !t.linkUrl?.trim()) { patch(id, { error: 'Paste a video or live-stream link first.' }); return }
  const url = t.linkUrl.trim(); patch(id, { linkUrl: url, running: true, error: undefined }); syncActive(); setView('real')
  setState((s) => ({ cameras: s.cameras.map((c) => (c.id === t.cameraId && c.kind === 'link' ? { ...c, streamUrl: url } : c)) }))
  log(actor(), 'camera-start', `${t.cameraId} via link ${url.slice(0, 120)}`)
}
export function setDirect(id: string, on: boolean) { patch(id, { direct: on, running: on, error: undefined }); syncActive()
  const t = tiles.find((x) => x.id === id); if (t && on) { setView('real'); log(actor(), 'camera-start', `${t.cameraId} direct browser stream`) }
}
export function setTileCamera(id: string, cameraId: string) {
  const t = tiles.find((x) => x.id === id); const c = getState().cameras.find((x) => x.id === cameraId)
  patch(id, { cameraId, ...(t?.kind === 'link' && !t.running && c?.kind === 'link' && c.streamUrl ? { linkUrl: c.streamUrl } : {}) }); syncActive()
}
export function setTileDevice(id: string, deviceId: string) { patch(id, { deviceId, facingMode: undefined }) }
export async function listVideoDevices() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput') } catch { return [] }
}
function syncActive() {
  const active: Record<string, { cameraId: string; label: string; since: number }> = {}
  const prev = getState().activeStreams
  for (const t of tiles) if (t.running && (t.kind === 'webcam' || t.kind === 'phone' || t.kind === 'link' || (t.kind === 'backend' && t.direct))) active[t.id] = { cameraId: t.cameraId, label: t.label, since: prev[t.id]?.since || Date.now() }
  setState({ activeStreams: active })
}
export async function startTile(id: string) {
  const t = tiles.find((x) => x.id === id); if (!t) return
  if (t.kind === 'phone') return
  if (t.kind === 'link') { startLink(id); return }
  if (t.kind === 'backend') {
    const cam = getState().cameras.find((c) => c.id === t.cameraId)
    if (getState().backend.status !== 'connected' || !cam?.backendStreamId) { patch(id, { error: 'Requires backend: connect it in Settings and register this camera on the backend.' }); return }
    try { await backendFetch(`/api/streams/${cam.backendStreamId}/start`, { method: 'POST' }); patch(id, { running: true, error: undefined }); log(actor(), 'stream-start', `${cam.id} → backend #${cam.backendStreamId}`) }
    catch (e) { patch(id, { error: 'Backend could not start stream: ' + (e as Error).message }) }
    return
  }
  if (t.kind !== 'webcam') { patch(id, { running: true, error: undefined }); return }
  if (!navigator.mediaDevices?.getUserMedia) { patch(id, { error: 'Camera API not available (needs HTTPS and a supported browser).' }); return }
  try {
    t.stream?.getTracks().forEach((k) => k.stop())
    const video: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 } }
    if (t.deviceId) video.deviceId = { exact: t.deviceId }; else if (t.facingMode) video.facingMode = t.facingMode
    const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false })
    const track = stream.getVideoTracks()[0]
    track.addEventListener('ended', () => { if (tiles.find((x) => x.id === id)?.running) { patch(id, { running: false, error: 'Camera disconnected' }); syncActive(); cameraDisconnected(t.cameraId, 'live', 'video track ended') } })
    patch(id, { stream, running: true, error: undefined, label: track.label || 'Webcam', deviceId: track.getSettings().deviceId || t.deviceId })
    syncActive(); setView('real'); log(actor(), 'camera-start', `${t.cameraId} via ${track.label || 'webcam'}`)
  } catch (e) {
    const err = e as DOMException
    const msg = err.name === 'NotAllowedError' ? 'Camera permission denied. Allow camera access in the browser to monitor.' : err.name === 'NotFoundError' || err.name === 'OverconstrainedError' ? 'No matching camera found.' : err.name === 'NotReadableError' ? 'Camera is busy (used by another app or tile).' : String(err.message || err)
    patch(id, { error: msg, running: false }); syncActive()
  }
}
export function stopTile(id: string, reason = 'stopped by user') {
  const t = tiles.find((x) => x.id === id); if (!t) return
  if (t.kind === 'phone') { const was = t.running; patch(id, { stream: null, running: false, phoneStatus: 'Stopped – scan the QR code on the phone again to reconnect' }); syncActive()
    const h = phoneHandles[id]; const c = h?.call; if (h) h.call = undefined; c?.close(); if (was) log(actor(), 'camera-stop', `${t.cameraId} phone (${reason})`); return }
  if (t.kind === 'link') { const was = t.running; patch(id, { running: false }); syncActive(); if (was) log(actor(), 'camera-stop', `${t.cameraId} link (${reason})`); return }
  t.stream?.getTracks().forEach((k) => k.stop())
  if (t.kind === 'backend' && t.direct) { patch(id, { running: false, direct: false }); syncActive(); return }
  if (t.kind === 'backend' && t.running) { const cam = getState().cameras.find((c) => c.id === t.cameraId); if (cam?.backendStreamId) backendFetch(`/api/streams/${cam.backendStreamId}/stop`, { method: 'POST' }).catch(() => {}) }
  patch(id, { stream: null, running: false }); syncActive()
  if (t.kind === 'webcam') { setState((s) => ({ cameras: s.cameras.map((c) => (c.id === t.cameraId ? { ...c, status: 'idle' } : c)) })); log(actor(), 'camera-stop', `${t.cameraId} (${reason})`) }
}
export async function switchTile(id: string) {
  const t = tiles.find((x) => x.id === id); if (!t || t.kind !== 'webcam') return
  const devs = await listVideoDevices()
  if (devs.length > 1 && devs[0].deviceId) { const i = devs.findIndex((d) => d.deviceId === t.deviceId); patch(id, { deviceId: devs[(i + 1) % devs.length].deviceId, facingMode: undefined }) }
  else patch(id, { deviceId: undefined, facingMode: t.facingMode === 'environment' ? 'user' : 'environment' })
  if (t.running) await startTile(id)
}
export function setFacing(id: string, facingMode: 'user' | 'environment') { patch(id, { facingMode, deviceId: undefined }) }
export function removeTile(id: string) { stopTile(id, 'tile removed'); phoneHandles[id]?.close(); delete phoneHandles[id]; tiles = tiles.filter((t) => t.id !== id); emit(); syncActive() }
export function stopAll() { for (const t of tiles) if (t.running) stopTile(t.id, 'stop all') }
