import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Camera, CircleStop, ShieldCheck, SwitchCamera } from 'lucide-react'
import { callDashboard } from '../lib/phone'

type Facing = 'environment' | 'user'
/** Opened on the phone (from the QR code): streams the phone camera to the paired dashboard over WebRTC. */
export default function PhoneCam() {
  const { code = '' } = useParams()
  const vid = useRef<HTMLVideoElement>(null)
  const [stream, setStream] = useState<MediaStream | null>(null); const [facing, setFacing] = useState<Facing>('environment')
  const [status, setStatus] = useState<'idle' | 'starting' | 'connecting' | 'live' | 'ended' | 'error'>('idle'); const [msg, setMsg] = useState('')
  const link = useRef<Awaited<ReturnType<typeof callDashboard>> | null>(null)
  const valid = /^sca-[a-z0-9]{6}$/.test(code)
  const sref = useRef<MediaStream | null>(null); sref.current = stream
  useEffect(() => () => { link.current?.close(); sref.current?.getTracks().forEach((t) => t.stop()) }, [])
  const getCam = (f: Facing) => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: f }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } } })
  const show = (s: MediaStream) => { const v = vid.current; if (v) { v.srcObject = s; v.muted = true; v.setAttribute('playsinline', ''); v.play().catch(() => {}) } }
  const start = async () => {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) { setStatus('error'); setMsg('Camera needs HTTPS and a supported browser (Safari on iPhone, Chrome on Android).'); return }
    setStatus('starting'); setMsg('')
    try {
      const s = await getCam(facing); setStream(s); show(s); setStatus('connecting')
      link.current = await callDashboard(code, s, {
        onConnected: () => setStatus('live'),
        onClose: () => setStatus((x) => (x === 'error' ? x : 'ended')),
        onError: (m) => { setStatus('error'); setMsg(m) },
      })
    } catch (e) {
      const err = e as DOMException; setStatus('error')
      setMsg(err?.name === 'NotAllowedError' ? 'Camera permission denied. On iPhone: Settings → Safari → Camera → Allow, then reload.' : err?.name === 'NotReadableError' ? 'Camera is busy in another app.' : String(err?.message || (e as { type?: string })?.type || e))
    }
  }
  const flip = async () => {
    const f: Facing = facing === 'environment' ? 'user' : 'environment'; setFacing(f)
    if (!stream) return
    try { stream.getVideoTracks().forEach((t) => t.stop()); const s = await getCam(f); const track = s.getVideoTracks()[0]; await link.current?.replaceTrack(track); setStream(s); show(s) }
    catch (e) { setMsg('Could not switch camera: ' + String((e as Error).message || e)) }
  }
  const stop = () => { link.current?.close(); link.current = null; stream?.getTracks().forEach((t) => t.stop()); setStream(null); setStatus('ended') }
  const chip = { idle: ['READY', 'border-slate-500 text-slate-300'], starting: ['OPENING CAMERA', 'border-sky-500 text-sky-300'], connecting: ['CONNECTING TO DASHBOARD', 'border-amber-500 text-amber-300'], live: ['LIVE · STREAMING TO DASHBOARD', 'border-red-500 text-red-300'], ended: ['STOPPED', 'border-slate-500 text-slate-300'], error: ['ERROR', 'border-red-500 text-red-300'] }[status]
  return <div className="mx-auto flex min-h-screen max-w-xl flex-col gap-3 p-4" data-testid="phone-page">
    <div className="flex items-center gap-2"><img src="./logo.svg" className="h-9 w-9" alt="" /><div><div className="font-extrabold text-white">SMART CROWD <span className="text-sky-400">AI</span></div><div className="text-[11px] text-slate-400">Phone camera link · pairing {code}</div></div>
      <span className={`chip ml-auto border ${chip[1]}`} data-testid="phone-status">{chip[0]}</span></div>
    {!valid && <div className="card border-red-500/50 text-sm text-red-300">Invalid pairing link. Open Live Monitoring → “Add Phone Camera” on the computer and scan its QR code.</div>}
    <div className="relative overflow-hidden rounded-2xl bg-black"><video ref={vid} muted playsInline autoPlay className="aspect-[3/4] w-full object-cover sm:aspect-video" data-testid="phone-video" />
      {!stream && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-slate-400"><Camera size={36} />Tap “Start camera” to stream this phone’s camera to the dashboard.</div>}
      {status === 'live' && <span className="absolute left-2 top-2 rounded bg-red-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white blink">● LIVE</span>}</div>
    {msg && <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200" data-testid="phone-msg">{msg}</div>}
    <div className="grid grid-cols-2 gap-2">
      {!stream ? <button className="btn-success col-span-2 py-3 text-base" disabled={!valid || status === 'starting'} onClick={start} data-testid="phone-start"><Camera size={18} />Start camera ({facing === 'environment' ? 'rear' : 'front'})</button>
        : <><button className="btn-ghost py-3" onClick={flip} data-testid="phone-flip"><SwitchCamera size={18} />Switch to {facing === 'environment' ? 'front' : 'rear'}</button><button className="btn-danger py-3" onClick={stop} data-testid="phone-stop"><CircleStop size={18} />Stop</button></>}
      {stream && status === 'error' && <button className="btn-primary col-span-2 py-3" data-testid="phone-retry" onClick={() => { link.current?.close(); link.current = null; stream.getTracks().forEach((t) => t.stop()); setStream(null); setTimeout(start, 50) }}>Retry connection</button>}
      {!stream && <button className="btn-ghost col-span-2" onClick={() => setFacing(facing === 'environment' ? 'user' : 'environment')} data-testid="phone-facing">Use {facing === 'environment' ? 'front' : 'rear'} camera instead</button>}
    </div>
    <div className="card text-xs text-slate-400"><div className="mb-1 flex items-center gap-1 font-semibold text-emerald-300"><ShieldCheck size={14} />Privacy</div>
      Video goes directly (peer-to-peer, encrypted WebRTC) from this phone to the paired dashboard, where people are counted by the in-browser AI. No facial recognition, nothing is recorded or uploaded to a server. Keep this page open and the screen on while streaming. Works best with the phone and computer on the same Wi-Fi or hotspot.</div>
  </div>
}
