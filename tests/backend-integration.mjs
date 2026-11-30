// Frontend ↔ FastAPI backend integration: JWT login, WebSocket, backend camera registration, YOLOv8 stream worker, MJPEG, BACKEND YOLO measurements.
// Requires: backend on :8000 with CORS_ORIGINS including the frontend origin. Usage: node tests/backend-integration.mjs http://localhost:4300/ /abs/path/video.webm
import { chromium } from 'playwright'
import fs from 'node:fs'
const base = process.argv[2] || 'http://localhost:4300/'; const video = process.argv[3]
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const res = []; const ok = (n, c, x = '') => { res.push([c ? 'PASS' : 'FAIL', n, x]); console.log(c ? '✔' : '✘', n, x) }
page.on('dialog', (d) => d.accept())
try {
  await page.goto(base); await page.getByTestId('demo-admin').click(); await page.getByTestId('stat-locations').waitFor()
  await page.getByTestId('nav-settings').click(); await page.getByTestId('backend-url').fill('http://localhost:8000'); await page.getByTestId('backend-pass').fill('Admin@123')
  await page.getByTestId('backend-test').click(); await page.locator('text=Backend OK').waitFor({ timeout: 15000 }); ok('Backend health + JWT login from browser', true)
  await page.getByTestId('backend-connect').click(); await page.locator('[data-testid="backend-status"]:has-text("connected")').waitFor({ timeout: 15000 }); ok('WebSocket connected', true)
  await page.getByTestId('nav-cameras').click(); await page.getByTestId('add-cam').click(); await page.getByTestId('cam-name').fill('Backend test stream'); await page.getByTestId('cam-kind').selectOption('rtsp'); await page.getByTestId('cam-url').fill(video); await page.getByTestId('cam-save').click()
  const id = (await page.locator('[data-testid^="reg-CAM-"]').last().getAttribute('data-testid')).replace('reg-', '')
  await page.getByTestId('reg-' + id).click(); await page.getByTestId('reg-submit').click(); await page.locator('text=Registered as backend camera').waitFor({ timeout: 15000 }); ok('Camera registered on backend (credentials server-side)', true, id)
  await page.keyboard.press('Escape'); await page.locator('button:has-text("Close")').click().catch(() => {})
  await page.getByTestId('nav-live').click(); await page.getByTestId('add-cctv').click()
  const tile = (await page.locator('[data-testid^="remove-T"]').last().getAttribute('data-testid')).replace('remove-', '')
  await page.getByTestId('tile-cam-' + tile).selectOption(id); await page.getByTestId('start-' + tile).click()
  await page.getByTestId('mjpeg-' + tile).waitFor({ timeout: 20000 }); await page.waitForTimeout(6000)
  const nat = await page.getByTestId('mjpeg-' + tile).evaluate((i) => i.naturalWidth); ok('Annotated MJPEG stream from YOLOv8 worker shown', nat > 0, `width=${nat}`)
  await page.screenshot({ path: '/workspace/smart-crowd-release/screens/18-backend-yolo-stream.png' })
  await page.getByTestId('nav-dashboard').click(); await page.getByTestId('view-real').click(); await page.waitForTimeout(1500)
  ok('Dashboard shows BACKEND YOLO measurements via WebSocket', (await page.locator('[data-testid="area-table"] >> text=BACKEND YOLO').count()) >= 1)
  await page.getByTestId('nav-live').click(); await page.getByTestId('stop-' + tile).click()
} catch (e) { ok('exception', false, String(e).slice(0, 300)) }
const pass = res.filter((r) => r[0] === 'PASS').length; console.log(`${pass}/${res.length} passed`)
fs.writeFileSync('/workspace/smart-crowd-release/backend-integration-results.txt', res.map((r) => r.join(' | ')).join('\n') + `\n\n${pass}/${res.length} passed`)
await browser.close()
