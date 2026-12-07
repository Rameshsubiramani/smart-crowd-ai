// Times Square-type wide camera: same live YouTube link analysed with the old model (COCO-SSD lite) and the new YOLO modes.
// Usage: node tests/ts-before-after.mjs <baseUrl> <youtubeUrl> [waitMs]
import { chromium } from 'playwright'
const [base = 'https://smart-crowd-ai.vercel.app/', link = 'https://www.youtube.com/watch?v=ZxCeWQ3Lcig', wait = '75000'] = process.argv.slice(2)
const SHOTS = process.env.SHOTS || '/workspace/smart-crowd-release/screens-yolo'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] })
const p = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
await p.goto(base); await p.getByTestId('login-user').fill('admin'); await p.getByTestId('login-pass').fill('Admin@123'); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor()
for (const key of (process.env.MODELS || 'lite_mobilenet_v2,yolo-960,yolo-640-tiled').split(',')) {
  await p.goto(base + '#/detection'); await p.getByTestId('det-model').selectOption(key)
  await p.goto(base + '#/live'); await p.getByTestId('add-link').waitFor()
  for (const r of await p.locator('[data-testid^="remove-T"]').all()) await r.click().catch(() => {})
  await p.getByTestId('add-link').click(); await p.waitForTimeout(400)
  const tid = (await p.locator('[data-testid^="tile-T"]').last().getAttribute('data-testid')).replace('tile-', '')
  await p.getByTestId(`link-url-${tid}`).fill(link); await p.getByTestId(`start-${tid}`).click()
  const counts = []; const t0 = Date.now()
  while (Date.now() - t0 < +wait) { await p.waitForTimeout(3000); const c = await p.locator(`[data-testid="tile-${tid}"] [data-count]`).first().getAttribute('data-count').catch(() => null); if (c !== null) counts.push(+c) }
  const via = await p.getByTestId(`link-${tid}-via`).innerText().catch(() => '')
  const res = await p.evaluate((tid) => { const v = document.querySelector(`[data-testid="tile-${tid}"] video`); return v ? `${v.videoWidth}x${v.videoHeight}` : 'img' }, tid)
  const s = [...counts].sort((a, b) => a - b)
  console.log(`${key} | samples ${counts.length} | median ${s[Math.floor(s.length / 2)] ?? '-'} | max ${s.at(-1) ?? '-'} | video ${res} | ${via}`)
  await p.getByTestId(`tile-${tid}`).scrollIntoViewIfNeeded(); await p.getByTestId(`tile-${tid}`).screenshot({ path: `${SHOTS}/times-square-${key}.png` })
  await p.getByTestId(`stop-${tid}`).click()
}
await b.close()
