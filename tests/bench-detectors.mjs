// Runs every in-browser detector of the app on the same frames inside real Chrome and dumps raw detections + timings.
// Accuracy is scored afterwards (same protocol as the Python eval). Usage: node tests/bench-detectors.mjs <manifest.json> <out.json> [baseUrl] [ep]
import { chromium } from 'playwright'
import fs from 'node:fs'
const [manifestPath, outPath, base = 'http://localhost:4321/', ep = 'wasm'] = process.argv.slice(2)
const man = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const models = (process.env.MODELS || 'lite_mobilenet_v2,mobilenet_v2,yolo-640,yolo-960,yolo-640-tiled').split(',')
const sets = (process.env.SETS || 'eval,seq,ts').split(',')
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] })
const p = await b.newPage(); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text().slice(0, 200)) })
await p.route('**/bench/*.jpg', (r) => r.fulfill({ body: fs.readFileSync(man[+r.request().url().match(/(\d+)\.jpg$/)[1]].path), contentType: 'image/jpeg' }))
await p.goto(base + (ep ? '?ep=' + ep : '')); await p.waitForFunction(() => window.__scaDetector)
const out = { ep, ua: await p.evaluate(() => navigator.userAgent), cores: await p.evaluate(() => navigator.hardwareConcurrency), results: {} }
for (const key of models) {
  const r = await p.evaluate(async ({ key, man, sets }) => {
    const D = window.__scaDetector; const t0 = performance.now(); await D.loadDetector(key); const loadMs = performance.now() - t0
    const res = []; for (let i = 0; i < man.length; i++) { if (!sets.includes(man[i].set)) continue
      const im = new Image(); im.src = `/bench/${i}.jpg`; await im.decode()
      if (!res.length) await D.detectPersons(im, 0.05, key) // warm-up
      const a = performance.now(); const d = await D.detectPersons(im, 0.05, key); const ms = performance.now() - a
      res.push({ i, w: im.naturalWidth, h: im.naturalHeight, ms, dets: d.map((x) => [x.x, x.y, x.w, x.h, x.score]) }) }
    return { key, loadMs, name: D.modelInfo.name, backend: D.backend, res }
  }, { key, man, sets })
  const ms = r.res.filter((x) => man[x.i].set === 'eval').map((x) => x.ms)
  console.log(key, r.name, r.backend, 'load', Math.round(r.loadMs), 'ms; mean', Math.round(ms.reduce((a, b) => a + b, 0) / ms.length), 'ms/frame on eval set')
  out.results[key] = r; fs.writeFileSync(outPath, JSON.stringify(out))
}
await b.close()
