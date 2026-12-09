export type Role = 'admin' | 'officer' | 'viewer'
export type Risk = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED'
/** Where a measurement came from. 'simulated' is demo-mode data and is never mixed with the others. */
export type Source = 'live' | 'video' | 'backend' | 'upload' | 'simulated' | 'stream'

export interface User {
  id: string; username: string; name: string; role: Role; email: string
  salt: string; hash: string; assignedLocations: string[]; active: boolean; createdAt: number
}
export interface Location {
  id: string; name: string; category: string; address: string; lat: number; lng: number
  capacity: number; areaM2: number; notes?: string; createdAt: number
}
export type CameraKind = 'webcam' | 'mobile-front' | 'mobile-rear' | 'usb' | 'ip' | 'rtsp' | 'link'
export interface Camera {
  id: string; locationId: string; name: string; kind: CameraKind
  /** Calibrated ground area visible in this view (m²), used for density. */
  coverageM2: number
  /** For IP/RTSP: URL WITHOUT credentials. Credentials live only in the backend (Fernet-encrypted). */
  streamUrl?: string
  backendStreamId?: string
  deviceLabel?: string
  status: 'online' | 'offline' | 'idle' | 'requires-backend' | 'error'
  lastSeen?: number; createdAt: number
  /** Link zones: name was generated (not typed by the user), so it may be replaced by the platform / stream title. */
  autoNamed?: boolean
}
export interface Measurement {
  id: string; ts: number; locationId: string; cameraId: string; count: number
  density: number; occupancyPct: number; risk: Risk; source: Source
  regions?: number[]; grid?: [number, number]; fps?: number
}
export type AlertType = 'density' | 'capacity' | 'rapid-increase' | 'critical' | 'camera-disconnected' | 'abnormal'
export interface Alert {
  id: string; ts: number; type: AlertType; locationId: string; cameraId: string; count: number
  risk: Risk; description: string; action: string; source: Source
  status: 'active' | 'acknowledged' | 'resolved'; handledBy?: string; handledAt?: number; note?: string
}
export interface DiversionRoute {
  id: string; fromLocationId: string; name: string
  kind: 'entrance' | 'exit' | 'route' | 'queue-zone'
  toLocationId?: string; description: string; capacityPerMin: number
  verified: boolean; verifiedBy?: string; verifiedAt?: number
}
export interface Restriction { id: string; locationId: string; reason: string; by: string; ts: number; active: boolean }
export interface Notification { id: string; ts: number; to: string; message: string; by: string; locationId?: string }
export interface ActivityLog { id: string; ts: number; user: string; action: string; detail?: string }
export interface PredictionRecord {
  id: string; ts: number; locationId: string; model: string; horizonMin: number
  current: number; predicted: number; occupancyPct: number; probability: number; risk: Risk; dataSource: 'real' | 'simulated'
}
export interface Thresholds {
  occYellow: number; occOrange: number; occRed: number
  denYellow: number; denOrange: number; denRed: number
  rapidIncreasePct: number; rapidWindowSec: number; capacityWarnPct: number; abnormalSigma: number; cooldownSec: number
}
export interface Settings {
  thresholds: Thresholds
  demoMode: boolean
  gridRows: number; gridCols: number
  modelBase: 'auto' | 'yolo-640' | 'yolo-960' | 'yolo-640-tiled' | 'lite_mobilenet_v2' | 'mobilenet_v2'
  smoothCounts: boolean
  detectorVersion?: number
  minConfidence: number
  detectIntervalMs: number
  sampleEveryMs: number
  retentionDays: number
  videoRetention: 'none' | 'session'
  backendUrl: string
  backendEnabled: boolean
  showHeatmap: boolean
}
export interface ResearchResult {
  id: string; ts: number; kind: 'detection' | 'counting' | 'prediction'; model: string; dataset: string
  metrics: Record<string, number>; n: number; note?: string
}
