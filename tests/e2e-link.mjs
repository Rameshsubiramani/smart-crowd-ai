// E2E for the "Video / Live link" camera source. Usage: node tests/e2e-link.mjs [baseUrl]
// Without baseUrl it starts tests/serve-with-api.mjs (dist + api functions) on :4321.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const SHOTS = process.env.SHOTS || '/workspace/smart-crowd-release/screens-link'
fs.mkdirSync(SHOTS, { recursive: true })
let base = process.argv[2]; let server
if (!base) { server = spawn(process.execPath, ['tests/serve-with-api.mjs', '4321'], { stdio: 'ignore' }); base = 'http://localhost:4321/'; await new Promise((r) => setTimeout(r, 1500)) }
if (!base.endsWith('/')) base += '/'
const YT = (process.env.YT_LINKS || 'https://www.youtube.com/watch?v=dfVK7ld38Ys,https://www.youtube.com/watch?v=1EiC9bvVGnk,https://www.youtube.com/watch?v=zMCea32gpmg').split(',')
let walledShot = false
async function liveTwitch() { if (process.env.TWITCH_LINK) return process.env.TWITCH_LINK; try { const r = await fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': 'kimne78kx3ncx6brgo4mv6wki5h1ko', 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query{game(name:"Travel & Outdoors"){streams(first:5){edges{node{broadcaster{login}}}}}}' }) }); const j = await r.json(); const l = j.data.game.streams.edges[0].node.broadcaster.login; return 'https://www.twitch.tv/' + l } catch { return '' } }
const TWITCH = await liveTwitch()
const HLS = process.env.HLS_LINK || 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--auto-accept-this-tab-capture'] })
const results = []; const errors = []; const consoleErrs = []; const thirdParty = []; const bad = []; const samples = []
const ok = (n, c, x = '') => { results.push([c ? 'PASS' : 'FAIL', n, String(x)]); console.log(c ? '✔' : '✘', n, x) }
const skip = (n, why) => { results.push(['SKIP', n, why]); console.log('–', n, 'SKIPPED:', why) }
const t0 = Date.now()
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['camera'] })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() !== 'error') return; const loc = m.location()?.url || ''; if (loc && !loc.startsWith(base) && !/^blob:|^$/.test(loc)) { thirdParty.push(m.text().slice(0, 120)); return } consoleErrs.push(m.text().slice(0, 200)) })
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base)) bad.push(`${r.status()} ${r.url().slice(0, 120)}`) })
  page.on('dialog', (d) => d.accept().catch(() => {}))
  await page.goto(base); await page.getByTestId('login-user').fill('admin'); await page.getByTestId('login-pass').fill('Admin@123'); await page.getByTestId('login-submit').click(); await page.getByTestId('stat-locations').waitFor()
  // Register a link camera under a location (multi-location assignment)
  await page.getByTestId('nav-cameras').click(); await page.getByTestId('add-cam').click(); await page.getByTestId('cam-name').fill('Shibuya live link'); await page.getByTestId('cam-kind').selectOption('link')
  await page.getByTestId('cam-link').fill(YT[0]); await page.locator('[role=dialog] select').first().selectOption('LOC-010'); await page.getByTestId('cam-save').click()
  const linkCam = await page.locator('[data-testid="cameras-table"] tbody tr', { hasText: 'Shibuya live link' }).locator('td').first().innerText()
  ok('Link camera registered under a location', /^CAM-\d+$/.test(linkCam) && (await page.locator('[data-testid="cameras-table"]').innerText()).includes('Video / Live link'), linkCam)
  await page.getByTestId('nav-live').click(); await page.waitForTimeout(600)
  ok('Existing camera buttons unchanged', await page.getByTestId('add-camera').isVisible() && await page.getByTestId('add-phone').isVisible() && await page.getByTestId('add-sample').isVisible() && await page.getByTestId('add-cctv').isVisible())
  const addLink = async () => { const n0 = await page.locator('[data-testid^="tile-T"]').count(); await page.getByTestId('add-link').click(); await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="tile-T"]').length > n, n0); const tid = (await page.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', ''); return tid }
  const waitCount = async (tid, ms) => {
    const deadline = Date.now() + ms; let best = -1, state = '', status = ''
    while (Date.now() < deadline) {
      state = await page.getByTestId(`link-${tid}-state`).getAttribute('data-state').catch(() => '')
      status = await page.getByTestId(`link-${tid}-status`).innerText().catch(() => '')
      const c = await page.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null)
      if (c !== null) best = Math.max(best, +c)
      if (state === 'analyzing' && best > 0) break
      if (state === 'error') break
      await page.waitForTimeout(1500)
    }
    return { best, state, status }
  }
  // 1) MP4/WebM direct link (same-origin sample) – always available
  let tid = await addLink()
  await page.getByTestId(`link-url-${tid}`).fill(base + 'samples/pedestrians-opencv-vtest.webm'); await page.getByTestId(`start-${tid}`).click()
  let r = await waitCount(tid, 90000)
  ok('MP4/WebM link plays and is analyzed (people counted)', r.state === 'analyzing' && r.best > 0, JSON.stringify(r))
  await page.getByTestId(`stop-${tid}`).click(); await page.getByTestId(`remove-${tid}`).click()
  // 2) Public HLS test stream
  tid = await addLink(); await page.getByTestId(`link-url-${tid}`).fill(HLS); await page.getByTestId(`start-${tid}`).click()
  r = await waitCount(tid, 60000)
  ok('Public HLS (.m3u8) stream plays via hls.js and frames are analyzed', r.state === 'analyzing', JSON.stringify(r))
  await page.getByTestId(`stop-${tid}`).click(); await page.getByTestId(`remove-${tid}`).click()
  // 3) Real public links from different platforms (network dependent). Each must end either "analyzing" (resolved directly
  //    or via the tab-capture fallback) or show an explicit View-only fallback – never a silent black tile.
  let ytOk = 0, capOk = 0, ytBlocked = '', shot = 0
  const matrix = []
  for (const [i, url] of YT.entries()) matrix.push({ name: `YouTube live #${i + 1}`, url })
  if (TWITCH) matrix.push({ name: 'Twitch live (IRL/Travel)', url: TWITCH })
  matrix.push({ name: 'EarthCam Times Square page (generic page with embedded HLS)', url: 'https://www.earthcam.com/usa/newyork/timessquare/' })
  matrix.push({ name: 'SkylineWebcams Piazza San Marco page', url: 'https://www.skylinewebcams.com/en/webcam/italia/veneto/venezia/piazza-san-marco.html' })
  matrix.push({ name: 'Vimeo video', url: 'https://vimeo.com/76979871' })
  matrix.push({ name: 'Dailymotion video (Oxford Street crowd)', url: 'https://www.dailymotion.com/video/x2hfcq' })
  matrix.push({ name: 'Facebook video (login-walled)', url: 'https://www.facebook.com/watch/?v=10153231379946729', walled: true })
  matrix.push({ name: 'Instagram reel (login-walled)', url: 'https://www.instagram.com/reel/C8x0Kp6vYQ2/', walled: true })
  for (const [i, m] of matrix.entries()) {
    tid = await addLink()
    if (i === 0) await page.getByTestId(`tile-cam-${tid}`).selectOption(linkCam)
    await page.getByTestId(`link-url-${tid}`).fill(m.url); await page.getByTestId(`start-${tid}`).click()
    await page.waitForTimeout(3000); if ((await page.getByTestId(`link-${tid}-state`).getAttribute('data-state')) === 'idle') await page.getByTestId(`start-${tid}`).click().catch(() => {})
    r = await waitCount(tid, m.walled ? 30000 : 75000)
    const via = await page.getByTestId(`link-${tid}-via`).innerText().catch(() => '')
    const isYT = /youtube/.test(m.url)
    if (r.state === 'analyzing') {
      samples.push(`${m.name} | ${m.url} | RESOLVED DIRECTLY (${via.replace('Source: ', '')}) | max people seen = ${r.best}`)
      ok(`${m.name}: resolved & analyzed`, true, `${via} · max people = ${r.best}`); if (isYT) ytOk++
      if (shot < 2 && isYT && r.best > 0) { shot++; await page.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/0${shot}-youtube-live-analyzing.png` }) }
    } else if (r.state === 'view-only') {
      if (isYT) ytBlocked = r.status
      const hasEmbed = await page.getByTestId(`link-${tid}-embed`).count() > 0
      ok(`${m.name}: explicit fallback (${hasEmbed ? 'embed + Analyze this tab' : 'open window + Analyze that window'})`, hasEmbed ? await page.getByTestId(`link-${tid}-capture`).isVisible() : await page.getByTestId(`link-${tid}-capture-window`).isVisible() && await page.getByTestId(`link-${tid}-open`).isVisible(), r.status.slice(0, 160))
      let line = `${m.name} | ${m.url} | NEEDS SCREEN CAPTURE – ${r.status.replace(/^View only – /, '').slice(0, 140)}`
      if (hasEmbed) {
        await page.getByTestId(`link-${tid}-capture`).click()
        const r2 = await waitCount(tid, 60000)
        if (await page.locator(`[data-testid="link-${tid}-cap"]`).count()) {
          ok(`${m.name}: analyzed via “Analyze this tab”`, r2.state === 'analyzing', `max people = ${r2.best}`); line += ` | tab capture → ${r2.state}, max people = ${r2.best}`
          if (r2.state === 'analyzing') { capOk++; if (isYT && shot < 2) { await page.waitForFunction((id) => +(document.querySelector(`[data-testid="tile-${id}"] [data-count]`)?.getAttribute('data-count') || 0) > 0, tid, { timeout: 30000 }).catch(() => {}); shot++; await page.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/0${shot}-youtube-live-tab-capture.png` }) }
            if (m.walled && !walledShot) { walledShot = true; await page.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/03-login-walled-fallback.png` }) } }
        } else skip(`${m.name}: tab capture`, 'getDisplayMedia unavailable in this browser')
      } else if (!walledShot) { walledShot = true; await page.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/03-login-walled-fallback.png` }) }
      samples.push(line)
    } else { ok(`${m.name}: handled with a clear status`, r.state === 'error' && r.status.length > 10, JSON.stringify(r)); samples.push(`${m.name} | ${m.url} | ERROR – ${r.status}`) }
    await page.getByTestId(`stop-${tid}`).click(); if (i) await page.getByTestId(`remove-${tid}`).click()
  }
  if (!ytOk) skip('YouTube server-side resolution', 'blocked/unavailable from this deployment: ' + ytBlocked)
  ok('At least one live YouTube stream produced a non-zero person count (direct or via tab capture)', samples.some((x) => /YouTube/.test(x) && /max people(?: seen)? = [1-9]/.test(x)), '')
  // 4) Unplayable YouTube id → explicit fallback, never a silent black tile
  tid = await addLink(); await page.getByTestId(`link-url-${tid}`).fill('https://www.youtube.com/watch?v=aaaaaaaaaaa'); await page.getByTestId(`start-${tid}`).click()
  await page.waitForFunction((id) => ['view-only', 'error'].includes(document.querySelector(`[data-testid="link-${id}-state"]`)?.getAttribute('data-state')), tid, { timeout: 30000 }).catch(() => {})
  const st = await page.getByTestId(`link-${tid}-state`).getAttribute('data-state')
  ok('Unplayable YouTube link shows View-only + reason + Analyze-this-tab', st === 'view-only' && await page.getByTestId(`link-${tid}-capture`).isVisible(), await page.getByTestId(`link-${tid}-status`).innerText())
  await page.getByTestId(`link-${tid}-capture`).click(); await page.waitForTimeout(4000)
  const cst = await page.getByTestId(`link-${tid}-state`).getAttribute('data-state')
  if (await page.locator(`[data-testid="link-${tid}-cap"]`).count()) ok('Analyze-this-tab: screen capture feeds the detector', ['loading', 'analyzing'].includes(cst), cst)
  else skip('Analyze-this-tab screen capture', 'headless Chrome refused getDisplayMedia: ' + await page.getByTestId(`link-${tid}-status`).innerText())
  await page.getByTestId(`stop-${tid}`).click(); await page.getByTestId(`remove-${tid}`).click()
  // 5) Downstream: measurements reach dashboard / prediction / alerts / reports as real STREAM AI data
  await page.getByTestId('nav-dashboard').click(); await page.getByTestId('view-real').click(); await page.waitForTimeout(800)
  const dash = await page.getByTestId('area-table').innerText()
  ok('Dashboard shows STREAM AI / VIDEO measurements in the real view', /STREAM AI/.test(dash), dash.match(/STREAM AI/g)?.length)
  await page.getByTestId('nav-heatmap').click(); await page.getByTestId('view-real').click(); await page.waitForTimeout(600)
  ok('Heatmap has region data from link streams', (await page.locator('[data-testid^="heat-CAM"] .grid').count()) > 0)
  await page.getByTestId('nav-reports').click(); await page.getByTestId('view-real').click(); await page.waitForTimeout(600)
  ok('Reports include link-camera measurements', (await page.locator('main').innerText()).includes(linkCam) || !(ytOk || capOk), linkCam)
  await page.getByTestId('nav-prediction').click(); await page.getByTestId('view-real').click(); await page.getByTestId('pred-loc').selectOption('LOC-010'); await page.waitForTimeout(500)
  ok('Prediction page sees real per-minute history from the link camera', +(await page.getByTestId('pred-n').innerText()) >= 1 || !(ytOk || capOk), await page.getByTestId('pred-n').innerText())
  await ctx.close()
} catch (e) { ok('Run completed without exceptions', false, String(e).slice(0, 400)) }
ok('No uncaught page errors', !errors.length, errors.slice(0, 3).join(' | '))
ok('No console errors from the app (third-party embed iframes excluded)', !consoleErrs.length, consoleErrs.slice(0, 4).join(' | '))
if (thirdParty.length) console.log('note: ' + thirdParty.length + ' console errors came from third-party embedded players (Instagram/Facebook/Vimeo iframes), not from the app')
ok('No failed same-origin requests', !bad.length, bad.slice(0, 3).join(' | '))
await browser.close(); server?.kill()
const pass = results.filter((r) => r[0] === 'PASS').length, sk = results.filter((r) => r[0] === 'SKIP').length
const out = results.map((r) => r.join(' | ')).join('\n') + `\n\nSamples:\n${samples.join('\n')}\n\n${pass}/${results.length - sk} passed (${sk} skipped) in ${Math.round((Date.now() - t0) / 1000)} s`
fs.writeFileSync(process.env.OUT || '/workspace/smart-crowd-release/e2e-link-results.txt', out); console.log(out.split('\n').slice(-6).join('\n'))
process.exit(pass === results.length - sk ? 0 : 1)
