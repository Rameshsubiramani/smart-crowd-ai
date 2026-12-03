import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { useSearchParams } from 'react-router-dom'
import { PageHeader, RiskBadge, SimBadge, SourceBadge } from '../components/ui'
import { isReal, locationStatus, useStore, visibleLocations } from '../lib/store'
import { riskColor, riskIdx, RISKS, riskLabel } from '../lib/risk'
import { fmtClock } from '../lib/util'
import { ViewNote, ViewToggle, useView } from '../lib/view'

export default function MapPage() {
  const s = useStore((x) => x); const view = useView(); const sim = view === 'simulated'
  const el = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const layer = useRef<L.LayerGroup | null>(null); const focused = useRef(false)
  const [params] = useSearchParams(); const [sel, setSel] = useState<string | null>(params.get('loc')); const [heat, setHeat] = useState(true)
  const locs = visibleLocations(s)
  useEffect(() => {
    if (!el.current || map.current) return
    const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([11.2, 78.3], 7)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors', className: 'dark-tiles' }).addTo(m)
    layer.current = L.layerGroup().addTo(m); map.current = m
    const focus = locs.find((l) => l.id === params.get('loc'))
    if (focus) m.setView([focus.lat, focus.lng], 15)
    else if (locs.length) m.fitBounds(L.latLngBounds(locs.map((l) => [l.lat, l.lng] as [number, number])).pad(0.2))
    return () => { m.remove(); map.current = null }
  }, [])
  useEffect(() => {
    const g = layer.current; if (!g) return; g.clearLayers()
    for (const l of locs) {
      const st = locationStatus(s, l.id, view); const c = st.reporting ? riskColor[st.risk] : '#64748b'
      const recent = s.alerts.filter((a) => a.locationId === l.id && (sim ? a.source === 'simulated' : isReal(a.source))).slice(0, 3)
      if (heat && st.reporting) L.circle([l.lat, l.lng], { radius: 800 + Math.sqrt(st.count) * 120, color: c, weight: 0, fillColor: c, fillOpacity: 0.18 }).addTo(g)
      const mk = L.circleMarker([l.lat, l.lng], { radius: 11, color: c, weight: riskIdx(st.risk) >= 2 && st.reporting ? 5 : 2, fillColor: c, fillOpacity: 0.85, className: riskIdx(st.risk) >= 2 && st.reporting ? 'risk-marker-pulse' : '' }).addTo(g)
      mk.bindPopup(`<div style="min-width:210px"><b style="font-size:14px">${l.name}</b> <span style="color:#94a3b8">${l.id}</span>${sim ? ' <b style="color:#e879f9">[SIMULATED]</b>' : ''}<br/>
        People: <b>${st.reporting ? st.count : '–'}</b> · Cameras active: <b>${st.reporting}/${st.cameras}</b><br/>Density: <b>${st.reporting ? st.density.toFixed(2) : '–'} p/m²</b> · Occupancy: <b>${st.reporting ? st.occupancyPct.toFixed(1) + '%' : '–'}</b><br/>
        Risk: <b style="color:${c}">${st.reporting ? st.risk + ' – ' + riskLabel[st.risk] : 'no data'}</b><br/><div style="margin-top:4px;color:#94a3b8">Recent alerts:</div>${recent.length ? recent.map((a) => `<div>• ${fmtClock(a.ts)} ${a.type} (${a.risk})</div>`).join('') : '<div>none</div>'}</div>`)
      mk.on('click', () => setSel(l.id))
      if (l.id === sel) L.circleMarker([l.lat, l.lng], { radius: 19, color: '#ffffff', weight: 3, fill: false, dashArray: '4 4', interactive: false }).addTo(g)
      if (l.id === params.get('loc') && !focused.current) { focused.current = true; setTimeout(() => mk.openPopup(), 0) }
    }
  }, [s, view, heat, sel])
  const st = sel ? locationStatus(s, sel, view) : null; const l = locs.find((x) => x.id === sel)
  return <div className="fade-in">
    <PageHeader title="Multi-Area Monitoring Map" subtitle="All registered locations on OpenStreetMap (Leaflet) with risk-coloured markers; congested sites pulse."><ViewToggle /><label className="btn-ghost"><input type="checkbox" checked={heat} onChange={(e) => setHeat(e.target.checked)} />Consolidated heat layer</label></PageHeader>
    <ViewNote />
    <div className="grid gap-4 xl:grid-cols-4">
      <div className="card p-2 xl:col-span-3"><div ref={el} className="h-[560px] w-full" data-testid="leaflet-map" /></div>
      <div className="space-y-4">
        <div className="card"><div className="card-title">Legend</div>{RISKS.map((r) => <div key={r} className="flex items-center gap-2 py-0.5 text-sm"><span className="h-3 w-3 rounded-full" style={{ background: riskColor[r] }} />{r} – {riskLabel[r]} risk</div>)}<div className="flex items-center gap-2 py-0.5 text-sm"><span className="h-3 w-3 rounded-full bg-slate-500" />No data</div></div>
        {l && st ? <div className="card fade-in" data-testid="map-detail"><div className="text-lg font-bold text-white">{l.name}</div><div className="text-xs text-slate-500">{l.address}</div>
          <div className="mt-2 flex gap-1">{st.reporting ? <RiskBadge risk={st.risk} pulse /> : null}<SourceBadge source={st.source} /></div>
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm"><dt className="text-slate-400">People</dt><dd className="font-mono text-white">{st.count}</dd><dt className="text-slate-400">Active cameras</dt><dd className="font-mono">{st.reporting}/{st.cameras}</dd><dt className="text-slate-400">Density</dt><dd className="font-mono">{st.density.toFixed(2)} p/m²</dd><dt className="text-slate-400">Occupancy</dt><dd className="font-mono">{st.occupancyPct.toFixed(1)}%</dd></dl>
          <div className="mt-3 text-xs font-semibold uppercase text-slate-400">Recent alerts {sim && <SimBadge />}</div>
          {s.alerts.filter((a) => a.locationId === l.id && (sim ? a.source === 'simulated' : isReal(a.source))).slice(0, 4).map((a) => <div key={a.id} className="mt-1 text-xs"><RiskBadge risk={a.risk} /> {fmtClock(a.ts)} – {a.description}</div>)}
        </div> : <div className="card text-sm text-slate-400">Click a marker to see location details.</div>}
      </div>
    </div>
  </div>
}
