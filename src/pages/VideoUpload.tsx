import { useEffect, useRef, useState } from 'react'
import { Download, Film, Play, Upload, Square } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { DetectorView, type FrameStats } from '../components/DetectorView'
import { Field, Notice, PageHeader, Stat } from '../components/ui'
import { actor, log, useStore } from '../lib/store'
import { download, mean, toCSV } from '../lib/util'

const SAMPLE = './samples/pedestrians-opencv-vtest.webm'
export default function VideoUpload() {
  const cameras = useStore((s) => s.cameras); const locations = useStore((s) => s.locations)
  const [url, setUrl] = useState<string>(''); const [name, setName] = useState('')
  const [cameraId, setCameraId] = useState(cameras.find((c) => c.kind !== 'ip' && c.kind !== 'rtsp')?.id || '')
  const [save, setSave] = useState(true); const [running, setRunning] = useState(false); const [rate, setRate] = useState(1)
  const [rows, setRows] = useState<{ t: number; count: number; fps: number; ids: number }[]>([])
  const [last, setLast] = useState<FrameStats | null>(null)
  const objUrl = useRef('')
  useEffect(() => () => { if (objUrl.current) URL.revokeObjectURL(objUrl.current) }, [])
  const video = () => document.querySelector<HTMLVideoElement>('[data-testid="vid-video"]')
  const load = (u: string, n: string) => { setRunning(false); setRows([]); setLast(null); setUrl(u); setName(n) }
  const onFile = (f?: File) => { if (!f) return; if (objUrl.current) URL.revokeObjectURL(objUrl.current); objUrl.current = URL.createObjectURL(f); load(objUrl.current, f.name); log(actor(), 'video-load', `${f.name} (${(f.size / 1e6).toFixed(1)} MB, local only)`) }
  const start = async () => { const v = video(); if (!v) return; v.playbackRate = rate; if (v.ended) v.currentTime = 0; setRunning(true); await v.play().catch(() => {}); log(actor(), 'video-process', name) }
  const stop = () => { video()?.pause(); setRunning(false) }
  const onStats = (s: FrameStats) => { setLast(s); setRows((r) => [...r, { t: +s.t.toFixed(2), count: s.count, fps: +s.fps.toFixed(2), ids: s.uniqueIds }]) }
  const counts = rows.map((r) => r.count)
  return <div className="fade-in">
    <PageHeader title="Video Upload & Processing" subtitle="Run real person detection, tracking and region counting on recorded footage. The file is processed locally and never uploaded.">
      <label className="btn-primary cursor-pointer"><Upload size={15} />Upload video<input type="file" accept="video/*" className="hidden" data-testid="video-file" onChange={(e) => onFile(e.target.files?.[0])} /></label>
      <button className="btn-ghost" data-testid="use-sample" onClick={() => load(SAMPLE, 'Sample: pedestrians (OpenCV vtest clip)')}><Film size={15} />Use sample video</button>
    </PageHeader>
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="card xl:col-span-2">
        {url ? <DetectorView testid="vid" src={url} running={running} cameraId={save ? cameraId : undefined} source="video" onStats={onStats} onEnded={() => setRunning(false)} controls />
          : <div className="flex aspect-video items-center justify-center rounded-xl border border-dashed border-navy-600 text-slate-500">Upload a video (MP4/WebM) or use the sample clip</div>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!running ? <button className="btn-success" disabled={!url} data-testid="vid-start" onClick={start}><Play size={14} />Process video</button> : <button className="btn-danger" data-testid="vid-stop" onClick={stop}><Square size={14} />Pause</button>}
          <select className="input !w-36" value={rate} onChange={(e) => { setRate(+e.target.value); const v = video(); if (v) v.playbackRate = +e.target.value }} aria-label="Playback speed">{[0.25, 0.5, 1, 1.5, 2].map((r) => <option key={r} value={r}>{r}× speed</option>)}</select>
          <span className="text-xs text-slate-400">{name}</span>
          <button className="btn-ghost ml-auto" disabled={!rows.length} data-testid="vid-csv" onClick={() => download(`video-counts-${Date.now()}.csv`, toCSV(rows.map((r) => ({ video_time_s: r.t, people: r.count, fps: r.fps, cumulative_track_ids: r.ids }))), 'text/csv')}><Download size={14} />Per-frame CSV</button>
        </div>
      </div>
      <div className="space-y-4">
        <div className="card space-y-3">
          <Field label="Attribute measurements to camera"><select className="input" value={cameraId} onChange={(e) => setCameraId(e.target.value)} data-testid="vid-camera">{cameras.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.name} – {locations.find((l) => l.id === c.locationId)?.name}</option>)}</select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />Save counts as real measurements (source: VIDEO AI)</label>
          <Notice>Privacy: videos are never uploaded or stored. Only aggregate counts are saved. Retention policy: {useStore((s) => s.settings.videoRetention) === 'none' ? 'no video retained' : 'kept for this session only'}.</Notice>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Stat testid="vid-frames" label="Frames analysed" value={rows.length} />
          <Stat testid="vid-peak" label="Peak count" value={counts.length ? Math.max(...counts) : 0} tone="amber" />
          <Stat label="Mean count" value={mean(counts).toFixed(1)} tone="green" />
          <Stat label="Avg processing FPS" value={mean(rows.map((r) => r.fps)).toFixed(1)} sub={last ? `${last.inferMs.toFixed(0)} ms/frame` : ''} />
          <Stat label="Track IDs assigned" value={last?.uniqueIds ?? 0} tone="violet" sub="browser tracker" />
          <Stat label="Current" value={last?.count ?? 0} />
        </div>
      </div>
    </div>
    <div className="card mt-4"><div className="card-title">People count over video time (real AI output)</div>
      <div className="h-56">{rows.length ? <ResponsiveContainer><LineChart data={rows}><CartesianGrid stroke="#1b2e55" strokeDasharray="3 3" /><XAxis dataKey="t" unit="s" tick={{ fill: '#94a3b8', fontSize: 11 }} /><YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} allowDecimals={false} /><Tooltip contentStyle={{ background: '#0d1a33', border: '1px solid #26406f' }} /><Line dataKey="count" stroke="#38bdf8" dot={false} strokeWidth={2} /></LineChart></ResponsiveContainer> : <div className="flex h-full items-center justify-center text-sm text-slate-500">Process a video to see the count timeline.</div>}</div></div>
  </div>
}
