// Congestion prediction trained in the browser on stored measurement history: LSTM, GRU (TensorFlow.js), Random Forest and persistence baselines.
import type { Measurement } from './types'
import { mae, rmse } from './metrics'

export const HORIZONS = [5, 10, 15]
export interface Series { t: number[]; y: number[] }
/** Per-minute location total: sum of each camera's latest value in that minute (forward-filled ≤3 min). */
export function buildSeries(ms: Measurement[], locationId: string, pick: (m: Measurement) => boolean, stepMin = 1): Series {
  const rel = ms.filter((m) => m.locationId === locationId && pick(m)).sort((a, b) => a.ts - b.ts)
  if (!rel.length) return { t: [], y: [] }
  const step = stepMin * 60e3; const start = Math.floor(rel[0].ts / step) * step, end = Math.floor(rel[rel.length - 1].ts / step) * step
  const cams = [...new Set(rel.map((m) => m.cameraId))]; const lastVal: Record<string, { v: number; t: number }> = {}
  const t: number[] = [], y: number[] = []; let i = 0
  for (let b = start; b <= end; b += step) {
    while (i < rel.length && rel[i].ts < b + step) { lastVal[rel[i].cameraId] = { v: rel[i].count, t: rel[i].ts }; i++ }
    const vals = cams.map((c) => lastVal[c]).filter((x) => x && b + step - x.t <= 3 * step)
    if (vals.length) { t.push(b); y.push(vals.reduce((s, x) => s + x.v, 0)) }
  }
  return { t, y }
}
export function windows(y: number[], t: number[], look: number, horizons = HORIZONS) {
  const X: number[][] = [], Y: number[][] = [], T: number[] = [], H = Math.max(...horizons)
  for (let i = look; i + H - 1 < y.length; i++) { X.push(y.slice(i - look, i)); Y.push(horizons.map((h) => y[i + h - 1])); T.push(t[i - 1]) }
  return { X, Y, T }
}

// ---- Random forest regressor (bagged CART trees, sqrt feature subsampling) ----
type Node = { f: number; thr: number; l: Node; r: Node } | { v: number }
function buildTree(X: number[][], y: number[], idx: number[], depth: number, maxDepth: number, minLeaf: number, nFeat: number): Node {
  const meanV = idx.reduce((s, i) => s + y[i], 0) / idx.length
  if (depth >= maxDepth || idx.length < 2 * minLeaf) return { v: meanV }
  const F = X[0].length; const feats = [...Array(F).keys()].sort(() => Math.random() - 0.5).slice(0, nFeat)
  let best: { f: number; thr: number; score: number; l: number[]; r: number[] } | null = null
  for (const f of feats) {
    const sorted = [...idx].sort((a, b) => X[a][f] - X[b][f]); let sl = 0, sl2 = 0; let sr = 0, sr2 = 0
    for (const i of sorted) { sr += y[i]; sr2 += y[i] ** 2 }
    for (let k = 0; k < sorted.length - 1; k++) {
      const v = y[sorted[k]]; sl += v; sl2 += v * v; sr -= v; sr2 -= v * v
      const nl = k + 1, nr = sorted.length - nl; if (nl < minLeaf || nr < minLeaf || X[sorted[k]][f] === X[sorted[k + 1]][f]) continue
      const score = sl2 - (sl * sl) / nl + sr2 - (sr * sr) / nr
      if (!best || score < best.score) best = { f, thr: (X[sorted[k]][f] + X[sorted[k + 1]][f]) / 2, score, l: sorted.slice(0, nl), r: sorted.slice(nl) }
    }
  }
  if (!best) return { v: meanV }
  return { f: best.f, thr: best.thr, l: buildTree(X, y, best.l, depth + 1, maxDepth, minLeaf, nFeat), r: buildTree(X, y, best.r, depth + 1, maxDepth, minLeaf, nFeat) }
}
const predTree = (n: Node, x: number[]): number => ('v' in n ? n.v : predTree(x[n.f] <= n.thr ? n.l : n.r, x))
export function trainForest(X: number[][], y: number[], trees = 30, maxDepth = 7, minLeaf = 3) {
  const nFeat = Math.max(1, Math.round(Math.sqrt(X[0].length)) + 1); const forest: Node[] = []
  for (let k = 0; k < trees; k++) { const idx = Array.from({ length: X.length }, () => Math.floor(Math.random() * X.length)); forest.push(buildTree(X, y, idx, 0, maxDepth, minLeaf, nFeat)) }
  return (x: number[]) => forest.reduce((s, t) => s + predTree(t, x), 0) / forest.length
}
const feats = (w: number[], t: number) => { const h = (new Date(t).getHours() + new Date(t).getMinutes() / 60) / 24 * Math.PI * 2; return [...w, Math.sin(h), Math.cos(h), w[w.length - 1] - w[0]] }

