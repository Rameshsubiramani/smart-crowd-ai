import { useMemo, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader, SimBadge } from '../components/ui'
import { actor, currentUser, isReal, log, useStore, visibleLocations } from '../lib/store'
import { buildReport, type Period } from '../lib/reports'
import { download, toCSV } from '../lib/util'
import { ViewNote, ViewToggle, useView } from '../lib/view'

const ranges: [string, number][] = [['Last 6 hours', 6 * 3600e3], ['Last 24 hours', 86400e3], ['Last 7 days', 7 * 86400e3], ['Last 30 days', 30 * 86400e3]]
export default function Reports() {
  const s = useStore((x) => x); const view = useView(); const sim = view === 'simulated'
  const locs = visibleLocations(s)
  const [period, setPeriod] = useState<Period>('hourly'); const [range, setRange] = useState(1); const [loc, setLoc] = useState('ALL')
  const ms = useMemo(() => s.measurements.filter((m) => (sim ? m.source === 'simulated' : isReal(m.source))), [s.measurements, view])
  const rep = useMemo(() => buildReport(ms, locs.filter((l) => loc === 'ALL' || l.id === loc), s.cameras.filter((c) => loc === 'ALL' || c.locationId === loc), s.predictions, period, ranges[range][1], view), [ms, period, range, loc, s.predictions])
  const sections: [string, Record<string, string | number>[]][] = [[`${period[0].toUpperCase() + period.slice(1)} crowd report`, rep.periodRows], ['Location-wise comparison', rep.compare], ['Camera-wise performance', rep.camRows], ['Peak crowd timings (top 10)', rep.topPeaks], ['Hour-of-day profile', rep.hours], ['Historical congestion analysis (share of samples by risk)', rep.congestion], ['Prediction accuracy (past predictions vs later measurements)', rep.accRows]]
  const tag = sim ? 'SIMULATED' : 'REAL'
  const csv = () => { download(`smart-crowd-report-${period}-${tag.toLowerCase()}-${Date.now()}.csv`, `# SMART CROWD AI report,${tag} data,${ranges[range][0]},generated ${new Date().toLocaleString('en-IN')}\n` + sections.map(([t, r]) => `\n# ${t}\n${toCSV(r) || 'no data'}`).join('\n'), 'text/csv'); log(actor(), 'report-csv', `${period} ${tag}`) }
  const pdf = async () => {
    const { jsPDF } = await import('jspdf'); const autoTable = (await import('jspdf-autotable')).default
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
    doc.setFillColor(10, 20, 40); doc.rect(0, 0, 842, 70, 'F'); doc.setTextColor(255, 255, 255); doc.setFontSize(20); doc.text('SMART CROWD AI – Crowd Analytics Report', 30, 34)
    doc.setFontSize(10); doc.text(`Intelligent Vision. Safer Crowds.   |   ${period.toUpperCase()} · ${ranges[range][0]} · ${loc === 'ALL' ? 'All visible locations' : s.locations.find((l) => l.id === loc)?.name}   |   Generated ${new Date().toLocaleString('en-IN', { hour12: false })} by ${currentUser()?.username}`, 30, 54)
    doc.setTextColor(sim ? 190 : 20, sim ? 30 : 130, sim ? 160 : 60); doc.setFontSize(11); doc.text(sim ? 'DATA SOURCE: SIMULATED DEMO DATA – not camera measurements or AI inference.' : 'DATA SOURCE: real AI measurements (live camera / processed video / backend / imported).', 30, 90)
    let y = 105
    for (const [t, rows] of sections) {
      doc.setTextColor(20, 30, 60); doc.setFontSize(12); doc.text(t, 30, y + 12)
      if (!rows.length) { doc.setFontSize(9); doc.setTextColor(120); doc.text('No data for this section.', 30, y + 28); y += 44 }
      else { autoTable(doc, { startY: y + 18, head: [Object.keys(rows[0])], body: rows.slice(0, 200).map((r) => Object.values(r).map(String)), styles: { fontSize: 7.5, cellPadding: 3 }, headStyles: { fillColor: [37, 99, 235] }, margin: { left: 30, right: 30 } })
        y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 14 }
      if (y > 520) { doc.addPage(); y = 40 }
    }
    const pages = doc.getNumberOfPages(); for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120); doc.text(`SMART CROWD AI · ${tag} DATA · page ${i}/${pages}`, 30, 580) }
    doc.save(`smart-crowd-report-${period}-${tag.toLowerCase()}-${Date.now()}.pdf`); log(actor(), 'report-pdf', `${period} ${tag}`)
  }
  return <div className="fade-in">
    <PageHeader title="Analytics & Reports" subtitle="Hourly, daily, weekly and monthly crowd reports, comparisons, peaks, congestion history and prediction accuracy – export to CSV or PDF.">
      <ViewToggle /><button className="btn-ghost" onClick={csv} data-testid="report-csv"><Download size={15} />CSV</button><button className="btn-primary" onClick={pdf} data-testid="report-pdf"><FileText size={15} />PDF</button>
    </PageHeader>
    <ViewNote />
    <div className="card mb-4 flex flex-wrap gap-2">
      <div className="flex gap-1" data-testid="period">{(['hourly', 'daily', 'weekly', 'monthly'] as Period[]).map((p) => <button key={p} data-testid={`period-${p}`} className={`btn btn-xs ${period === p ? 'bg-accent text-white' : 'border border-navy-600'}`} onClick={() => setPeriod(p)}>{p}</button>)}</div>
      <select aria-label="Time range" className="input !w-44" value={range} onChange={(e) => setRange(+e.target.value)}>{ranges.map(([l], i) => <option key={l} value={i}>{l}</option>)}</select>
      <select aria-label="Location" className="input !w-52" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="ALL">All locations</option>{locs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      <span className="ml-auto self-center text-sm text-slate-400">{rep.n.toLocaleString('en-IN')} measurements {sim && <SimBadge />}</span>
    </div>
    <div className="card mb-4"><div className="card-title">Peak crowd timings – hour-of-day profile</div><div className="h-56">{rep.hours.length ? <ResponsiveContainer><BarChart data={rep.hours}><CartesianGrid stroke="#1b2e55" strokeDasharray="3 3" /><XAxis dataKey="hour" tick={{ fill: '#94a3b8', fontSize: 10 }} /><YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} /><Tooltip contentStyle={{ background: '#0d1a33', border: '1px solid #26406f' }} /><Bar dataKey="avg_location_people" fill={sim ? '#d946ef' : '#3b82f6'} radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <div className="flex h-full items-center justify-center text-sm text-slate-500">No data in range.</div>}</div></div>
    <div className="space-y-4">{sections.map(([t, rows]) => <div key={t} className="card overflow-x-auto" data-testid="report-section"><div className="card-title">{t}</div>
      {rows.length ? <table className="tbl"><thead><tr>{Object.keys(rows[0]).map((k) => <th key={k}>{k.replace(/_/g, ' ')}</th>)}</tr></thead><tbody>{rows.slice(0, 50).map((r, i) => <tr key={i}>{Object.values(r).map((v, j) => <td key={j} className={typeof v === 'number' ? 'font-mono' : ''}>{String(v)}</td>)}</tr>)}</tbody></table> : <div className="text-sm text-slate-500">No data.</div>}</div>)}</div>
  </div>
}
