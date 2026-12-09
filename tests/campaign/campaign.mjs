// Cross-browser, RBAC, accessibility (axe), negative/boundary, XSS, reliability (offline, relay failure → snapshot, recovery) and responsive checks.
import { chromium, firefox, webkit, devices } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import fs from 'node:fs'
const B = (process.argv[2] || 'https://smart-crowd-ai.vercel.app/').replace(/\/?$/, '/')
const SH = '/workspace/smart-crowd-release/screens-test'; fs.mkdirSync(SH, { recursive: true })
const only = (process.env.ONLY || 'cross,rbac,a11y,neg,rel,resp').split(',')
const res = []; const ok = (cat, name, pass, info = '') => { res.push({ cat, name, pass: !!pass, info: String(info).slice(0, 300) }); console.log(`${pass ? 'PASS' : 'FAIL'} [${cat}] ${name}${info !== '' ? ' – ' + String(info).slice(0, 180) : ''}`) }
const skip = (cat, name, why) => { res.push({ cat, name, pass: null, info: why }); console.log(`SKIP [${cat}] ${name} – ${why}`) }
const PAGES = ['dashboard', 'locations', 'cameras', 'live', 'upload', 'detection', 'heatmap', 'map', 'prediction', 'alerts', 'diversion', 'reports', 'research', 'users', 'settings']
const ACCESS = { dashboard: 'aov', locations: 'a', cameras: 'a', live: 'ao', upload: 'ao', detection: 'ao', heatmap: 'aov', map: 'aov', prediction: 'aov', alerts: 'ao', diversion: 'ao', reports: 'aov', research: 'ao', users: 'a', settings: 'a' }
const ACC = { admin: ['admin', 'Admin@123'], officer: ['officer', 'Officer@123'], viewer: ['viewer', 'Viewer@123'] }
const login = async (p, role = 'admin') => { await p.goto(B + '#/login'); await p.getByTestId('login-user').fill(ACC[role][0]); await p.getByTestId('login-pass').fill(ACC[role][1]); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor({ timeout: 30000 }) }
const go = async (p, page) => { await p.goto(B + '#/' + page); await p.waitForTimeout(900) }
const chromeOpts = { executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] }
const addLink = async (p, url) => { const n0 = await p.locator('[data-testid^="tile-T"]').count(); await p.getByTestId('add-link').click(); await p.waitForFunction((n) => document.querySelectorAll('[data-testid^="tile-T"]').length > n, n0); const tid = (await p.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', ''); if (url !== undefined) await p.getByTestId(`link-url-${tid}`).fill(url); return tid }
const state = (p, tid) => p.getByTestId(`link-${tid}-state`).getAttribute('data-state').catch(() => '')
const waitState = async (p, tid, re, ms = 60000) => { const t0 = Date.now(); let s = ''; while (Date.now() - t0 < ms) { s = await state(p, tid); if (re.test(s || '')) return s; await p.waitForTimeout(1500) } return s }

// ---------- Cross-browser smoke: every page + a live analysis, in Chromium, Firefox, WebKit (iPhone 13)
if (only.includes('cross')) for (const [name, L, ctxOpt, opt] of [['Chromium (desktop)', chromium, { viewport: { width: 1366, height: 850 } }, chromeOpts], ['Firefox (desktop)', firefox, { viewport: { width: 1366, height: 850 } }, {}], ['WebKit – iPhone 13 (Safari)', webkit, { ...devices['iPhone 13'] }, {}]]) {
  const b = await L.launch(opt); const ctx = await b.newContext(ctxOpt); const p = await ctx.newPage(); const errs = []
  p.on('pageerror', (e) => { const m = String(e); if (!/access control checks|Load failed|Failed to fetch|NetworkError/i.test(m)) errs.push(m) })
  try {
    const t0 = Date.now(); await login(p); ok('Cross-browser', `${name}: sign in`, true, `${Date.now() - t0} ms`)
    for (const pg of PAGES) { await go(p, pg); const txt = await p.locator('main').innerText().catch(() => ''); ok('Cross-browser', `${name}: page ${pg} renders`, txt.length > 40 && !/Something went wrong|Unexpected Application Error/i.test(txt), `${txt.length} chars`) }
    await go(p, 'live'); const tid = await addLink(p, B + 'samples/pedestrians-opencv-vtest.webm'); await p.getByTestId(`start-${tid}`).click()
    let c = null; const t1 = Date.now(); while (Date.now() - t1 < 90000 && c === null) { await p.waitForTimeout(2000); c = await p.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null) }
    ok('Cross-browser', `${name}: video link analysed by the AI (people counted)`, c !== null && +c > 0, `people=${c}, ${Math.round((Date.now() - t1) / 1000)} s`)
    await p.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SH}/cross-${name.split(' ')[0].toLowerCase()}.png` })
    const W = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); ok('Cross-browser', `${name}: no horizontal overflow on Live`, W[0] <= W[1] + 1, W.join(' vs '))
    ok('Cross-browser', `${name}: no uncaught script errors`, errs.length === 0, errs.slice(0, 2).join(' | '))
  } catch (e) { ok('Cross-browser', `${name}: run`, false, e.message) }
  await b.close()
}
// ---------- RBAC: every page for every role
if (only.includes('rbac')) { const b = await chromium.launch(chromeOpts)
  for (const role of ['admin', 'officer', 'viewer']) { const p = await (await b.newContext()).newPage(); await login(p, role)
    for (const pg of PAGES) { await go(p, pg); const denied = await p.getByTestId('access-denied').count() > 0; const allowed = ACCESS[pg].includes(role[0]); ok('Roles & access', `${role} → ${pg}: ${allowed ? 'allowed' : 'blocked'}`, allowed ? !denied : denied) }
    const navs = await p.locator('[data-testid^="nav-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(4)))
    ok('Roles & access', `${role}: menu shows only permitted pages`, navs.every((n) => !ACCESS[n] || ACCESS[n].includes(role[0])), navs.join(','))
    await p.close() }
  const p = await (await b.newContext()).newPage(); await p.goto(B + '#/settings'); await p.waitForTimeout(1500); ok('Roles & access', 'Signed-out user opening #/settings is sent to login', /login/.test(p.url()) || await p.getByTestId('login-user').count() > 0, p.url())
  await p.goto(B + '#/login'); await p.getByTestId('login-user').fill('admin'); await p.getByTestId('login-pass').fill('wrong'); await p.getByTestId('login-submit').click(); await p.waitForTimeout(1500)
  ok('Roles & access', 'Wrong password rejected with a message', await p.getByTestId('login-error').count() > 0, await p.getByTestId('login-error').innerText().catch(() => ''))
  await p.getByTestId('login-user').fill(''); await p.getByTestId('login-pass').fill(''); await p.getByTestId('login-submit').click(); await p.waitForTimeout(800); ok('Roles & access', 'Empty login rejected', await p.getByTestId('stat-locations').count() === 0)
  await p.getByTestId('login-user').fill("admin' OR '1'='1"); await p.getByTestId('login-pass').fill("' OR '1'='1"); await p.getByTestId('login-submit').click(); await p.waitForTimeout(1200); ok('Roles & access', 'Injection-style credentials rejected', await p.getByTestId('stat-locations').count() === 0)
  const stored = await p.evaluate(() => Object.keys(localStorage).map((k) => localStorage.getItem(k)).join(' ')); ok('Security (client)', 'No plain-text demo passwords stored in the browser', !/Admin@123|Officer@123|Viewer@123/.test(stored))
  await b.close() }
// ---------- Accessibility: axe-core on every page (WCAG 2.1 A/AA rules)
if (only.includes('a11y')) { const b = await chromium.launch(chromeOpts); const p = await (await b.newContext({ viewport: { width: 1366, height: 850 } })).newPage(); const summary = {}
  await p.goto(B + '#/login'); await p.waitForTimeout(1000)
  const run = async (name) => { const r = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze(); const serious = r.violations.filter((v) => ['serious', 'critical'].includes(v.impact)); summary[name] = r.violations.map((v) => `${v.id}(${v.impact}, ${v.nodes.length})`); ok('Accessibility', `${name}: no serious/critical WCAG violations`, serious.length === 0, r.violations.length ? r.violations.map((v) => `${v.id}:${v.impact}:${v.nodes.length}`).join(' ') : 'clean') }
  await run('login'); await login(p); for (const pg of PAGES) { await go(p, pg); await run(pg) }
  fs.writeFileSync('/workspace/sca-test/axe-summary.json', JSON.stringify(summary, null, 1))
  // keyboard: login form operable with keyboard only
  const k = await (await b.newContext()).newPage(); await k.goto(B + '#/login'); await k.getByTestId('login-user').focus(); await k.keyboard.type('admin'); await k.keyboard.press('Tab'); await k.keyboard.type('Admin@123'); await k.keyboard.press('Enter'); await k.getByTestId('stat-locations').waitFor({ timeout: 20000 }).catch(() => {})
  ok('Accessibility', 'Sign in works with the keyboard only (Tab / Enter)', await k.getByTestId('stat-locations').count() > 0)
  await b.close() }
// ---------- Negative, boundary and XSS on the Live link input
if (only.includes('neg')) { const b = await chromium.launch(chromeOpts); const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); const dialogs = []; p.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss() })
  await login(p); await go(p, 'live')
  let tid = await addLink(p, ''); ok('Negative & boundary', 'Empty link: Play button disabled', await p.getByTestId(`start-${tid}`).isDisabled())
  await p.getByTestId(`link-url-${tid}`).fill('    '); ok('Negative & boundary', 'Spaces-only link: Play button disabled', await p.getByTestId(`start-${tid}`).isDisabled()); await p.getByTestId(`remove-${tid}`).click()
  const cases = [['Not a URL', 'hello world'], ['Unreachable .m3u8', 'https://nonexistent-host-abc123xyz.invalid/live.m3u8'], ['Page with no video', 'https://example.com/'], ['Private address', 'http://127.0.0.1:8080/video.m3u8'], ['javascript: URL', 'javascript:alert(document.domain)'], ['Very long URL (5 000 chars)', 'https://example.com/' + 'x'.repeat(5000)], ['Non-existent YouTube video', 'https://www.youtube.com/watch?v=AAAAAAAAAAA'], ['XSS in link', 'https://example.com/"><img src=x onerror=alert(1)>']]
  for (const [label, url] of cases) { tid = await addLink(p, url); await p.getByTestId(`start-${tid}`).click(); const s = await waitState(p, tid, /error|view-only|analyzing|capture|embed|blocked|unavailable/, 45000); const status = await p.getByTestId(`link-${tid}-status`).innerText().catch(() => '')
    ok('Negative & boundary', `${label}: clear status, no silent black tile`, !!s && s !== 'loading' && s !== 'idle' && status.length > 10, `${s}: ${status.slice(0, 120)}`); await p.getByTestId(`tile-${tid}`).screenshot({ path: `${SH}/neg-${label.replace(/\W+/g, '-').toLowerCase()}.png` }).catch(() => {}); await p.getByTestId(`stop-${tid}`).click().catch(() => {}); await p.getByTestId(`remove-${tid}`).click().catch(() => {}) }
  ok('Security (XSS)', 'No script ran from injected link text (no alert dialogs)', dialogs.length === 0, dialogs.join('|'))
  // XSS through stored data: location name
  await go(p, 'locations'); const before = dialogs.length
  await p.getByTestId('add-location').click(); await p.waitForTimeout(500); await p.getByTestId('loc-name').fill('<img src=x onerror=alert("xss")>Test Gate'); await p.getByTestId('loc-save').click(); await p.waitForTimeout(1000); await go(p, 'dashboard'); await go(p, 'locations')
  const shown = await p.getByTestId('locations-table').innerText(); ok('Security (XSS)', 'Stored location name with HTML is shown as text, not executed', dialogs.length === before && shown.includes('<img src=x'), `dialogs=${dialogs.length - before}`)
  await b.close() }
// ---------- Reliability: offline, relay failure → snapshot, recovery
if (only.includes('rel')) { const b = await chromium.launch(chromeOpts)
  { const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage(); await login(p); await go(p, 'live')
    await ctx.route('https://yt.chocolatemoo53.com/**', (r) => r.abort()) // simulate relay outage
    const tid = await addLink(p, 'https://www.youtube.com/watch?v=xqdukYhcGEU'); await p.getByTestId(`start-${tid}`).click()
    let c = null; const t0 = Date.now(); while (Date.now() - t0 < 60000 && c === null) { await p.waitForTimeout(2000); c = await p.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null) }
    const via = await p.getByTestId(`link-${tid}-via`).innerText().catch(() => ''); ok('Reliability', 'Relay outage → automatic snapshot fallback still counts people', c !== null && /snapshot/i.test(via), `${via} people=${c}`)
    const badge = await p.locator(`[data-testid="tile-${tid}"]`).innerText(); ok('Reliability', 'Snapshot mode is clearly labelled on the tile', /snapshot/i.test(badge)); await p.getByTestId(`tile-${tid}`).screenshot({ path: `${SH}/reliability-relay-down-snapshot.png` })
    await ctx.unroute('https://yt.chocolatemoo53.com/**'); await p.getByTestId(`stop-${tid}`).click(); await p.getByTestId(`start-${tid}`).click(); const s2 = await waitState(p, tid, /analyzing/, 60000); ok('Reliability', 'Recovery: after the relay comes back, Stop → Play analyses again', s2 === 'analyzing', s2)
    // offline mid-stream
    const t2 = await addLink(p, B + 'samples/pedestrians-opencv-vtest.webm'); await p.getByTestId(`start-${t2}`).click(); await waitState(p, t2, /analyzing/, 60000)
    await ctx.setOffline(true); await p.waitForTimeout(6000); const sOff = await state(p, t2); const errs = []; p.on('pageerror', (e) => errs.push(String(e)))
    await go(p, 'dashboard'); const dashOff = (await p.locator('main').innerText()).length; ok('Reliability', 'Offline: app keeps working on cached data (dashboard renders)', dashOff > 100, `${dashOff} chars, tile state while offline=${sOff}`)
    await ctx.setOffline(false); await go(p, 'live'); await p.waitForTimeout(3000); ok('Reliability', 'Back online: Live page usable, no crash', (await p.getByTestId('add-link').count()) > 0 && errs.length === 0, errs.join('|'))
    await p.reload(); await p.waitForTimeout(3000); ok('Reliability', 'Session persists after page reload', await p.getByTestId('add-link').count() > 0)
    await ctx.close() }
  { const ctx = await b.newContext(); const p = await ctx.newPage(); await login(p); await go(p, 'live')
    await ctx.route('**/api/resolve**', (r) => r.fulfill({ status: 500, body: 'boom' })) // API failure
    const tid = await addLink(p, 'https://www.twitch.tv/somechannel'); await p.getByTestId(`start-${tid}`).click(); const s = await waitState(p, tid, /error|view-only|embed|capture/, 40000)
    ok('Reliability', 'Resolver API failure (HTTP 500) → clear message, embed/capture fallback offered', !!s && s !== 'loading', `${s}: ${(await p.getByTestId(`link-${tid}-status`).innerText().catch(() => '')).slice(0, 140)}`)
    await ctx.route('**/models/**', (r) => r.abort()); await ctx.route('https://cdn.jsdelivr.net/**', (r) => r.abort())
    const p2 = await ctx.newPage(); await p2.goto(B); await p2.waitForFunction(() => window.__scaDetector)
    const fb = await p2.evaluate(async () => { const D = window.__scaDetector; await D.loadDetector('yolo-960'); const im = new Image(); im.src = './samples/research/frame_2.jpg'; await im.decode(); return { name: D.modelInfo.name, n: (await D.detectPersons(im, 0.4)).length } })
    ok('Reliability', 'YOLO model download blocked → automatic COCO-SSD fallback still detects people', /COCO-SSD/.test(fb.name) && fb.n > 0, JSON.stringify(fb))
    await ctx.close() }
  await b.close() }
// ---------- Responsive layout: widths 320 → 1920 on key pages
if (only.includes('resp')) { const b = await chromium.launch(chromeOpts)
  for (const w of [320, 375, 414, 768, 1024, 1440, 1920]) { const p = await (await b.newContext({ viewport: { width: w, height: 900 } })).newPage(); await login(p); const bad = []
    for (const pg of ['dashboard', 'live', 'heatmap', 'reports', 'settings']) { await go(p, pg); const [sw, cw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); if (sw > cw + 1) bad.push(`${pg}:${sw}>${cw}`) }
    ok('Responsive', `Width ${w}px: no horizontal overflow on 5 key pages`, bad.length === 0, bad.join(' ')); if (w === 375) { await go(p, 'live'); await p.screenshot({ path: `${SH}/responsive-375-live.png` }) } await p.close() }
  await b.close() }
const sum = {}; for (const r of res) { const s = (sum[r.cat] ||= { run: 0, pass: 0, fail: 0, skip: 0 }); if (r.pass === null) s.skip++; else { s.run++; r.pass ? s.pass++ : s.fail++ } }
console.log('\nSUMMARY', JSON.stringify(sum)); fs.writeFileSync(process.env.OUT || '/workspace/sca-test/campaign-results.json', JSON.stringify({ when: new Date().toISOString(), base: B, results: res, summary: sum }, null, 1))
