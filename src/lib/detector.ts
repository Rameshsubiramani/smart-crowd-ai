// Real in-browser person detection with TensorFlow.js COCO-SSD (person class only). No face recognition is performed.
import type { ObjectDetection } from '@tensorflow-models/coco-ssd'
import type { AutoCtx } from './yolo'
export type { AutoCtx }

export interface Det { x: number; y: number; w: number; h: number; score: number }
export interface Track extends Det { id: number; age: number; missed: number; trail: [number, number][] }

let model: ObjectDetection | null = null
let loading: Promise<ObjectDetection> | null = null
let loadedBase = ''
export let backendName = ''
export const modelInfo = { name: '', loadMs: 0 }

export type ModelKey = 'auto' | 'yolo-640' | 'yolo-960' | 'yolo-640-tiled' | 'lite_mobilenet_v2' | 'mobilenet_v2'
/** Model choices. `conf` = recommended confidence threshold, tuned on the dev split (MOT17-09) only. */
export const MODELS: Record<ModelKey, { label: string; size?: number; tiles?: number; conf: number; yolo: boolean }> = {
  'auto': { label: 'Auto (default) – YOLOv8n; adds sliced tiles automatically for wide / far / high-angle cameras', size: 960, tiles: -2, conf: 0.15, yolo: true },
  // Thresholds tuned on MOT17-09/04/02 + OpenCV vtest frames (leave-one-sequence-out picked 0.1–0.2 for YOLO single-pass).
  'yolo-960': { label: 'YOLOv8n 960 – most accurate (default, ~1.3 FPS on a laptop CPU)', size: 960, conf: 0.15, yolo: true },
  'yolo-640': { label: 'YOLOv8n 640 – faster (~2.5 FPS on CPU)', size: 640, conf: 0.15, yolo: true },
  'yolo-640-tiled': { label: 'YOLOv8n + sliced tiles – wide / far cameras (e.g. Times Square), slow', size: 640, tiles: -1, conf: 0.3, yolo: true },
  'lite_mobilenet_v2': { label: 'COCO-SSD lite – old model, fastest, low-end fallback', conf: 0.4, yolo: false },
  'mobilenet_v2': { label: 'COCO-SSD MobileNetV2 – old model (fallback)', conf: 0.4, yolo: false },
}
export const DEFAULT_MODEL: ModelKey = 'auto'
let active: ModelKey = DEFAULT_MODEL
const norm = (k: string): ModelKey => (k in MODELS ? (k as ModelKey) : DEFAULT_MODEL)

async function loadCoco(base: 'lite_mobilenet_v2' | 'mobilenet_v2') {
  if (model && loadedBase === base) return model
  if (loading && loadedBase === base) return loading
  loadedBase = base
  loading = (async () => {
    const t0 = performance.now()
    const tf = await import('@tensorflow/tfjs')
    try { if (!(await tf.setBackend('webgl'))) throw new Error('no webgl') } catch { await tf.setBackend('cpu') }
    await tf.ready(); backendName = tf.getBackend()
    const coco = await import('@tensorflow-models/coco-ssd')
    const m = await coco.load({ base })
    model = m; modelInfo.name = `COCO-SSD (${base})`; modelInfo.loadMs = performance.now() - t0
    return m
  })()
  try { return await loading } catch (e) { loading = null; model = null; throw e }
}

/** Load the selected detector. If YOLO cannot load (old browser, no WebAssembly, download blocked) COCO-SSD lite is used instead. */
export async function loadDetector(key: string = DEFAULT_MODEL): Promise<void> {
  const k = norm(key); active = k; const m = MODELS[k]
  if (!m.yolo) { await loadCoco(k as 'lite_mobilenet_v2' | 'mobilenet_v2'); return }
  try {
    const y = await import('./yolo'); await y.loadYolo()
    backendName = y.yoloInfo.provider === 'webgpu' ? 'webgpu' : `wasm-cpu×${y.yoloInfo.threads}`; modelInfo.name = 'YOLOv8n ' + m.size + (m.tiles === -2 ? ' (auto tiles)' : m.tiles ? ' + sliced tiles' : ''); modelInfo.loadMs = y.yoloInfo.loadMs
  } catch (e) {
    console.warn('YOLO unavailable, falling back to COCO-SSD lite', e); active = 'lite_mobilenet_v2'; await loadCoco('lite_mobilenet_v2'); if (!modelInfo.name.includes('fallback')) modelInfo.name += ' (fallback – YOLO failed to load)'
  }
}
export const detectorReady = () => (MODELS[active].yolo ? !!modelInfo.name : !!model)
export const activeModel = () => active

