import type { Camera, Location, Measurement, PredictionRecord, Risk } from './types'
import { RISKS, riskIdx } from './risk'
import { buildSeries } from './predict'

export type Period = 'hourly' | 'daily' | 'weekly' | 'monthly'
export const periodMs: Record<Period, number> = { hourly: 3600e3, daily: 86400e3, weekly: 7 * 86400e3, monthly: 30 * 86400e3 }
const bucketStart = (ts: number, p: Period) => { const d = new Date(ts); if (p === 'hourly') d.setMinutes(0, 0, 0); else { d.setHours(0, 0, 0, 0); if (p === 'weekly') d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); if (p === 'monthly') d.setDate(1) } return d.getTime() }
const label = (ts: number, p: Period) => { const d = new Date(ts); return p === 'hourly' ? d.toLocaleString('en-IN', { hour12: false, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : p === 'monthly' ? d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : (p === 'weekly' ? 'Week of ' : '') + d.toLocaleDateString('en-IN') }

/** Location totals per minute (sum of cameras), used as the unit for location-level stats. */
function locMinutes(ms: Measurement[], loc: Location) { return buildSeries(ms, loc.id, () => true) }

export function buildReport(ms: Measurement[], locations: Location[], cameras: Camera[], predictions: PredictionRecord[], period: Period, sinceMs: number, sourceKind: 'real' | 'simulated') {
  const since = Date.now() - sinceMs
  const rel = ms.filter((m) => m.ts >= since)
  const periodRows: Record<string, string | number>[] = [], compare: Record<string, string | number>[] = [], congestion: Record<string, string | number>[] = []
  const hourProfile: Record<number, number[]> = {}; const peaks: { ts: number; loc: string; count: number }[] = []
  for (const l of locations) {
    const s = locMinutes(rel, l); if (!s.y.length) continue
    const camsL = cameras.filter((c) => c.locationId === l.id); const cover = camsL.reduce((a, c) => a + c.coverageM2, 0) || 1
    const buckets: Record<number, number[]> = {}
    s.t.forEach((t, i) => { (buckets[bucketStart(t, period)] ||= []).push(s.y[i]); (hourProfile[new Date(t).getHours()] ||= []).push(s.y[i]); peaks.push({ ts: t, loc: l.name, count: s.y[i] }) })
    for (const [b, v] of Object.entries(buckets).sort((a, b) => +a[0] - +b[0])) periodRows.push({ period: label(+b, period), location: l.name, minutes: v.length, avg_people: +(v.reduce((a, x) => a + x, 0) / v.length).toFixed(1), peak_people: Math.max(...v), avg_density_p_m2: +((v.reduce((a, x) => a + x, 0) / v.length) / cover).toFixed(3) })
    const lm = rel.filter((m) => m.locationId === l.id); const rc: Record<Risk, number> = { GREEN: 0, YELLOW: 0, ORANGE: 0, RED: 0 }; lm.forEach((m) => rc[m.risk]++)
    const avg = s.y.reduce((a, x) => a + x, 0) / s.y.length
    compare.push({ location: l.name, capacity: l.capacity, avg_people: +avg.toFixed(1), peak_people: Math.max(...s.y), peak_time: new Date(s.t[s.y.indexOf(Math.max(...s.y))]).toLocaleString('en-IN', { hour12: false }), high_or_critical_pct: lm.length ? +((100 * (rc.ORANGE + rc.RED)) / lm.length).toFixed(1) : 0 })
    congestion.push({ location: l.name, ...Object.fromEntries(RISKS.map((r) => [`${r.toLowerCase()}_pct`, lm.length ? +((100 * rc[r]) / lm.length).toFixed(1) : 0])), worst: lm.reduce<Risk>((w, m) => (riskIdx(m.risk) > riskIdx(w) ? m.risk : w), 'GREEN') })
  }
  const camRows = cameras.map((c) => { const cm = rel.filter((m) => m.cameraId === c.id); if (!cm.length) return null
    const span = (cm[cm.length - 1].ts - cm[0].ts) / 1000; const fps = cm.filter((m) => m.fps).map((m) => m.fps!)
    return { camera: c.id, name: c.name, location: locations.find((l) => l.id === c.locationId)?.name || '', samples: cm.length, avg_people: +(cm.reduce((a, m) => a + m.count, 0) / cm.length).toFixed(1), peak_people: Math.max(...cm.map((m) => m.count)), avg_fps: fps.length ? +(fps.reduce((a, x) => a + x, 0) / fps.length).toFixed(1) : 'n/a', active_span_min: +(span / 60).toFixed(1), last_seen: new Date(cm[cm.length - 1].ts).toLocaleString('en-IN', { hour12: false }) } }).filter(Boolean) as Record<string, string | number>[]
  const hours = Object.entries(hourProfile).sort((a, b) => +a[0] - +b[0]).map(([h, v]) => ({ hour: `${h.padStart(2, '0')}:00`, avg_location_people: +(v.reduce((a, x) => a + x, 0) / v.length).toFixed(1) }))
  const topPeaks = peaks.sort((a, b) => b.count - a.count).slice(0, 10).map((p) => ({ time: new Date(p.ts).toLocaleString('en-IN', { hour12: false }), location: p.loc, people: p.count }))
  // Prediction accuracy: compare past predictions with the measured value at target time.
  const acc: Record<string, { err: number[] }> = {}; const accRows: Record<string, string | number>[] = []
  for (const p of predictions.filter((p) => p.dataSource === sourceKind && p.ts >= since)) {
    const target = p.ts + p.horizonMin * 60e3; if (target > Date.now()) continue
    const l = locations.find((x) => x.id === p.locationId); if (!l) continue
    const s = locMinutes(ms.filter((m) => m.locationId === l.id && Math.abs(m.ts - target) < 3 * 60e3), l); if (!s.y.length) continue
    const i = s.t.reduce((bi, t, k) => (Math.abs(t - target) < Math.abs(s.t[bi] - target) ? k : bi), 0)
    const k = `${p.model} +${p.horizonMin}m`; (acc[k] ||= { err: [] }).err.push(Math.abs(s.y[i] - p.predicted))
  }
  for (const [k, v] of Object.entries(acc)) accRows.push({ model_horizon: k, evaluated_predictions: v.err.length, mae: +(v.err.reduce((a, x) => a + x, 0) / v.err.length).toFixed(2), rmse: +Math.sqrt(v.err.reduce((a, x) => a + x * x, 0) / v.err.length).toFixed(2) })
  return { periodRows, compare, camRows, hours, topPeaks, congestion, accRows, n: rel.length }
}
