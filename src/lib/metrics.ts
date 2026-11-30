export function mae(a: number[], b: number[]) { return a.length ? a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length : NaN }
export function mse(a: number[], b: number[]) { return a.length ? a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0) / a.length : NaN }
export function rmse(a: number[], b: number[]) { return Math.sqrt(mse(a, b)) }
export function mape(a: number[], b: number[]) { const p = a.map((x, i) => [x, b[i]]).filter(([x]) => x > 0); return p.length ? (100 * p.reduce((s, [x, y]) => s + Math.abs(x - y) / x, 0)) / p.length : NaN }
/** Standard normal CDF (Abramowitz–Stegun approximation). */
export function phi(z: number) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp((-z * z) / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p }

export interface Box { x: number; y: number; w: number; h: number; score?: number }
const iou = (a: Box, b: Box) => { const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h); const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1); return i / (a.w * a.h + b.w * b.h - i || 1) }
/** Detection metrics at IoU 0.5 across images: precision, recall, F1 (at the given score threshold) and AP@50 (all-point interpolation, VOC/COCO style). */
export function detectionMetrics(images: { gt: Box[]; pred: Box[] }[], iouThr = 0.5) {
  const all: { score: number; tp: boolean }[] = []; let nGt = 0
  for (const im of images) {
    nGt += im.gt.length; const used = new Set<number>()
    for (const p of [...im.pred].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))) {
      let best = -1, bi = 0
      im.gt.forEach((g, i) => { if (used.has(i)) return; const v = iou(p, g); if (v > bi) { bi = v; best = i } })
      const tp = bi >= iouThr && best >= 0; if (tp) used.add(best); all.push({ score: p.score ?? 1, tp })
    }
  }
  all.sort((a, b) => b.score - a.score)
  const tpTotal = all.filter((x) => x.tp).length, fp = all.length - tpTotal
  const precision = all.length ? tpTotal / all.length : 0, recall = nGt ? tpTotal / nGt : 0
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0
  let tp = 0, f = 0; const pr: [number, number][] = []
  for (const x of all) { if (x.tp) tp++; else f++; pr.push([nGt ? tp / nGt : 0, tp / (tp + f)]) }
  let ap = 0, prevR = 0
  for (let i = 0; i < pr.length; i++) { const maxP = Math.max(...pr.slice(i).map((q) => q[1])); ap += (pr[i][0] - prevR) * maxP; prevR = pr[i][0] }
  return { precision, recall, f1, ap50: ap, tp: tpTotal, fp, fn: nGt - tpTotal, nGt, nPred: all.length }
}
