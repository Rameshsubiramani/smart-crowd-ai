import type { Camera, DiversionRoute, Location, Settings } from './types'

const now = Date.now()
// Example monitoring sites (GPS approximate, Tamil Nadu). Capacity/area are illustrative defaults – edit them in Locations.
export const seedLocations: Location[] = [
  { id: 'LOC-001', name: 'Temple Entrance', category: 'Temple', address: 'East Gopuram, Meenakshi Amman Temple, Madurai', lat: 9.9195, lng: 78.1193, capacity: 1500, areaM2: 1200, createdAt: now },
  { id: 'LOC-002', name: 'Temple Exit', category: 'Temple', address: 'South Gopuram, Meenakshi Amman Temple, Madurai', lat: 9.9187, lng: 78.1189, capacity: 1200, areaM2: 900, createdAt: now },
  { id: 'LOC-003', name: 'Temple Queue Complex', category: 'Temple', address: 'Queue Complex, Palani Murugan Temple, Palani', lat: 10.4389, lng: 77.5207, capacity: 3000, areaM2: 2500, createdAt: now },
  { id: 'LOC-004', name: 'Railway Station', category: 'Transit', address: 'Coimbatore Junction, Coimbatore', lat: 10.9965, lng: 76.9670, capacity: 5000, areaM2: 6000, createdAt: now },
  { id: 'LOC-005', name: 'Bus Stand', category: 'Transit', address: 'Central Bus Stand, Tiruppur', lat: 11.1085, lng: 77.3411, capacity: 2500, areaM2: 3500, createdAt: now },
  { id: 'LOC-006', name: 'Shopping Mall', category: 'Commercial', address: 'Brookefields Mall, Coimbatore', lat: 11.0089, lng: 76.9604, capacity: 4000, areaM2: 8000, createdAt: now },
  { id: 'LOC-007', name: 'Stadium', category: 'Sports', address: 'M. A. Chidambaram Stadium, Chennai', lat: 13.0628, lng: 80.2793, capacity: 38000, areaM2: 30000, createdAt: now },
  { id: 'LOC-008', name: 'Festival Ground', category: 'Event', address: 'Island Grounds, Chennai', lat: 13.0732, lng: 80.2789, capacity: 20000, areaM2: 25000, createdAt: now },
  { id: 'LOC-009', name: 'Political Gathering', category: 'Event', address: 'YMCA Grounds, Nandanam, Chennai', lat: 13.0285, lng: 80.2412, capacity: 15000, areaM2: 18000, createdAt: now },
  { id: 'LOC-010', name: 'Public Event Area', category: 'Event', address: 'Kangeyam Town Ground, Tiruppur District', lat: 11.0060, lng: 77.5615, capacity: 6000, areaM2: 7000, createdAt: now },
]

const cams: [string, string, Camera['kind'], number, string?][] = [
  ['LOC-001', 'Gopuram Gate Cam', 'webcam', 120], ['LOC-001', 'Footwear Counter CCTV', 'rtsp', 150, 'rtsp://192.168.1.21:554/stream1'],
  ['LOC-002', 'Exit Corridor Cam', 'webcam', 100], ['LOC-002', 'Exit Plaza CCTV', 'ip', 180, 'http://192.168.1.22/video.mjpg'],
  ['LOC-003', 'Queue Hall A', 'webcam', 200], ['LOC-003', 'Queue Hall B CCTV', 'rtsp', 200, 'rtsp://192.168.1.31:554/h264'],
  ['LOC-004', 'Platform 1 Cam', 'mobile-rear', 300], ['LOC-004', 'Concourse CCTV', 'rtsp', 400, 'rtsp://10.0.4.10:554/live'],
  ['LOC-005', 'Bay 3 Cam', 'usb', 250],
  ['LOC-006', 'Atrium Cam', 'webcam', 350], ['LOC-006', 'Food Court CCTV', 'ip', 300, 'http://10.0.6.5:8080/stream'],
  ['LOC-007', 'Gate 4 CCTV', 'rtsp', 500, 'rtsp://10.0.7.4:554/stream'],
  ['LOC-008', 'Main Arena Cam', 'mobile-rear', 600],
  ['LOC-009', 'Stage Front CCTV', 'rtsp', 600, 'rtsp://10.0.9.2:554/main'],
  ['LOC-010', 'Ground Entry Cam', 'webcam', 400],
]
export const seedCameras: Camera[] = cams.map(([locationId, name, kind, coverageM2, streamUrl], i) => ({
  id: `CAM-${String(i + 1).padStart(3, '0')}`, locationId, name, kind, coverageM2, streamUrl,
  status: kind === 'ip' || kind === 'rtsp' ? 'requires-backend' : 'idle', createdAt: now,
}))

