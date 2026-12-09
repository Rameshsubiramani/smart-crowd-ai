// Exercise the CSP-sensitive paths: YOLO (jsDelivr wasm + worker), COCO-SSD (tfjs model download), hls.js worker, PeerJS, QR, PDF export.
import { chromium } from 'playwright'
const base = process.argv[2] || 'http://localhost:4321/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const p = await b.newPage(); const csp = []
p.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 220)) })
await p.goto(base); await p.getByTestId('login-user').fill('admin'); await p.getByTestId('login-pass').fill('Admin@123'); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor()
const r = await p.evaluate(async () => { const D = window.__scaDetector; const out = {}; const im = new Image(); im.src = './samples/research/frame_2.jpg'; await im.decode()
  for (const k of ['yolo-960', 'lite_mobilenet_v2']) { try { await D.loadDetector(k); out[k] = (await D.detectPersons(im, 0.3, k)).length + ' people, ' + D.backend } catch (e) { out[k] = 'ERR ' + e.message } } return out })
console.log('detectors', r)
await p.goto(base + '#/live'); await p.getByTestId('add-phone').click(); await p.waitForTimeout(4000); console.log('phone QR', await p.locator('[data-testid^="phone-qr-"]').count())
await p.getByTestId('add-link').click(); await p.waitForTimeout(500); const tid = (await p.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', '')
await p.getByTestId(`link-url-${tid}`).fill('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'); await p.getByTestId(`start-${tid}`).click(); await p.waitForTimeout(25000)
console.log('hls state', await p.getByTestId(`link-${tid}-state`).getAttribute('data-state'), await p.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null))
console.log('CSP violations:', csp.length, csp.slice(0, 8)); await b.close()
