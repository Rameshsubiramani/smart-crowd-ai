import { chromium } from 'playwright'; import AxeBuilder from '@axe-core/playwright'
const B = process.env.B || 'https://smart-crowd-ai.vercel.app/'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const p = await (await b.newContext({ viewport: { width: 1366, height: 850 } })).newPage()
await p.goto(B + '#/login'); const show = async (pg) => { const r = await new AxeBuilder({ page: p }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze(); for (const v of r.violations.filter(v => ['serious','critical'].includes(v.impact))) { console.log(`== ${pg} ${v.id} (${v.nodes.length})`); for (const n of v.nodes.slice(0, 3)) console.log('   ', n.html.slice(0, 160), '|', (n.any[0]?.message || '').slice(0, 140)) } }
await show('login')
await p.getByTestId('login-user').fill('admin'); await p.getByTestId('login-pass').fill('Admin@123'); await p.getByTestId('login-submit').click(); await p.getByTestId('stat-locations').waitFor()
for (const pg of (process.env.PAGES || 'dashboard,locations,cameras,live,detection,heatmap,alerts,diversion,reports,research,users,settings').split(',')) { await p.goto(B + '#/' + pg); await p.waitForTimeout(1500); await show(pg) }
await b.close()
