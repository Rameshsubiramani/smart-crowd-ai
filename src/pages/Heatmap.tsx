import { useMemo, useState } from 'react'
import { PageHeader, RiskBadge, SimBadge, SourceBadge } from '../components/ui'
import { isReal, locationStatus, useStore, visibleLocations } from '../lib/store'
import { ramp } from '../lib/detector'
import { ViewNote, ViewToggle, useView } from '../lib/view'
import type { Measurement } from '../lib/types'

const ink = (v: number) => { const [r, g, b] = ramp(Math.min(1, v)).map((c: number) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; return (L + 0.05) / 0.052 >= 1.05 / (L + 0.05) ? '#020618' : '#ffffff' }
const color = (v: number) => { const [r, g, b] = ramp(Math.min(1, v)); return `rgb(${r | 0},${g | 0},${b | 0})` }
export default function Heatmap() {
  const s = useStore((x) => x); const view = useView(); const sim = view === 'simulated'
  const [win, setWin] = useState(5)
  const locs = visibleLocations(s)
  const perCam = useMemo(() => {
    const now = Date.now(); const out: Record<string, { sum: number[]; grid: [number, number]; n: number; last: Measurement }> = {}
    for (const m of s.measurements) {
      if (now - m.ts > win * 60e3 || !m.regions || !m.grid || (sim ? m.source !== 'simulated' : !isReal(m.source))) continue
      const o = out[m.cameraId]
      if (!o || o.grid[0] !== m.grid[0] || o.grid[1] !== m.grid[1]) out[m.cameraId] = { sum: [...m.regions], grid: m.grid, n: 1, last: m }
      else { m.regions.forEach((v, i) => (o.sum[i] += v)); o.n++; o.last = m }
    }
    return out
  }, [s.measurements, view, win])
  const maxDen = Math.max(s.settings.thresholds.denRed, ...locs.map((l) => locationStatus(s, l.id, view).density))
  return <div className="fade-in">
    <PageHeader title="Crowd Density Heatmap" subtitle="Per-camera region heatmaps (average people per grid cell) and a consolidated location density view. Live pixel-level heatmaps are overlaid on each feed in Live Monitoring.">
      <ViewToggle /><select className="input !w-40" value={win} onChange={(e) => setWin(+e.target.value)} aria-label="Window">{[1, 5, 15, 60].map((m) => <option key={m} value={m}>Last {m} min</option>)}</select>
    </PageHeader>
    <ViewNote />
    <div className="card mb-4"><div className="card-title">Consolidated location density {sim && <SimBadge />}</div>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5" data-testid="loc-heat">{locs.map((l) => { const st = locationStatus(s, l.id, view)
        return <div key={l.id} className="rounded-xl p-3" style={{ background: st.reporting ? color(st.density / maxDen) : '#1b2e55', color: st.reporting ? ink(st.density / maxDen) : '#ffffff' }}>
          <div className="text-xs font-bold">{l.name}</div><div className="font-mono text-xl font-extrabold">{st.reporting ? st.density.toFixed(2) : '–'}</div><div className="text-[11px] font-semibold">p/m² · {st.reporting ? st.count : 0} people</div></div> })}</div>
      <div className="mt-3 flex items-center gap-2 text-xs text-slate-400">Low<div className="h-2 w-48 rounded" style={{ background: `linear-gradient(90deg, ${[0, .25, .5, .75, 1].map(color).join(',')})` }} />High (≥ {maxDen.toFixed(1)} p/m²)</div>
    </div>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="cam-heat">
      {s.cameras.filter((c) => locs.some((l) => l.id === c.locationId)).map((c) => { const h = perCam[c.id]; const loc = s.locations.find((l) => l.id === c.locationId)!
        const avg = h ? h.sum.map((v) => v / h.n) : []; const mx = Math.max(1, ...avg)
        return <div key={c.id} className="card" data-testid={`heat-${c.id}`}>
          <div className="mb-2 flex items-center gap-2"><div><div className="font-semibold text-white">{c.name}</div><div className="text-xs text-slate-500">{c.id} · {loc.name}</div></div><div className="ml-auto flex gap-1">{h && <RiskBadge risk={h.last.risk} />}{h && <SourceBadge source={h.last.source} />}</div></div>
          {h ? <div className="grid gap-0.5 overflow-hidden rounded-lg" style={{ gridTemplateColumns: `repeat(${h.grid[1]}, 1fr)` }}>{avg.map((v, i) => <div key={i} className="flex aspect-[4/3] items-center justify-center font-mono text-[11px] font-bold" style={{ background: color(v / mx), color: ink(v / mx) }}>R{i + 1}<br />{v.toFixed(1)}</div>)}</div>
            : <div className="flex aspect-[4/3] items-center justify-center rounded-lg border border-dashed border-navy-600 text-xs text-slate-500">No {view} region data in window</div>}
        </div> })}
    </div>
  </div>
}
