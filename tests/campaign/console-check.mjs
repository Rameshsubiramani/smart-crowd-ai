import { chromium } from 'playwright'
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' }); const p = await b.newPage(); const errs = []
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 150)) })
await p.goto(process.argv[2]); await p.waitForFunction(() => window.__scaDetector)
console.log(await p.evaluate(async () => { const D = window.__scaDetector; await D.loadDetector('yolo-960'); const im = new Image(); im.src = './samples/research/frame_2.jpg'; await im.decode(); return (await D.detectPersons(im, 0.15)).length }), 'console errors:', errs)
await b.close()