export interface ModelResult { name: string; mae: number[]; rmse: number[]; testPred: number[][]; forecast: number[]; trainMs: number }
export interface TrainOutput { results: ModelResult[]; testActual: number[][]; testT: number[]; nTrain: number; nTest: number; look: number; last: number; lastT: number }

export async function trainAll(s: Series, opts: { look?: number; epochs?: number; onProgress?: (msg: string) => void } = {}): Promise<TrainOutput> {
  const look = opts.look ?? 12, epochs = opts.epochs ?? 30
  const { X, Y, T } = windows(s.y, s.t, look)
  if (X.length < 40) throw new Error(`Not enough history: need ≥ ${40 + look + 15} minutes of measurements for this location, found ${s.y.length}.`)
  const split = Math.floor(X.length * 0.8)
  const Xtr = X.slice(0, split), Ytr = Y.slice(0, split), Xte = X.slice(split), Yte = Y.slice(split), Tte = T.slice(split)
  const scale = Math.max(1, ...s.y)
  const lastWin = s.y.slice(-look), lastT = s.t[s.t.length - 1]
  const results: ModelResult[] = []
  const evalM = (name: string, pred: number[][], forecast: number[], trainMs: number) => results.push({ name, testPred: pred, forecast, trainMs,
    mae: HORIZONS.map((_, h) => mae(Yte.map((r) => r[h]), pred.map((r) => r[h]))), rmse: HORIZONS.map((_, h) => rmse(Yte.map((r) => r[h]), pred.map((r) => r[h]))) })
  // Persistence baseline
  evalM('Persistence (last value)', Xte.map((x) => HORIZONS.map(() => x[x.length - 1])), HORIZONS.map(() => lastWin[lastWin.length - 1]), 0)
  // Random forest baseline
  opts.onProgress?.('Training Random Forest baseline…'); await new Promise((r) => setTimeout(r, 20))
  let t0 = performance.now()
  const rfs = HORIZONS.map((_, h) => trainForest(Xtr.map((x, i) => feats(x, T[i])), Ytr.map((r) => r[h])))
  evalM('Random Forest', Xte.map((x, i) => rfs.map((f) => Math.max(0, f(feats(x, Tte[i]))))), rfs.map((f) => Math.max(0, f(feats(lastWin, lastT)))), performance.now() - t0)
  // LSTM and GRU
  const tf = await import('@tensorflow/tfjs')
  for (const kind of ['LSTM', 'GRU'] as const) {
    opts.onProgress?.(`Training ${kind} (${epochs} epochs)…`); t0 = performance.now()
    const model = tf.sequential()
    model.add(kind === 'LSTM' ? tf.layers.lstm({ units: 24, inputShape: [look, 1] }) : tf.layers.gru({ units: 24, inputShape: [look, 1] }))
    model.add(tf.layers.dense({ units: HORIZONS.length }))
    model.compile({ optimizer: tf.train.adam(0.01), loss: 'meanSquaredError' })
    const xs = tf.tensor3d(Xtr.map((w) => w.map((v) => [v / scale]))), ys = tf.tensor2d(Ytr.map((r) => r.map((v) => v / scale)))
    await model.fit(xs, ys, { epochs, batchSize: 32, shuffle: true, verbose: 0, callbacks: { onEpochEnd: (e, l) => { if (e % 5 === 4) opts.onProgress?.(`Training ${kind}: epoch ${e + 1}/${epochs}, loss ${(l?.loss as number)?.toFixed(5)}`) } } })
    const xt = tf.tensor3d(Xte.map((w) => w.map((v) => [v / scale])))
    const pt = (model.predict(xt) as import('@tensorflow/tfjs').Tensor).arraySync() as number[][]
    const xf = tf.tensor3d([lastWin.map((v) => [v / scale])]); const pf = ((model.predict(xf) as import('@tensorflow/tfjs').Tensor).arraySync() as number[][])[0]
    evalM(kind, pt.map((r) => r.map((v) => Math.max(0, v * scale))), pf.map((v) => Math.max(0, v * scale)), performance.now() - t0)
    tf.dispose([xs, ys, xt, xf]); model.dispose()
  }
  return { results, testActual: Yte, testT: Tte, nTrain: Xtr.length, nTest: Xte.length, look, last: lastWin[lastWin.length - 1], lastT }
}
