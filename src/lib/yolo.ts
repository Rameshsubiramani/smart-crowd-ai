// YOLOv8n person detector running in the browser with onnxruntime-web (WebGPU when available, otherwise WebAssembly on the CPU).
// Person class only; no face recognition. Model: Ultralytics YOLOv8n (COCO, AGPL-3.0), exported to ONNX.
import type { InferenceSession, Tensor } from 'onnxruntime-web'
import type { Det } from './detector'

export const ORT_VERSION = '1.23.2'
// 12.9 MB model served from the GitHub repo through jsDelivr (pinned tag, cached by the browser); same-origin copy as fallback (local runs).
export const MODEL_URL = 'https://cdn.jsdelivr.net/gh/Rameshsubiramani/smart-crowd-ai@model-v1/public/models/yolov8n.onnx'
const MODEL_CDN = './models/yolov8n.onnx'
type Ort = typeof import('onnxruntime-web')
let ort: Ort | null = null
let session: InferenceSession | null = null
let loading: Promise<InferenceSession> | null = null
export const yoloInfo = { provider: '', loadMs: 0, threads: 1 }

export async function loadYolo(): Promise<InferenceSession> {
  if (session) return session
  if (loading) return loading
  loading = (async () => {
    const t0 = performance.now()
    ort = await import('onnxruntime-web')
    ort.env.logLevel = 'error' // ORT prints harmless warnings (e.g. "Unknown CPU vendor" on virtual CPUs) through console.error
    ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`
    // Multi-threading needs cross-origin isolation (COOP/COEP), which would break the YouTube/Twitch embeds, so 1 thread.
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1
    yoloInfo.threads = ort.env.wasm.numThreads as number
    let buf: ArrayBuffer
    try { const r = await fetch(MODEL_URL); if (!r.ok) throw new Error(String(r.status)); buf = await r.arrayBuffer() }
    catch { const r = await fetch(MODEL_CDN); if (!r.ok) throw new Error('Could not download the YOLO model (' + r.status + ')'); buf = await r.arrayBuffer() }
    const q = new URLSearchParams(location.search); const want = q.get('ep') // ?ep=wasm forces CPU (used for benchmarks)
    let gpu = false
    if (!want || want === 'webgpu') try {
      const ad = await (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ isFallbackAdapter?: boolean; info?: { vendor?: string; architecture?: string; description?: string } } | null> } }).gpu?.requestAdapter()
      const sw = !!ad && (ad.isFallbackAdapter || /swiftshader|llvmpipe|software/i.test(`${ad.info?.vendor} ${ad.info?.architecture} ${ad.info?.description}`))
      gpu = !!ad && (!sw || want === 'webgpu') // software "GPUs" are far slower than WASM
    } catch { gpu = false }
    const eps: string[] = want ? [want] : gpu ? ['webgpu', 'wasm'] : ['wasm']
    // CPU only: run WASM inference in ORT's proxy worker so the page stays responsive while a frame (or its tiles) is processed.
    if (eps[0] === 'wasm' && q.get('proxy') !== '0') ort.env.wasm.proxy = true
    let lastErr: unknown
    for (const ep of eps) {
      try {
        session = await ort.InferenceSession.create(buf, { executionProviders: [ep], graphOptimizationLevel: 'all', logSeverityLevel: 3 })
        // warm-up (WebGPU compiles shaders on the first run)
        const x = new ort.Tensor('float32', new Float32Array(3 * 640 * 640), [1, 3, 640, 640]); await session.run({ [session.inputNames[0]]: x })
        if (ep === 'webgpu' && !want) { // keep WebGPU only if it is actually faster than the CPU path (~350 ms per 640 frame on a laptop CPU)
          const t = performance.now(); await session.run({ [session.inputNames[0]]: x }); if (performance.now() - t > 300) { await session.release(); session = null; continue }
        }
        yoloInfo.provider = ep; break
      } catch (e) { lastErr = e; session = null }
    }
    if (!session) throw lastErr
    yoloInfo.loadMs = performance.now() - t0
    return session
  })()
  try { return await loading } catch (e) { loading = null; throw e }
}

let queue: Promise<unknown> = Promise.resolve() // one inference at a time (several tiles may share the session)
const serial = <T,>(f: () => Promise<T>): Promise<T> => { const p = queue.then(f, f); queue = p.catch(() => undefined); return p }

type Src = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
const srcSize = (s: Src) => s instanceof HTMLVideoElement ? [s.videoWidth, s.videoHeight] : s instanceof HTMLImageElement ? [s.naturalWidth, s.naturalHeight] : [s.width, s.height]
let cv: HTMLCanvasElement | null = null

/** One letterboxed pass over the crop (sx,sy,sw,sh) at S×S input. Returns boxes in source pixels. */
async function pass(src: Src, S: number, sx: number, sy: number, sw: number, sh: number, minScore: number): Promise<Det[]> {
  const sess = await loadYolo(); const o = ort!
  cv ||= document.createElement('canvas'); cv.width = S; cv.height = S
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  const r = Math.min(S / sw, S / sh), nw = Math.round(sw * r), nh = Math.round(sh * r), px = Math.floor((S - nw) / 2), py = Math.floor((S - nh) / 2)
  ctx.fillStyle = 'rgb(114,114,114)'; ctx.fillRect(0, 0, S, S); ctx.drawImage(src, sx, sy, sw, sh, px, py, nw, nh)
  const px8 = ctx.getImageData(0, 0, S, S).data; const N = S * S; const f = new Float32Array(3 * N)
  for (let i = 0, j = 0; i < N; i++, j += 4) { f[i] = px8[j] / 255; f[i + N] = px8[j + 1] / 255; f[i + 2 * N] = px8[j + 2] / 255 }
  const out = await serial(() => sess.run({ [sess.inputNames[0]]: new o.Tensor('float32', f, [1, 3, S, S]) }))
  const t = out[sess.outputNames[0]] as Tensor; const d = t.data as Float32Array; const A = t.dims[2] // [1, 84, A]
  const res: Det[] = []
  for (let a = 0; a < A; a++) {
    const sc = d[4 * A + a]; if (sc < minScore) continue // row 4 = class 0 "person"
    const cx = d[a], cy = d[A + a], w = d[2 * A + a], h = d[3 * A + a]
    res.push({ x: (cx - w / 2 - px) / r + sx, y: (cy - h / 2 - py) / r + sy, w: w / r, h: h / r, score: sc })
  }
  return res
}

function iou(a: Det, b: Det) { const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h); const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1); return i / (a.w * a.h + b.w * b.h - i || 1) }
export function nms(ds: Det[], thr = 0.5) { const s = ds.sort((a, b) => b.score - a.score), keep: Det[] = []; for (const d of s) if (keep.every((k) => iou(k, d) < thr)) keep.push(d); return keep }

/** Person detection. tiles=n (or -1 = auto from the frame width) adds a SAHI-style n×n sliced pass (20 % overlap) for small/far people on wide cameras;
 *  boxes cut by an inner tile edge are dropped (the full-frame pass covers those people) and all passes are merged with NMS. */
export async function yoloDetect(src: Src, S: number, minScore: number, tiles = 0): Promise<Det[]> {
  const [W, H] = srcSize(src); if (!W || !H) return []
  const all = await pass(src, S, 0, 0, W, H, minScore)
  if (tiles < 0) tiles = Math.max(2, Math.min(4, Math.round(W / 320))) // auto: ~320 px source tiles, upscaled to S (2×2 … 4×4)
  if (tiles > 1) {
    const ov = 0.2, tw = Math.floor(W / (tiles - (tiles - 1) * ov)), th = Math.floor(H / (tiles - (tiles - 1) * ov))
    for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) {
      const x0 = Math.floor(j * tw * (1 - ov)), y0 = Math.floor(i * th * (1 - ov)), cw = Math.min(tw, W - x0), ch = Math.min(th, H - y0)
      for (const b of await pass(src, S, x0, y0, cw, ch, minScore)) {
        const cut = (b.x < x0 + 2 && x0 > 0) || (b.y < y0 + 2 && y0 > 0) || (b.x + b.w > x0 + cw - 2 && x0 + cw < W) || (b.y + b.h > y0 + ch - 2 && y0 + ch < H)
        if (!cut) all.push(b)
      }
    }
  }
  return nms(all, 0.5)
}

/** State kept per video view by the "auto" mode. */
export interface AutoCtx { wide?: boolean; hint?: boolean; frames?: number; S?: number; ms640?: number; mode?: string; tiles?: number; medianH?: number }
const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
export const AUTO_TILE_CONF = 0.2 // tile passes upscale far people, so a slightly higher bar than the full pass keeps the extra boxes real
export const WIDE_MEDIAN_H = 0.14 // median person height (fraction of frame height) below which a scene counts as "far / wide"
export const WIDE_DENSE_N = 10 // …or at least this many people on a frame ≥ 800 px wide
/** Auto mode: one full-frame pass (adaptive 960→640 when the device is slow). When the people are small (far / wide / high-angle cameras such as
 *  Times Square, EarthCam, Skyline) or the scene is dense, sliced tiles are added on top and merged, so far-away people are not missed. */
export async function yoloAuto(src: Src, minScore: number, ctx: AutoCtx): Promise<Det[]> {
  const [W, H] = srcSize(src); if (!W || !H) return []
  ctx.frames = (ctx.frames || 0) + 1; ctx.S ||= 960
  const t0 = performance.now(); const full = await pass(src, ctx.S, 0, 0, W, H, minScore)
  const ms = performance.now() - t0; const ms640 = ms * (640 / ctx.S) ** 2; ctx.ms640 = ctx.ms640 ? ctx.ms640 * 0.6 + ms640 * 0.4 : ms640
  let dets = nms(full, 0.5)
  const solid = dets.filter((d) => d.score >= 0.3); const mh = solid.length >= 3 ? median(solid.map((d) => d.h / H)) : 1; ctx.medianH = mh
  const looksWide = W >= 800 && ((solid.length >= 3 && mh < WIDE_MEDIAN_H) || dets.length >= WIDE_DENSE_N)
  if (ctx.wide === undefined) ctx.wide = !!ctx.hint || looksWide
  else if (ctx.frames % 6 === 0) ctx.wide = !!ctx.hint || looksWide || (ctx.wide && solid.length >= 3 && mh < 0.2) // sticky: tiles lower the median, so only leave when people are clearly large
  if (W < 800) ctx.wide = false
  // adaptive input size: slow CPUs (no WebGPU, one WASM thread) drop to 640 for the full pass
  const per640 = ctx.ms640 || 400
  if (ctx.S === 960 && per640 > 1100) ctx.S = 640; else if (ctx.S === 640 && per640 < 450) ctx.S = 960
  ctx.mode = 'single-pass'; ctx.tiles = 0
  if (ctx.wide) {
    // 2×2 tiles for 1280-wide sources, 3×3 for 1920; fewer when one 640 pass is slow (time budget ≈ 9 s per frame)
    let n = Math.max(2, Math.min(3, Math.round(W / 560))); while (n > 2 && (1 + n * n) * per640 > 9000) n--
    const ov = 0.2, tw = Math.floor(W / (n - (n - 1) * ov)), th = Math.floor(H / (n - (n - 1) * ov)); const tc = Math.max(minScore, AUTO_TILE_CONF)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x0 = Math.floor(j * tw * (1 - ov)), y0 = Math.floor(i * th * (1 - ov)), cw = Math.min(tw, W - x0), ch = Math.min(th, H - y0)
      for (const b of await pass(src, 640, x0, y0, cw, ch, tc)) {
        const cut = (b.x < x0 + 2 && x0 > 0) || (b.y < y0 + 2 && y0 > 0) || (b.x + b.w > x0 + cw - 2 && x0 + cw < W) || (b.y + b.h > y0 + ch - 2 && y0 + ch < H)
        if (!cut) dets.push(b)
      }
    }
    dets = nms(dets, 0.5); ctx.mode = 'wide-area tiles'; ctx.tiles = n
  }
  return dets
}
