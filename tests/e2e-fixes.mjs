// Regression tests for the Dec 2026 fixes. Usage: npm run build && node tests/e2e-fixes.mjs [baseUrl]
import { chromium, devices } from 'playwright'
import { spawn } from 'node:child_process'
import fs from 'node:fs'

const SHOTS = process.env.SHOTS || '/workspace/smart-crowd-release/screens-fix'
fs.mkdirSync(SHOTS, { recursive: true })
let base = process.argv[2]; let server
if (!base) { server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', '4311', '--strictPort'], { stdio: 'ignore' }); base = 'http://localhost:4311/'; await new Promise((r) => setTimeout(r, 4000)) }
if (!base.endsWith('/')) base += '/'
const fx = (f) => new URL('./fixtures/' + f, import.meta.url).pathname
const hasCam = fs.existsSync(fx('fake-cam.y4m'))
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(hasCam ? [`--use-file-for-fake-video-capture=${fx('fake-cam.y4m')}`] : []), '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] })
const results = []; const errors = []; const consoleErrs = []; const badResponses = []
const ok = (name, cond, extra = '') => { results.push([cond ? 'PASS' : 'FAIL', name, String(extra)]); console.log(cond ? '✔' : '✘', name, extra) }
const shot = async (p, n) => { await p.waitForTimeout(400); await p.screenshot({ path: `${SHOTS}/${n}.png` }) }
const watch = (p, tag) => {
  p.on('pageerror', (e) => errors.push(`[${tag}] ${e}`))
  p.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(`[${tag}] ${m.text().slice(0, 200)}`) })
  p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base)) badResponses.push(`[${tag}] ${r.status()} ${r.url()}`) })
  p.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'e2e' : undefined).catch(() => {}))
}
const login = async (p, u, pw) => { await p.goto(base); await p.getByTestId('login-user').fill(u); await p.getByTestId('login-pass').fill(pw); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor() }
const nav = async (p, key) => { await p.getByTestId('nav-' + key).click(); await p.waitForTimeout(700) }
const t0 = Date.now()
try {
  // ---------- Admin: dashboard, live, phone pairing ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'geolocation', 'clipboard-read', 'clipboard-write'], acceptDownloads: true })
  await ctx.addInitScript(() => { const g = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices); if (g) navigator.mediaDevices.getUserMedia = (c) => { (window.__gum ||= []).push(JSON.stringify(c)); return g(c) } })
  const page = await ctx.newPage(); watch(page, 'admin')
  await login(page, 'admin', 'Admin@123')
  ok('Demo mode opens on labelled simulated view', await page.getByTestId('sim-note').isVisible())
  await page.waitForTimeout(1200)
  ok('Simulated history auto-generated (trend chart has data)', !(await page.locator('text=No simulated measurements yet').count()))
  await shot(page, '01-dashboard-simulated-history')
  await page.getByTestId('row-LOC-001').click(); await page.getByTestId('show-on-map').click(); await page.getByTestId('map-detail').waitFor({ timeout: 10000 })
  ok('Dashboard "Show on map" focuses the location', (await page.getByTestId('map-detail').innerText()).includes('Temple Entrance'))
  await page.waitForTimeout(1500); await shot(page, '02-map-focus')

  await nav(page, 'live')
  ok('Start Camera enabled without separate consent click', await page.getByTestId('start-T1').isEnabled())
  await page.getByTestId('tile-device-T1').selectOption('facing:environment')
  await page.getByTestId('start-T1').click(); await page.waitForTimeout(1500)
  const gum = await page.evaluate(() => window.__gum || [])
  ok('Mobile rear camera requests facingMode "environment"', gum.some((c) => c.includes('"facingMode":"environment"')), gum.at(-1))
  ok('Webcam tile CONNECTED', (await page.getByTestId('tile-status-T1').innerText()) === 'CONNECTED')
  ok('Starting a camera switches to the real view', await page.evaluate(() => sessionStorage.getItem('sca-view')) === 'real')
  const vattr = await page.locator('[data-testid="det-T1-video"]').evaluate((v) => ({ pi: v.playsInline, m: v.muted }))
  ok('Live video is playsinline + muted (iPhone Safari autoplay-safe)', vattr.pi && vattr.m)
  await page.getByTestId('stop-T1').click()

  // Phone pairing
  await page.getByTestId('add-phone').click()
  const ptile = page.locator('[data-testid^="phone-pair-"]').last(); await ptile.waitFor()
  const tid = (await ptile.getAttribute('data-testid')).replace('phone-pair-', '')
  await page.getByTestId(`phone-qr-${tid}`).waitFor({ timeout: 15000 })
  await page.waitForFunction((id) => /Waiting for phone/.test(document.querySelector(`[data-testid="phone-status-${id}"]`)?.textContent || ''), tid, { timeout: 30000 })
  const link = await page.getByTestId(`phone-link-${tid}`).inputValue()
  ok('Phone tile shows QR code + pairing link', /#\/phone\/sca-[a-z0-9]{6}$/.test(link), link)
  await page.getByTestId(`phone-pair-${tid}`).scrollIntoViewIfNeeded(); await shot(page, '03-phone-pairing-qr')

  const iceOk = await page.evaluate(async () => { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }); pc.createDataChannel('x'); let n = 0
    pc.onicecandidate = (e) => { if (e.candidate) n++ }; await pc.setLocalDescription(await pc.createOffer()); await new Promise((r) => setTimeout(r, 3000)); pc.close(); return n > 0 })
  const skip = (name, why) => { results.push(['SKIP', name, why]); console.log('–', name, 'SKIPPED:', why) }
  const iphone = devices['iPhone 13']
  const pctx = await browser.newContext({ viewport: iphone.viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: iphone.userAgent, permissions: ['camera'] })
  await pctx.addInitScript(() => { const g = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices); if (g) navigator.mediaDevices.getUserMedia = (c) => { (window.__gum ||= []).push(JSON.stringify(c)); return g(c) } })
  const phone = await pctx.newPage(); watch(phone, 'phone')
  await phone.goto(link.replace(/^https?:\/\/[^/]+\//, base)); await phone.getByTestId('phone-start').click()
  await page.waitForFunction((id) => document.querySelector(`[data-testid="tile-status-${id}"]`)?.textContent === 'CONNECTED', tid, { timeout: 30000 }).catch(() => {})
  ok('Phone reaches dashboard via signalling (call + stream received)', (await page.getByTestId(`tile-status-${tid}`).innerText()) === 'CONNECTED')
  await phone.waitForFunction(() => /LIVE/.test(document.querySelector('[data-testid="phone-status"]')?.textContent || ''), null, { timeout: 45000 }).catch(() => {})
  if (!iceOk) { skip('Phone page streams (status LIVE)', 'this test machine cannot open WebRTC network sockets (0 ICE candidates) – the phone→dashboard video path cannot be exercised here') } else ok('Phone page streams (status LIVE)', (await phone.getByTestId('phone-status').innerText()).includes('LIVE'), await phone.getByTestId('phone-status').innerText())
  const pg = await phone.evaluate(() => window.__gum || [])
  ok('Phone page uses rear camera (facingMode environment)', pg.some((c) => c.includes('environment')))
  const pv = await phone.getByTestId('phone-video').evaluate((v) => ({ pi: v.playsInline, m: v.muted, w: v.videoWidth }))
  ok('Phone preview is playsinline, muted and playing', pv.pi && pv.m && pv.w > 0, JSON.stringify(pv))
  if (iceOk) { await page.waitForFunction((id) => +(document.querySelector(`[data-testid="det-${id}-count"]`)?.getAttribute('data-count') ?? -1) >= 0, tid, { timeout: 60000 }).catch(() => {})
    const pc = await page.getByTestId(`det-${tid}-count`).getAttribute('data-count').catch(() => null)
    ok('AI detection runs on the phone stream', pc !== null, `people=${pc}`) } else skip('AI detection runs on the phone stream', 'no WebRTC media path on this machine')
  await page.waitForTimeout(2500); await page.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await shot(page, '04-phone-stream-detection')
  await shot(phone, '05-iphone-phone-page')
  if (iceOk) { await phone.getByTestId('phone-flip').click(); await phone.waitForTimeout(1500)
    ok('Phone switch camera keeps the stream live', (await phone.getByTestId('phone-status').innerText()).includes('LIVE'))
    await phone.getByTestId('phone-stop').click()
    await page.waitForFunction((id) => document.querySelector(`[data-testid="tile-status-${id}"]`)?.textContent !== 'CONNECTED', tid, { timeout: 20000 }).catch(() => {})
    ok('Phone stop → dashboard tile disconnects', (await page.getByTestId(`tile-status-${tid}`).innerText()) !== 'CONNECTED')
  } else {
    await page.waitForFunction((id) => document.querySelector(`[data-testid="tile-status-${id}"]`)?.textContent !== 'CONNECTED', tid, { timeout: 45000 }).catch(() => {})
    ok('Failed phone connection is reported (no silent black tile)', (await page.getByTestId(`tile-status-${tid}`).innerText()) !== 'CONNECTED' && /same Wi-Fi/.test(await page.getByTestId(`tile-${tid}`).innerText()))
    ok('Phone page reports failed connection clearly', /same Wi-Fi|Dashboard not found/.test(await phone.getByTestId('phone-msg').innerText().catch(() => '')))
    await shot(phone, '05b-iphone-phone-page-error')
    await page.getByTestId(`newcode-${tid}`).click(); await page.waitForTimeout(3000)
    ok('New pairing code issued', (await page.getByTestId(`phone-link-${tid}`).inputValue()) !== link)
  }
  await pctx.close()

  // Direct IP camera (HTTPS / same-origin) in browser-only mode
  await nav(page, 'cameras')
  for (const [name, url] of [['Direct JPEG cam', base + 'samples/research/frame_6.jpg'], ['Direct video cam', base + 'samples/pedestrians-opencv-vtest.webm']]) {
    await page.getByTestId('add-cam').click(); await page.getByTestId('cam-name').fill(name); await page.getByTestId('cam-kind').selectOption('ip'); await page.getByTestId('cam-url').fill(url); await page.getByTestId('cam-save').click()
  }
  const camIds = await page.locator('[data-testid="cameras-table"] tbody tr').evaluateAll((rows) => rows.filter((r) => /Direct (JPEG|video) cam/.test(r.textContent)).map((r) => r.querySelector('td').textContent))
  await page.getByTestId(`reg-${camIds[0]}`).click()
  ok('Register-on-backend explains browser-only mode (no credentials stored)', await page.getByTestId('reg-no-backend').isVisible() && await page.getByTestId('reg-submit').isDisabled())
  await page.locator('[role=dialog] button:has-text("Close")').click()
  await nav(page, 'live')
  for (const [i, cid] of camIds.entries()) {
    await page.getByTestId('add-cctv').click(); const t = await page.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid'); const id = t.replace('tile-', '')
    await page.getByTestId(`tile-cam-${id}`).selectOption(cid)
    await page.getByTestId(`direct-${id}-start`).click()
    const sel = `[data-testid="direct-${id}-count"], [data-testid="det-undefined-count"], [data-testid="direct-${id}"] [data-count]`
    await page.waitForFunction((id) => !!document.querySelector(`[data-testid="direct-${id}-count"]`) || !!document.querySelector(`[data-testid="direct-${id}"] [data-count]`), id, { timeout: 60000 }).catch(() => {})
    const txt = await page.locator(`[data-testid="direct-${id}-count"]`).innerText().catch(() => '') || await page.locator(`[data-testid="direct-${id}"] [data-count]`).innerText().catch(() => '')
    ok(`IP camera opened directly in browser with AI count (${i ? 'MP4/WebM' : 'JPEG snapshot'})`, /PEOPLE( NOW)? \d+/.test(txt), txt)
    if (!i) { await page.getByTestId(`tile-${id}`).scrollIntoViewIfNeeded(); await shot(page, '06-ip-camera-direct-browser') }
  }
  await page.getByTestId('add-cctv').click(); const rt = (await page.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', '')
  await page.getByTestId(`tile-cam-${rt}`).selectOption('CAM-002')
  ok('RTSP camera explains it needs the backend (button disabled, no silent failure)', (await page.getByTestId(`direct-blocked-${rt}`).innerText()).includes('RTSP') && await page.getByTestId(`direct-${rt}-start`).isDisabled())
  await page.getByTestId('stop-all').click().catch(() => {})

  // Settings / Detection / Research without backend
  await nav(page, 'settings'); let healthReq = false; page.on('request', (r) => { if (r.url().includes('/api/health')) healthReq = true })
  await page.getByTestId('backend-url').fill(''); await page.getByTestId('backend-test').click(); await page.waitForTimeout(500)
  ok('Backend test without URL: clear message, no failing request', !healthReq && (await page.locator('text=Enter the backend URL first').count()) > 0)
  await page.getByTestId('backend-connect').click(); ok('Connect without URL explains instead of doing nothing', (await page.locator('text=Enter a backend URL').count()) > 0)
  await nav(page, 'detection'); await page.getByTestId('det-model-info').click(); await page.locator('pre').waitFor({ timeout: 60000 })
  ok('Detection model info works in browser-only mode', (await page.locator('pre').innerText()).includes('in-browser'))
  await page.getByTestId('det-sample').click(); await page.waitForTimeout(1500); await page.getByTestId('det-run').click(); await page.getByTestId('det-table').waitFor({ timeout: 60000 })
  ok('Sample-frame detection', +(await page.getByTestId('det-count').innerText()).replace(/\D/g, '') > 0)
  await nav(page, 'research'); await page.getByTestId('ds-sample').click(); await page.waitForFunction(() => /Sample dataset loaded/.test(document.querySelector('[data-testid="research-busy"]')?.textContent || ''), null, { timeout: 20000 })
  await page.getByTestId('eval-count').click(); await page.waitForFunction(() => /Done/.test(document.querySelector('[data-testid="research-busy"]')?.textContent || ''), null, { timeout: 90000 })
  ok('Research: sample dataset → counting metrics computed', (await page.getByTestId('results-counting').innerText()).includes('Sample: OpenCV'))
  // the busy line still says "Done." from the counting run, so wait for the detection result row itself
  await page.getByTestId('eval-det').click(); await page.waitForFunction(() => /Sample: OpenCV/.test(document.querySelector('[data-testid="results-detection"]')?.textContent || '') || /failed/.test(document.querySelector('[data-testid="research-busy"]')?.textContent || ''), null, { timeout: 90000 }).catch(() => {})
  ok('Research: sample dataset → detection metrics computed', (await page.getByTestId('results-detection').innerText()).includes('Sample: OpenCV'))
  await shot(page, '07-research-sample-dataset')
  await nav(page, 'diversion'); await page.getByTestId('div-loc-LOC-004').click(); await page.getByTestId('highlight-map').click(); await page.getByTestId('map-detail').waitFor({ timeout: 10000 })
  ok('Diversion "Highlight on map" focuses the location', (await page.getByTestId('map-detail').innerText()).includes('Railway Station'))
  await ctx.close()

  // ---------- Officer: prediction works without admin seeding ----------
  const octx = await browser.newContext({ viewport: { width: 1440, height: 900 } }); const op = await octx.newPage(); watch(op, 'officer')
  await login(op, 'officer', 'Officer@123'); await op.waitForTimeout(1500); await nav(op, 'prediction')
  const n = +(await op.getByTestId('pred-n').innerText())
  ok('Officer has simulated history for prediction', n >= 100, `${n} points`)
  await op.locator('input[type=range]').fill('10'); await op.getByTestId('pred-train').click(); await op.getByTestId('pred-metrics').waitFor({ timeout: 300000 })
  ok('Officer can train LSTM/GRU (simulated, labelled)', (await op.getByTestId('pred-metrics').innerText()).includes('LSTM') && await op.getByTestId('forecast-15').isVisible())
  await shot(op, '08-officer-prediction-trained')
  await op.getByTestId('view-real').click(); await op.waitForTimeout(400); await op.getByTestId('pred-train').click(); await op.getByTestId('pred-err').waitFor({ timeout: 20000 })
  ok('Real view with no history explains how to get data', (await op.getByTestId('pred-err').innerText()).includes('Simulated'))
  await octx.close()
  // ---------- Viewer: dashboard populated ----------
  const vctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); const vp = await vctx.newPage(); watch(vp, 'viewer')
  await login(vp, 'viewer', 'Viewer@123'); await vp.waitForTimeout(1500)
  ok('Viewer dashboard shows labelled data on first visit', +(await vp.getByTestId('stat-people').innerText()).replace(/\D/g, '') > 0)
  await vctx.close()
} catch (e) { ok('Test run completed without exceptions', false, String(e).slice(0, 400)) }
ok('No uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '))
ok('No console errors', consoleErrs.length === 0, consoleErrs.slice(0, 5).join(' | '))
ok('No failed (4xx/5xx) same-origin requests', badResponses.length === 0, badResponses.slice(0, 3).join(' | '))
await browser.close(); server?.kill()
const pass = results.filter((r) => r[0] === 'PASS').length; const skipped = results.filter((r) => r[0] === 'SKIP').length
const out = results.map((r) => r.join(' | ')).join('\n') + `\n\n${pass}/${results.length - skipped} passed (${skipped} skipped) in ${Math.round((Date.now() - t0) / 1000)} s`
fs.writeFileSync(process.env.OUT || '/workspace/smart-crowd-release/e2e-fixes-results.txt', out); console.log(`\n${pass}/${results.length - skipped} passed, ${skipped} skipped`)
process.exit(pass === results.length - skipped ? 0 : 1)