export const seedRoutes: DiversionRoute[] = [
  { id: 'RT-001', fromLocationId: 'LOC-001', name: 'North Gopuram entry', kind: 'entrance', description: 'Open North Gopuram gate; marshal pilgrims via North Chithirai Street.', capacityPerMin: 60, verified: true, verifiedBy: 'admin', verifiedAt: now },
  { id: 'RT-002', fromLocationId: 'LOC-001', name: 'West Gopuram entry', kind: 'entrance', description: 'Secondary entry via West Gopuram (needs barricade check).', capacityPerMin: 40, verified: false },
  { id: 'RT-003', fromLocationId: 'LOC-002', name: 'Route to Exit via East Car Street', kind: 'route', toLocationId: 'LOC-001', description: 'One-way outflow lane along East Car Street.', capacityPerMin: 80, verified: true, verifiedBy: 'admin', verifiedAt: now },
  { id: 'RT-004', fromLocationId: 'LOC-003', name: 'Holding Zone C', kind: 'queue-zone', description: 'Covered holding zone C with water points; release in batches of 200.', capacityPerMin: 50, verified: true, verifiedBy: 'admin', verifiedAt: now },
  { id: 'RT-005', fromLocationId: 'LOC-004', name: 'Platform 4 foot-over-bridge', kind: 'exit', description: 'Use FOB-2 towards second entry (Gandhipuram side).', capacityPerMin: 120, verified: true, verifiedBy: 'admin', verifiedAt: now },
  { id: 'RT-006', fromLocationId: 'LOC-007', name: 'Gate 7 egress', kind: 'exit', description: 'Open Gate 7 to Wallajah Road.', capacityPerMin: 150, verified: true, verifiedBy: 'admin', verifiedAt: now },
  { id: 'RT-007', fromLocationId: 'LOC-008', name: 'Service road exit', kind: 'exit', description: 'Unlit service road – not yet inspected.', capacityPerMin: 60, verified: false },
  { id: 'RT-008', fromLocationId: 'LOC-009', name: 'Queue zones B1–B3', kind: 'queue-zone', description: 'Distribute attendees across fenced zones B1–B3.', capacityPerMin: 90, verified: true, verifiedBy: 'admin', verifiedAt: now },
]

export const defaultSettings: Settings = {
  thresholds: { occYellow: 50, occOrange: 75, occRed: 90, denYellow: 2, denOrange: 3.5, denRed: 5, rapidIncreasePct: 30, rapidWindowSec: 60, capacityWarnPct: 85, abnormalSigma: 3, cooldownSec: 60 },
  demoMode: true,
  gridRows: 3, gridCols: 4,
  modelBase: 'yolo-960',
  minConfidence: 0.15,
  smoothCounts: true,
  detectorVersion: 2,
  detectIntervalMs: 120,
  sampleEveryMs: 2000,
  retentionDays: 30,
  videoRetention: 'none',
  backendUrl: '',
  backendEnabled: false,
  showHeatmap: true,
}

export const demoAccounts = [
  { username: 'admin', password: 'Admin@123', name: 'Control Room Administrator', role: 'admin' as const, email: 'admin@smartcrowd.local' },
  { username: 'officer', password: 'Officer@123', name: 'Security Officer (Temple Zone)', role: 'officer' as const, email: 'officer@smartcrowd.local', assigned: ['LOC-001', 'LOC-002', 'LOC-003'] },
  { username: 'viewer', password: 'Viewer@123', name: 'Public Dashboard Viewer', role: 'viewer' as const, email: 'viewer@smartcrowd.local' },
]
