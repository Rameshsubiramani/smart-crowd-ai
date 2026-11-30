import { chromium } from 'playwright'
const base = process.argv[2] || 'http://localhost:4300/'
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=tests/fixtures/fake-cam.y4m', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera'] })
const page = await ctx.newPage(); const errs = []
page.on('pageerror', (e) => errs.push('pageerror ' + e)); page.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()) })
await page.goto(base); await page.getByTestId('demo-admin').click(); await page.waitForTimeout(1500)
for (const p of ['dashboard', 'locations', 'cameras', 'live', 'upload', 'detection', 'heatmap', 'map', 'prediction', 'alerts', 'diversion', 'reports', 'research', 'users', 'settings']) {
  await page.goto(base + '#/' + p); await page.waitForTimeout(800); const t = await page.getByTestId('page-title').first().innerText().catch(() => 'NO TITLE'); console.log(p, '→', t)
}
console.log(errs.slice(0, 20).join('\n')); await browser.close()