/** Person detections. `key` defaults to the last loaded model. */
export async function detectPersons(input: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement, minScore = 0.4, key?: string, ctx?: AutoCtx): Promise<Det[]> {
  const k = key ? norm(key) : active; const m = MODELS[k]
  if (m.yolo && MODELS[active].yolo) { const y = await import('./yolo'); return m.tiles === -2 ? y.yoloAuto(input, minScore, ctx || {}) : y.yoloDetect(input, m.size!, minScore, m.tiles || 0) }
  const c = model || (await loadCoco('lite_mobilenet_v2'))
  const preds = await c.detect(input, 100, minScore)
  return preds.filter((p) => p.class === 'person').map((p) => ({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3], score: p.score }))
}
if (typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__scaDetector = { loadDetector, detectPersons, MODELS, modelInfo, get backend() { return backendName } }

export function iou(a: Det, b: Det) {
  const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  return inter / (a.w * a.h + b.w * b.h - inter || 1)
}

/** Lightweight ByteTrack-style tracker for the browser: high-confidence detections are matched first by IoU,
 *  then low-confidence ones, with a centroid-distance fallback. The full ByteTrack runs in the Python backend. */
export class Tracker {
  tracks: Track[] = []; nextId = 1
  iouThr = 0.25; maxMissed = 10; highThr = 0.6
  reset() { this.tracks = []; this.nextId = 1 }
  update(dets: Det[]) {
    const unmatched = new Set(this.tracks.map((_, i) => i))
    const assign = (pool: Det[]) => {
      const left: Det[] = []
      for (const d of pool.sort((a, b) => b.score - a.score)) {
        let best = -1, bestS = 0
        for (const i of unmatched) {
          const t = this.tracks[i]; let s = iou(t, d)
          if (s < this.iouThr) { const dx = t.x + t.w / 2 - (d.x + d.w / 2), dy = t.y + t.h / 2 - (d.y + d.h / 2); const dist = Math.hypot(dx, dy); const lim = Math.max(t.w, t.h) * 0.6; s = dist < lim ? (this.iouThr * (1 - dist / lim)) : 0 }
          if (s > bestS) { bestS = s; best = i }
        }
        if (best >= 0 && bestS > 0) { const t = this.tracks[best]; Object.assign(t, d); t.age++; t.missed = 0; t.trail.push([d.x + d.w / 2, d.y + d.h]); if (t.trail.length > 30) t.trail.shift(); unmatched.delete(best) }
        else left.push(d)
      }
      return left
    }
    const high = dets.filter((d) => d.score >= this.highThr), low = dets.filter((d) => d.score < this.highThr)
    const newHigh = assign(high); assign(low)
    for (const i of unmatched) this.tracks[i].missed++
    for (const d of newHigh.concat(low.filter((d) => d.score >= this.highThr * 0.75 && !this.tracks.some((t) => t.missed === 0 && iou(t, d) > 0.3))))
      this.tracks.push({ ...d, id: this.nextId++, age: 1, missed: 0, trail: [[d.x + d.w / 2, d.y + d.h]] })
    this.tracks = this.tracks.filter((t) => t.missed <= this.maxMissed)
    return this.tracks.filter((t) => t.missed === 0)
  }
}

/** Count shown to the user. It must match the boxes drawn on the current frame, so it is never a median over old frames.
 *  When frames arrive quickly (≥ 2 per second) a mean of the last 3 frames removes flicker; on slow sources (wide-area tiles, CPU-only browsers)
 *  every frame is far apart in time, so the count is simply what is detected on the current frame. */
export class CountSmoother {
  private h: { n: number; t: number }[] = []
  push(n: number, now = performance.now()) {
    this.h = this.h.filter((x) => now - x.t <= 1500); this.h.push({ n, t: now }); if (this.h.length > 3) this.h.shift()
    return this.h.length < 2 ? n : Math.round(this.h.reduce((a, x) => a + x.n, 0) / this.h.length)
  }
}

/** Count people per grid cell using each person's foot point (bottom-centre of the box). */
export function regionCounts(dets: Det[], W: number, H: number, rows: number, cols: number) {
  const out = new Array(rows * cols).fill(0)
  for (const d of dets) {
    const cx = Math.min(cols - 1, Math.max(0, Math.floor(((d.x + d.w / 2) / W) * cols)))
    const cy = Math.min(rows - 1, Math.max(0, Math.floor(((d.y + d.h) / H) * rows)))
    out[cy * cols + cx]++
  }
  return out
}

/** Decaying density accumulator rendered as a colour heatmap. */
export class Heat {
  w = 64; h = 48; buf = new Float32Array(64 * 48); canvas = document.createElement('canvas')
  constructor() { this.canvas.width = this.w; this.canvas.height = this.h }
  reset() { this.buf.fill(0) }
  add(dets: Det[], W: number, H: number, decay = 0.92) {
    for (let i = 0; i < this.buf.length; i++) this.buf[i] *= decay
    for (const d of dets) {
      const cx = ((d.x + d.w / 2) / W) * this.w, cy = ((d.y + d.h * 0.8) / H) * this.h, r = Math.max(2, (d.w / W) * this.w * 0.9)
      for (let y = Math.max(0, Math.floor(cy - 2 * r)); y < Math.min(this.h, cy + 2 * r); y++)
        for (let x = Math.max(0, Math.floor(cx - 2 * r)); x < Math.min(this.w, cx + 2 * r); x++)
          this.buf[y * this.w + x] += Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r)) * 0.35
    }
  }
  render(alpha = 0.55) {
    const ctx = this.canvas.getContext('2d')!; const img = ctx.createImageData(this.w, this.h)
    for (let i = 0; i < this.buf.length; i++) {
      const v = Math.min(1, this.buf[i]); const [r, g, b] = ramp(v)
      img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = v < 0.03 ? 0 : Math.round(255 * alpha * Math.min(1, v * 1.6))
    }
    ctx.putImageData(img, 0, 0); return this.canvas
  }
}
export function ramp(v: number): [number, number, number] {
  const stops: [number, number, number, number][] = [[0, 30, 64, 175], [0.3, 34, 197, 94], [0.55, 234, 179, 8], [0.75, 249, 115, 22], [1, 239, 68, 68]]
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) { const a = stops[i - 1], b = stops[i], t = (v - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t] }
  return [239, 68, 68]
}
