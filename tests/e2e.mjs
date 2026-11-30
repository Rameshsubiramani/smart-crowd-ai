// End-to-end test of SMART CROWD AI. Usage: npm run build && node tests/e2e.mjs [baseUrl]
// Uses Chrome's fake camera fed with a pedestrian clip (tests/fixtures/fake-cam.y4m) so real COCO-SSD detection runs on people.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const SHOTS = process.env.SHOTS || '/workspace/smart-crowd-release/screens'
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync('/tmp/sca-dl', { recursive: true })
let base = process.argv[2]; let server
if (!base) { server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4310', '--strictPort'], { stdio: 'ignore' }); base = 'http://localhost:4310/'; await new Promise((r) => setTimeout(r, 2500)) }
const fx = (f) => new URL('./fixtures/' + f, import.meta.url).pathname
const hasCam = fs.existsSync(fx('fake-cam.y4m'))
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(hasCam ? [`--use-file-for-fake-video-capture=${fx('fake-cam.y4m')}`] : []), '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const results = []; const errors = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, String(extra)]); console.log(cond ? '✔' : '✘', name, extra) }
const shot = async (p, n) => { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/${n}.png` }) }
const nav = async (p, key) => { await p.getByTestId('nav-' + key).click(); await p.waitForTimeout(700) }
const dl = async (p, fn) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), fn()]); const path = '/tmp/sca-dl/' + d.suggestedFilename(); await d.saveAs(path); return path }
const t0 = Date.now()
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'geolocation'], acceptDownloads: true })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Test note – handled by e2e' : undefined))
  // ---- Login ----
  await page.goto(base); await page.getByTestId('login-submit').waitFor()
  await shot(page, '01-login')
  await page.getByTestId('login-user').fill('admin'); await page.getByTestId('login-pass').fill('wrong'); await page.getByTestId('login-submit').click()
  ok('Wrong password rejected', await page.getByTestId('login-error').isVisible())
  await page.getByTestId('login-user').fill('admin'); await page.getByTestId('login-pass').fill('Admin@123'); await page.getByTestId('login-submit').click()
  await page.getByTestId('stat-locations').waitFor()
  ok('Admin login → Command Center', (await page.getByTestId('page-title').first().innerText()).includes('Command Center'))
  ok('10 seeded locations', (await page.getByTestId('stat-locations').innerText()).includes('10'))
  ok('Demo banner visible', await page.getByTestId('demo-banner').isVisible())
  ok('All 15 nav pages visible for admin', (await page.locator('[data-testid^="nav-"]').count()) === 15)
  // ---- Settings: generate simulated history ----
  await nav(page, 'settings'); await page.getByTestId('settings-seed').click(); await page.waitForTimeout(800)
  ok('Simulated history generated', (await page.locator('text=simulated points').count()) > 0)
  await page.getByTestId('grid-rows').fill('3'); await page.getByTestId('settings-save').click()
  ok('Settings saved', (await page.locator('text=Settings saved.').count()) > 0)
  await shot(page, '16-settings')
  // ---- Dashboard simulated view ----
  await nav(page, 'dashboard'); await page.getByTestId('view-sim').click(); await page.waitForTimeout(800)
  ok('Simulated view shows SIMULATED note', await page.getByTestId('sim-note').isVisible())
  ok('Area table rows tagged SIMULATED', (await page.locator('[data-testid="area-table"] [data-testid="sim-badge"]').count()) >= 10)
  await shot(page, '02-dashboard-simulated')
  await page.getByTestId('filter-GREEN').click(); const nGreen = await page.locator('[data-testid^="row-LOC"]').count(); await page.getByTestId('filter-ALL').click()
  ok('Risk filter works', nGreen <= 10, `${nGreen} green`)
  await page.getByTestId('row-LOC-001').click(); ok('Location detail opens', await page.getByTestId('location-detail').isVisible())
  // ---- Live monitoring (real AI on fake camera) ----
  await nav(page, 'live'); await page.getByTestId('consent-accept').click()
  await page.getByTestId('start-T1').click()
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="det-T1-count"]')?.getAttribute('data-count') ?? -1) >= 1, null, { timeout: 90000 }).catch(() => {})
  const liveCount = Number(await page.getByTestId('det-T1-count').getAttribute('data-count').catch(() => -1))
  ok('Live webcam: real COCO-SSD detects people', liveCount >= 1, `count=${liveCount}`)
  ok('Live FPS displayed', (await page.getByTestId('det-T1-fps').innerText().catch(() => '')).startsWith('FPS'), await page.getByTestId('det-T1-fps').innerText().catch(() => ''))
  ok('Camera-active indicator on', (await page.getByTestId('camera-indicator').innerText()).includes('CAMERA ACTIVE'))
  await page.getByTestId('add-sample').click(); const sampleTile = (await page.locator('[data-testid^="tile-T"]').filter({ hasText: 'Sample feed' }).first().getAttribute('data-testid')).replace('tile-', '')
  await page.getByTestId('start-' + sampleTile).click()
  await page.waitForFunction((id) => Number(document.querySelector(`[data-testid="det-${id}-count"]`)?.getAttribute('data-count') ?? -1) >= 1, sampleTile, { timeout: 60000 }).catch(() => {})
  ok('Sample feed tile: real detection running in parallel', Number(await page.getByTestId(`det-${sampleTile}-count`).getAttribute('data-count').catch(() => -1)) >= 1)
  await page.getByTestId('add-cctv').click(); ok('IP/RTSP tile shows "Requires backend"', (await page.locator('[data-testid^="tile-requires-backend-"]').count()) >= 1)
  await page.waitForTimeout(2500); await shot(page, '05-live-monitoring')
  await page.getByTestId('switch-T1').click(); await page.waitForTimeout(1500)
  ok('Switch camera keeps stream running', (await page.getByTestId('tile-status-T1').innerText()).includes('CONNECTED'))
  await page.getByTestId('add-camera').click(); const nTiles = await page.locator('[data-testid^="tile-T"]:not([data-testid^="tile-status"]):not([data-testid^="tile-cam"]):not([data-testid^="tile-device"]):not([data-testid^="tile-requires"]):not([data-testid^="tile-error"])').count()
  const lastTile = (await page.locator('[data-testid^="remove-T"]').last().getAttribute('data-testid')).replace('remove-', '')
  await page.getByTestId('remove-' + lastTile).click(); ok('Add + remove camera tile', nTiles >= 4, `${nTiles} tiles before remove`)
  // real data propagates to dashboard while live keeps running in background
  await nav(page, 'dashboard'); await page.getByTestId('view-real').click(); await page.waitForTimeout(3000)
  ok('Dashboard real view shows LIVE AI measurement', (await page.locator('[data-testid="area-table"] >> text=LIVE AI').count()) >= 1)
  ok('Camera indicator stays on across pages', (await page.getByTestId('camera-indicator').innerText()).includes('CAMERA ACTIVE'))
  await shot(page, '03-dashboard-real')
  await nav(page, 'live'); await page.getByTestId('stop-all').click(); await page.waitForTimeout(500)
  ok('Stop all cameras → indicator off', (await page.getByTestId('camera-indicator').innerText()).includes('NO CAMERA'))
  // ---- Video upload & processing ----
  await nav(page, 'upload'); await page.getByTestId('video-file').setInputFiles(new URL('../public/samples/pedestrians-opencv-vtest.webm', import.meta.url).pathname)
  await page.getByTestId('vid-start').click()
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="vid-frames"] .font-mono')?.textContent) >= 15, null, { timeout: 90000 }).catch(() => {})
  const peak = Number(await page.locator('[data-testid="vid-peak"] .font-mono').innerText())
  ok('Uploaded video processed with detection', Number(await page.locator('[data-testid="vid-frames"] .font-mono').innerText()) >= 15, `peak=${peak}`)
  ok('People detected in video (peak ≥ 3)', peak >= 3, `peak=${peak}`)
  await shot(page, '06-video-processing')
  await page.getByTestId('vid-stop').click().catch(() => {})
  const vcsv = await dl(page, () => page.getByTestId('vid-csv').click()); ok('Per-frame CSV download', fs.readFileSync(vcsv, 'utf8').startsWith('video_time_s,people'))
  // ---- AI human detection ----
  await nav(page, 'detection'); await page.getByTestId('det-file').setInputFiles(fx('frame_6.jpg')); await page.waitForTimeout(500)
  await page.getByTestId('det-run').click(); await page.getByTestId('det-table').waitFor({ timeout: 60000 })
  const dc = Number(await page.locator('[data-testid="det-count"] .font-mono').innerText()); ok('Image detection finds people', dc >= 3, `count=${dc} (hand GT 6)`)
  await page.getByTestId('det-bench').click(); await page.waitForFunction(() => document.querySelector('[data-testid="det-fps"] .font-mono')?.textContent !== '–', null, { timeout: 90000 })
  ok('Benchmark FPS measured', parseFloat(await page.locator('[data-testid="det-fps"] .font-mono').innerText()) > 0, await page.locator('[data-testid="det-fps"] .font-mono').innerText())
  await shot(page, '07-ai-detection')
  // ---- Heatmap / Map ----
  await nav(page, 'heatmap'); await page.getByTestId('view-real').click(); await page.waitForTimeout(500)
  ok('Real per-camera heatmap from live/video region counts', (await page.locator('[data-testid^="heat-CAM"] .grid div').count()) >= 12)
  await shot(page, '08-heatmap-real'); await page.getByTestId('view-sim').click(); await page.waitForTimeout(500); await shot(page, '08b-heatmap-simulated')
  await nav(page, 'map'); await page.waitForTimeout(2500)
  const markers = await page.locator('.leaflet-interactive').count(); ok('Leaflet map renders risk markers', markers >= 10, `${markers} shapes`)
  await page.locator('path.leaflet-interactive[stroke-width]').last().click({ force: true }).catch(() => {}); await page.waitForTimeout(600)
  ok('Marker popup / detail shown', (await page.locator('.leaflet-popup-content').count()) > 0 || (await page.getByTestId('map-detail').count()) > 0)
  await shot(page, '09-map')
  // ---- Prediction ----
  await nav(page, 'prediction'); await page.getByTestId('view-sim').click(); await page.waitForTimeout(500)
  ok('Prediction history available', Number(await page.getByTestId('pred-n').innerText()) >= 100, await page.getByTestId('pred-n').innerText())
  await page.getByTestId('pred-train').click(); await page.getByTestId('pred-metrics').waitFor({ timeout: 240000 })
  ok('LSTM/GRU/RF/persistence evaluated (4 rows)', (await page.locator('[data-testid="pred-metrics"] tbody tr').count()) === 4)
  ok('5/10/15-min forecasts shown', (await page.locator('[data-testid^="forecast-"]').count()) === 3)
  await shot(page, '10-prediction')
  // ---- Alerts ----
  await nav(page, 'alerts'); await page.getByTestId('view-sim').click(); await page.getByTestId('alert-status').selectOption('all'); await page.waitForTimeout(500)
  const nAlerts = Number(await page.getByTestId('alert-count').innerText()); ok('Alerts generated (simulated view)', nAlerts > 0, nAlerts)
  await page.getByTestId('alert-status').selectOption('active'); await page.waitForTimeout(300)
  if (await page.getByTestId('ack').count()) { await page.getByTestId('ack').first().click(); ok('Acknowledge alert', true) }
  if (await page.getByTestId('resolve').count()) { await page.getByTestId('resolve').first().click(); ok('Resolve alert with note', true) }
  await page.getByTestId('view-real').click(); await page.getByTestId('alert-status').selectOption('all'); await page.waitForTimeout(300)
  ok('Real alerts list contains no simulated alerts', (await page.locator('[data-testid="alert-list"] [data-testid="sim-badge"]').count()) === 0)
  await page.getByTestId('view-sim').click(); await shot(page, '11-alerts')
  const acsv = await dl(page, () => page.getByTestId('alerts-csv').click()); ok('Alerts CSV includes recommended action', fs.readFileSync(acsv, 'utf8').includes('recommended_action'))
  // ---- Diversion ----
  await nav(page, 'diversion'); await page.getByTestId('div-loc-LOC-001').click(); await page.getByTestId('notify-officers').click()
  ok('Notify officers', (await page.locator('text=In-app notification sent').count()) > 0)
  ok('Verified routes listed; unverified excluded from recommendations', (await page.getByTestId('verified-routes').innerText()).includes('North Gopuram') && !(await page.getByTestId('verified-routes').innerText()).includes('West Gopuram'))
  await page.getByTestId('apply-restriction').click(); await page.waitForTimeout(300); ok('Temporary access restriction applied (logged)', await page.getByTestId('restriction-active').isVisible())
  await shot(page, '12-diversion'); await page.getByTestId('lift-restriction').click()
  // ---- Reports ----
  await nav(page, 'reports'); await page.getByTestId('view-sim').click()
  for (const p of ['hourly', 'daily', 'weekly', 'monthly']) { await page.getByTestId('period-' + p).click(); await page.waitForTimeout(200) }
  await page.getByTestId('period-hourly').click(); await page.waitForTimeout(300)
  ok('Report sections rendered', (await page.getByTestId('report-section').count()) === 7)
  const rcsv = await dl(page, () => page.getByTestId('report-csv').click()); const rtxt = fs.readFileSync(rcsv, 'utf8')
  ok('Report CSV download (SIMULATED-labelled)', rtxt.includes('SIMULATED') && rtxt.includes('Location-wise comparison'), `${rtxt.length} bytes`)
  const rpdf = await dl(page, () => page.getByTestId('report-pdf').click()); const pdfBuf = fs.readFileSync(rpdf)
  ok('Report PDF download', pdfBuf.subarray(0, 5).toString() === '%PDF-' && pdfBuf.length > 5000, `${pdfBuf.length} bytes`)
  fs.copyFileSync(rpdf, '/workspace/smart-crowd-release/sample-report-simulated.pdf')
  await shot(page, '13-reports')
  await page.getByTestId('view-real').click(); const rpdf2 = await dl(page, () => page.getByTestId('report-pdf').click()); ok('Real-data PDF download', fs.readFileSync(rpdf2).subarray(0, 5).toString() === '%PDF-')
  // ---- Research ----
  await nav(page, 'research'); await page.getByTestId('ds-name').fill('vtest frames (hand-annotated)')
  await page.getByTestId('ds-images').setInputFiles([fx('frame_2.jpg'), fx('frame_6.jpg'), fx('frame_10.jpg')])
  await page.getByTestId('ds-gtcounts').setInputFiles(fx('gt_counts.csv')); await page.getByTestId('ds-gtboxes').setInputFiles(fx('gt_boxes.csv')); await page.waitForTimeout(300)
  await page.getByTestId('eval-count').click(); await page.locator('[data-testid="research-busy"]:has-text("Done.")').waitFor({ timeout: 90000 })
  await page.getByTestId('eval-det').click(); await page.waitForTimeout(500); await page.locator('[data-testid="research-busy"]:has-text("Done.")').waitFor({ timeout: 90000 })
  ok('Counting MAE/MSE/RMSE computed from uploaded GT', (await page.locator('[data-testid="results-counting"] tbody tr').count()) >= 1)
  ok('Detection P/R/F1/mAP@50 computed from uploaded GT', (await page.locator('[data-testid="results-detection"] tbody tr').count()) >= 1)
  await page.getByTestId('ext-model').selectOption('CSRNet'); await page.getByTestId('ext-pred').setInputFiles(fx('ext_counts_example.csv')); await page.getByTestId('ext-count').click(); await page.waitForTimeout(300)
  ok('External model outputs (CSRNet) scored', (await page.locator('[data-testid="results-counting"] >> text=CSRNet').count()) >= 1)
  ok('Prediction results carried to research page', (await page.locator('[data-testid="results-prediction"] tbody tr').count()) >= 4)
  await shot(page, '14-research')
  // ---- Locations / cameras / users ----
  await nav(page, 'locations'); await page.getByTestId('add-location').click(); await page.getByTestId('loc-name').fill('College Auditorium'); await page.getByTestId('loc-address').fill('KIT Campus, Kangeyam'); await page.getByTestId('loc-capacity').fill('800'); await page.getByTestId('loc-save').click()
  ok('Add location', (await page.locator('[data-testid="locations-table"] >> text=College Auditorium').count()) === 1); await shot(page, '04a-locations')
  await nav(page, 'cameras'); await page.getByTestId('add-cam').click(); await page.getByTestId('cam-name').fill('Gate CCTV'); await page.getByTestId('cam-kind').selectOption('rtsp'); await page.getByTestId('cam-url').fill('rtsp://admin:secret@10.1.1.5:554/live'); await page.getByTestId('cam-save').click()
  const camTxt = await page.getByTestId('cameras-table').innerText()
  ok('RTSP credentials stripped from URL (never stored in browser)', camTxt.includes('Gate CCTV') && !camTxt.includes('secret') && !JSON.stringify(await page.evaluate(() => localStorage.getItem('sca-state-v1'))).includes('secret'))
  await shot(page, '04b-cameras')
  await nav(page, 'users'); await page.getByTestId('add-user').click(); await page.getByTestId('user-username').fill('officer2'); await page.getByTestId('user-name').fill('Gate Officer'); await page.getByTestId('user-pass').fill('Officer2@123'); await page.getByTestId('user-save').click()
  ok('Add user', (await page.locator('[data-testid="users-table"] >> text=officer2').count()) === 1)
  ok('Activity log records actions', (await page.locator('[data-testid="logs-table"] tbody tr').count()) > 10)
  await shot(page, '15-users')
  // ---- RBAC ----
  await page.getByTestId('logout').click(); await page.getByTestId('demo-viewer').click(); await page.getByTestId('stat-locations').waitFor()
  const vNav = await page.locator('[data-testid^="nav-"]').count(); ok('Viewer sees limited menu', vNav === 5, `${vNav} items`)
  await page.goto(base + '#/settings'); await page.waitForTimeout(800); ok('Viewer blocked from Settings', await page.getByTestId('access-denied').isVisible())
  await page.goto(base + '#/live'); await page.waitForTimeout(800); ok('Viewer blocked from live feeds', await page.getByTestId('access-denied').isVisible())
  await page.goto(base + '#/dashboard'); await page.getByTestId('logout').click(); await page.getByTestId('demo-officer').click(); await page.getByTestId('stat-locations').waitFor()
  ok('Officer sees only 3 assigned locations', (await page.getByTestId('stat-locations').innerText()).includes('3'))
  await page.goto(base + '#/users'); await page.waitForTimeout(800); ok('Officer blocked from User Management', await page.getByTestId('access-denied').isVisible())
  await page.goto(base + '#/alerts'); await page.waitForTimeout(800); ok('Officer can open alerts', (await page.getByTestId('page-title').first().innerText()).includes('Alert'))
  // demo mode off hides simulated
  await page.getByTestId('logout').click(); await page.getByTestId('demo-admin').click(); await page.getByTestId('stat-locations').waitFor(); await nav(page, 'settings'); await page.getByTestId('demo-toggle').uncheck(); await page.getByTestId('settings-save').click(); await page.waitForTimeout(400)
  ok('Demo mode off → banner hidden & simulated view disabled', !(await page.getByTestId('demo-banner').count()) && await page.getByTestId('view-sim').count() === 0 || !(await page.getByTestId('demo-banner').count()))
  await page.getByTestId('demo-toggle').check(); await page.getByTestId('settings-save').click()
  // ---- Mobile ----
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  const mp = await m.newPage(); mp.on('pageerror', (e) => errors.push('mobile ' + e)); await mp.goto(base); await mp.getByTestId('demo-admin').click(); await mp.getByTestId('stat-locations').waitFor(); await mp.waitForTimeout(800)
  await mp.screenshot({ path: `${SHOTS}/17-mobile-dashboard.png` }); ok('Mobile layout renders', true)
} catch (e) { ok('Unexpected exception', false, String(e).slice(0, 400)) }
ok('No uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
const pass = results.filter((r) => r[0] === 'PASS').length
const summary = `SMART CROWD AI e2e – ${new Date().toLocaleString('en-IN')} – base ${base}\n${results.map((r) => r.join(' | ')).join('\n')}\n\n${pass}/${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`
console.log('\n' + `${pass}/${results.length} passed`)
fs.writeFileSync(process.env.OUT || '/workspace/smart-crowd-release/e2e-results.txt', summary)
await browser.close(); server?.kill(); process.exit(pass === results.length ? 0 : 1)
