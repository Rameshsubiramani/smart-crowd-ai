import type { Risk, Thresholds } from './types'

export const RISKS: Risk[] = ['GREEN', 'YELLOW', 'ORANGE', 'RED']
export const riskLabel: Record<Risk, string> = { GREEN: 'Low', YELLOW: 'Moderate', ORANGE: 'High', RED: 'Critical' }
export const riskColor: Record<Risk, string> = { GREEN: '#22c55e', YELLOW: '#eab308', ORANGE: '#f97316', RED: '#ef4444' }
export const riskIdx = (r: Risk) => RISKS.indexOf(r)
export const maxRisk = (a: Risk, b: Risk) => (riskIdx(a) >= riskIdx(b) ? a : b)

/** Risk = worst of occupancy-based and density-based classification (both thresholds configurable). */
export function classify(occupancyPct: number, density: number, t: Thresholds): Risk {
  const o: Risk = occupancyPct >= t.occRed ? 'RED' : occupancyPct >= t.occOrange ? 'ORANGE' : occupancyPct >= t.occYellow ? 'YELLOW' : 'GREEN'
  const d: Risk = density >= t.denRed ? 'RED' : density >= t.denOrange ? 'ORANGE' : density >= t.denYellow ? 'YELLOW' : 'GREEN'
  return maxRisk(o, d)
}

export const recommendedAction: Record<string, string> = {
  density: 'Deploy marshals to the zone, slow inflow at upstream gates and open verified alternative routes.',
  capacity: 'Hold entry at the gate, start queue metering and announce wait times; prepare verified overflow zones.',
  'rapid-increase': 'Verify on camera, pre-position officers and be ready to meter entry if growth continues.',
  critical: 'CRITICAL: stop inflow immediately, open all verified exits, dispatch response team and inform the control room.',
  'camera-disconnected': 'Check camera power/network; assign an officer to watch the area until the feed is restored.',
  abnormal: 'Unusual accumulation versus recent history – inspect the area for blockage or incident.',
}
