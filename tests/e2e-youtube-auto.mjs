// YouTube links must be analyzed automatically (no extra click) on desktop Chrome and iPhone Safari (WebKit emulation).
// Usage: node tests/e2e-youtube-auto.mjs <baseUrl> [ids comma-separated]
import { chromium, webkit, devices } from 'playwright'
import fs from 'node:fs'
const base = (process.argv[2] || 'https://smart-crowd-ai.vercel.app/').replace(/\/?$/, '/')
const ids = (process.argv[3] || 'ZxCeWQ3Lcig,KHy_n-EMWY8,xqdukYhcGEU,zMCea32gpmg').split(',')
const SHOTS = process.env.SHOTS || '/workspace/smart-crowd-release/screens-link'
const rows = []; let fails = 0
for (const [name, launcher, ctxOpts, args] of [
  ['desktop-chrome', chromium, { viewport: { width: 1440, height: 1000 } }, { executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] }],
  ['iphone-webkit', webkit, { ...devices['iPhone 13'] }, {}],
]) {
  const b = await launcher.launch(args); const ctx = await b.newContext(ctxOpts); const p = await ctx.newPage(); const errs = []
  p.on('pageerror', (e) => { const m = String(e); if (!/access control checks|Failed to fetch|Load failed/i.test(m)) errs.push(m) }) // relay CORS/network refusals are expected and handled
  await p.goto(base); await p.getByTestId('login-user').fill('admin'); await p.getByTestId('login-pass').fill('Admin@123'); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor()
  await p.goto(base + '#/live'); await p.getByTestId('add-link').waitFor()
  for (const [i, id] of ids.entries()) {
    const n0 = await p.locator('[data-testid^="tile-T"]').count(); await p.getByTestId('add-link').click()
    await p.waitForFunction((n) => document.querySelectorAll('[data-testid^="tile-T"]').length > n, n0)
    const tid = (await p.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', '')
    const url = `https://www.youtube.com/watch?v=${id}`; await p.getByTestId(`link-url-${tid}`).fill(url); await p.getByTestId(`start-${tid}`).click()
    let state = '', best = -1, frames = 0; const t0 = Date.now()
    while (Date.now() - t0 < 90000) {
      await p.waitForTimeout(2000)
      state = await p.getByTestId(`link-${tid}-state`).getAttribute('data-state').catch(() => '')
      const c = await p.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null)
      if (state === 'analyzing' && c !== null) { frames++; best = Math.max(best, +c) }
      if (frames >= 6 && best > 0) break
      if (frames >= 15) break
    }
    const via = (await p.getByTestId(`link-${tid}-via`).innerText().catch(() => '')).replace('Source: ', '')
    const ok = state === 'analyzing' && frames > 0
    if (!ok) fails++
    rows.push(`${name} | ${url} | ${ok ? 'AUTO-ANALYZED' : 'FAILED (' + state + ')'} | path: ${via} | max people = ${best} | ${Math.round((Date.now() - t0) / 1000)} s`)
    console.log(rows[rows.length - 1])
    if (i < 2) { await p.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SHOTS}/yt-auto-${name}-${i + 1}.png` }) }
    await p.getByTestId(`stop-${tid}`).click(); await p.getByTestId(`remove-${tid}`).click()
  }
  if (errs.length) { fails++; rows.push(`${name} page errors: ${errs.slice(0, 3).join(' | ')}`) }
  await b.close()
}
const out = rows.join('\n') + `\n\n${fails ? 'FAIL' : 'PASS'} (${rows.length} checks, ${fails} failures)`
fs.writeFileSync(process.env.OUT || '/workspace/smart-crowd-release/e2e-youtube-auto-live.txt', out); console.log(out.split('\n').pop()); process.exit(fails ? 1 : 0)
