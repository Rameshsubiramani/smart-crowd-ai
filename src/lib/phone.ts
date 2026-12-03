// Phone-as-camera pairing over WebRTC (PeerJS public signalling broker). Video flows peer-to-peer from the phone
// to this dashboard and is analysed here by the in-browser detector. Nothing is uploaded or recorded.
import type { DataConnection, MediaConnection, Peer as PeerT } from 'peerjs'

export const PEER_OPTS = { debug: 0, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] } }
export const newPairCode = () => 'sca-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('')
export const phoneUrl = (code: string) => `${location.origin}${location.pathname}#/phone/${code}`

async function PeerCls() { return (await import('peerjs')).Peer }

/** Dashboard side: listen on `code`, receive one phone stream at a time. */
export async function listenForPhone(code: string, h: { onStream: (s: MediaStream, call: MediaConnection) => void; onClose: () => void; onStatus: (m: string) => void; onError: (m: string) => void }) {
  const Peer = await PeerCls()
  const peer: PeerT = new Peer(code, PEER_OPTS)
  let current: MediaConnection | null = null
  peer.on('open', () => h.onStatus('Waiting for phone – scan the QR code'))
  peer.on('call', (call) => {
    current?.close(); current = call
    h.onStatus('Phone connecting…')
    call.answer()
    call.on('stream', (s) => h.onStream(s, call))
    const since = Date.now()
    const watch = setInterval(() => { const st = call.peerConnection?.connectionState
      if (st === 'connected') { clearInterval(watch); h.onStatus('Phone connected') }
      if (st === 'failed' || (st !== 'connected' && Date.now() - since > 30000)) { clearInterval(watch); h.onError('Phone could not connect (network blocks peer-to-peer video). Put the phone and computer on the same Wi-Fi or phone hotspot, then tap “New pairing code”.'); call.close() } }, 500)
    call.on('close', () => clearInterval(watch))
    call.on('close', () => { if (current === call) { current = null; h.onClose() } })
    call.on('error', (e) => h.onError(String(e?.message || e)))
  })
  peer.on('connection', (c: DataConnection) => c.on('data', () => {}))
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect() })
  peer.on('error', (e) => h.onError(e.type === 'unavailable-id' ? 'Pairing code already in use – remove this tile and add a new phone camera.' : e.type === 'network' || e.type === 'server-error' ? 'Signalling server unreachable – check the internet connection.' : String(e.message || e)))
  return { close: () => { current?.close(); peer.destroy() } }
}

/** Phone side: call the dashboard with a local camera stream. */
export async function callDashboard(code: string, stream: MediaStream, h: { onConnected: () => void; onClose: () => void; onError: (m: string) => void }) {
  const Peer = await PeerCls()
  const peer: PeerT = new Peer(PEER_OPTS)
  let call: MediaConnection | null = null
  await new Promise<void>((res, rej) => { peer.on('open', () => res()); peer.on('error', (e) => rej(e)) })
  call = peer.call(code, stream)
  let connected = false
  const onState = () => { const st: string | undefined = call?.peerConnection?.connectionState || call?.peerConnection?.iceConnectionState
    if (!connected && (st === 'connected' || st === 'completed')) { connected = true; h.onConnected() }
    if (st === 'failed' || (!connected && Date.now() - since > 30000)) { clearInterval(t); h.onError('Connection failed – put the phone and computer on the same Wi-Fi / hotspot and try again.'); call?.close() } }
  const since = Date.now()
  const t = setInterval(onState, 400)
  call.on('close', () => { clearInterval(t); h.onClose() })
  call.on('error', (e) => h.onError(String(e?.message || e)))
  peer.on('error', (e) => h.onError(e.type === 'peer-unavailable' ? 'Dashboard not found – keep the Live Monitoring page open on the computer and rescan the QR code.' : String(e.message || e)))
  return {
    replaceTrack: async (track: MediaStreamTrack) => { const s = call?.peerConnection?.getSenders().find((x) => x.track?.kind === 'video'); await s?.replaceTrack(track) },
    close: () => { clearInterval(t); call?.close(); peer.destroy() },
  }
}
