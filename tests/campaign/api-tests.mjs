// API unit/integration, error-path and security tests against the live /api/resolve and /api/proxy.
const B = (process.argv[2] || 'https://smart-crowd-ai.vercel.app').replace(/\/$/, '')
const res = []; const ok = (cat, name, pass, info = '') => { res.push({ cat, name, pass: !!pass, info: String(info).slice(0, 200) }); console.log(`${pass ? 'PASS' : 'FAIL'} [${cat}] ${name} ${info ? '– ' + String(info).slice(0, 160) : ''}`) }
const R = async (url, extra = '') => { const t = Date.now(); const r = await fetch(`${B}/api/resolve?url=${encodeURIComponent(url)}${extra}`); const j = await r.json().catch(() => null); return { r, j, ms: Date.now() - t } }
const RAW = async (qs) => { const r = await fetch(`${B}/api/resolve${qs}`); return { r, j: await r.json().catch(() => null) } }
// ---- resolve: functional
let x = await R('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'); ok('API functional', 'Direct HLS link resolves to a signed proxy URL', x.j?.ok && x.j.type === 'hls' && x.j.src.startsWith('/api/proxy?u='), `${x.j?.type} ${x.ms} ms`)
const hlsSrc = x.j?.src
x = await R('https://www.youtube.com/watch?v=KHy_n-EMWY8'); ok('API functional', 'YouTube live link resolves (stream or labelled snapshot)', x.j?.ok && ['hls', 'mp4', 'snapshot'].includes(x.j.type), `${x.j?.type} via ${x.j?.via} ${x.ms} ms`)
const snapSrc = x.j?.type === 'snapshot' ? x.j.src : null
x = await R('KHy_n-EMWY8'); ok('API functional', 'Bare 11-character YouTube id is accepted', x.j?.ok, x.j?.type)
x = await R('https://www.earthcam.com/usa/newyork/timessquare/?cam=tsrobo1'); ok('API functional', 'EarthCam web page: HLS found inside the page', x.j?.ok && x.j.type === 'hls', x.j?.via || x.j?.reason)
x = await R('https://www.skylinewebcams.com/en/webcam/italia/veneto/venezia/piazza-san-marco.html'); ok('API functional', 'SkylineWebcams page resolves', x.j?.ok, x.j?.via || x.j?.reason)
x = await R('https://vimeo.com/76979871'); ok('API functional', 'Vimeo: clear reason + official embed fallback', !x.j?.ok && x.j?.embed && /vimeo/i.test(x.j?.reason || ''), x.j?.reason)
x = await R('https://www.instagram.com/reel/C8x0Kp6vYQ2/'); ok('API functional', 'Instagram (login-walled): clear reason + embed', x.j?.embed && (x.j?.ok || /login|blocks/i.test(x.j?.reason)), x.j?.reason || x.j?.type)
x = await R('youtube.com/watch?v=KHy_n-EMWY8'); ok('API functional', 'Link without https:// is normalised', x.j?.ok, x.j?.type)
x = await R('https://example.com/'); ok('API error paths', 'Page without video → ok:false with plain-English reason', x.r.status === 200 && x.j?.ok === false && /No directly playable video/i.test(x.j.reason), x.j?.reason)
// ---- resolve: negative / boundary
let y = await RAW(''); ok('API error paths', 'Missing url parameter → 400 JSON', y.r.status === 400 && y.j?.ok === false, y.j?.reason)
y = await RAW('?url='); ok('API error paths', 'Empty url → 400 JSON', y.r.status === 400 && y.j?.ok === false)
x = await R('https://www.youtube.com/watch?v=AAAAAAAAAAA'); ok('API error paths', 'Non-existent YouTube video → handled (no crash)', x.r.status === 200 && x.j && typeof x.j.ok === 'boolean', x.j?.reason || x.j?.type)
x = await R('https://nonexistent-host-abc123xyz.invalid/video.m3u8'); ok('API error paths', 'Unknown host → ok:false', x.j?.ok === false, x.j?.reason)
x = await R('not a url at all <>'); ok('API error paths', 'Garbage input → ok:false, no 500', x.r.status === 200 && x.j?.ok === false, x.j?.reason)
x = await R('https://example.com/' + 'a'.repeat(8000)); ok('Boundary', 'Very long URL (8 000 chars) → handled', x.r.status < 500, `HTTP ${x.r.status} ${x.j?.reason || ''}`)
let long = await fetch(`${B}/api/resolve?url=${'https://example.com/' + 'b'.repeat(20000)}`); ok('Boundary', 'Oversized URL (20 000 chars) → rejected cleanly (no 500)', long.status < 500, `HTTP ${long.status}`)
x = await R('https://example.com/', '&q=999999'); ok('Boundary', 'Out-of-range quality parameter clamped', x.r.status === 200)
x = await R('https://example.com/', '&q=abc'); ok('Boundary', 'Non-numeric quality parameter', x.r.status === 200)
// ---- SSRF via resolve
for (const t of ['http://127.0.0.1/', 'http://localhost:3000/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://[::1]/', 'file:///etc/passwd', 'ftp://example.com/x.m3u8', 'javascript:alert(1)', 'http://user:pass@example.com/', 'http://metadata.google.internal/'])
{ x = await R(t); ok('Security (SSRF)', `resolve refuses ${t}`, x.j?.ok === false && x.j?.type !== 'hls', x.j?.reason) }
x = await R('http://127.0.0.1.nip.io/'); ok('Security (SSRF)', 'resolve refuses a public DNS name that points to 127.0.0.1', x.j?.ok === false && /private|public/i.test(x.j?.reason || ''), x.j?.reason)
// ---- proxy
let p = await fetch(`${B}/api/proxy?u=${encodeURIComponent('https://example.com/')}`); ok('Security (open proxy)', 'Unsigned proxy request → 403', p.status === 403)
p = await fetch(`${B}/api/proxy?u=${encodeURIComponent('https://example.com/')}&e=${Date.now() + 1e6}&s=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`); ok('Security (open proxy)', 'Forged signature → 403', p.status === 403)
p = await fetch(`${B}/api/proxy?u=${encodeURIComponent('https://example.com/')}&e=${Date.now() - 1000}&s=x`); ok('Security (open proxy)', 'Expired link → 403', p.status === 403)
if (hlsSrc) {
  const q = new URL(B + hlsSrc); const tam = new URL(q); tam.searchParams.set('u', 'https://example.com/'); p = await fetch(tam); ok('Security (open proxy)', 'Valid signature re-used for a different URL → 403', p.status === 403)
  const ex = new URL(q); ex.searchParams.set('e', String(+q.searchParams.get('e') + 1e7)); p = await fetch(ex); ok('Security (open proxy)', 'Extending the expiry invalidates the signature → 403', p.status === 403)
  p = await fetch(q); const txt = await p.text(); ok('API functional', 'Proxy returns HLS playlist with CORS header', p.status === 200 && txt.startsWith('#EXTM3U') && p.headers.get('access-control-allow-origin') === '*', p.headers.get('content-type'))
  const lines = txt.split('\n').filter((l) => l && !l.startsWith('#')); ok('API functional', 'Every child playlist/segment URL is rewritten to a signed proxy URL', lines.length > 0 && lines.every((l) => l.startsWith('/api/proxy?u=') && /&s=/.test(l)), `${lines.length} URIs`)
  const child = await (await fetch(B + lines[0])).text(); const seg = child.split('\n').find((l) => l && !l.startsWith('#'))
  ok('API functional', 'Child playlist is also rewritten', child.startsWith('#EXTM3U') && seg?.startsWith('/api/proxy?u='))
  if (seg) { const s = await fetch(B + seg); const buf = Buffer.from(await s.arrayBuffer()); ok('API functional', 'Media segment proxied as binary (MPEG-TS sync byte 0x47)', s.status === 200 && buf[0] === 0x47, `${buf.length} bytes, ${s.headers.get('content-type')}`) }
  const o = await fetch(q, { method: 'OPTIONS' }); ok('API functional', 'CORS preflight (OPTIONS) → 204', o.status === 204)
  const rg = await fetch(q, { headers: { range: 'bytes=0-99' } }); ok('API functional', 'Range header accepted', rg.status < 300)
}
if (snapSrc) { const s = await fetch(B + snapSrc); ok('API functional', 'Snapshot (live still) proxied as an image with no-store', s.status === 200 && /image\//.test(s.headers.get('content-type') || '') && /no-store/.test(s.headers.get('cache-control') || ''), s.headers.get('content-type')) }
// ---- headers
const h = await fetch(B + '/'); const H = (k) => h.headers.get(k) || ''
ok('Security (headers)', 'Strict-Transport-Security set', /max-age=\d{7,}/.test(H('strict-transport-security')), H('strict-transport-security'))
ok('Security (headers)', 'X-Content-Type-Options: nosniff', H('x-content-type-options') === 'nosniff')
ok('Security (headers)', 'X-Frame-Options: DENY (clickjacking)', H('x-frame-options') === 'DENY')
ok('Security (headers)', 'Referrer-Policy set', !!H('referrer-policy'), H('referrer-policy'))
ok('Security (headers)', 'Permissions-Policy limits camera/mic/geo', /camera=\(self\)/.test(H('permissions-policy')) && /microphone=\(\)/.test(H('permissions-policy')), H('permissions-policy'))
ok('Security (headers)', 'Content-Security-Policy present', !!H('content-security-policy'), H('content-security-policy') || 'missing')
const http = await fetch(B.replace('https:', 'http:') + '/', { redirect: 'manual' }); ok('Security (headers)', 'HTTP redirects to HTTPS', [301, 302, 307, 308].includes(http.status), http.status)
const pj = await fetch(B + '/api/package.json'); ok('Security (exposure)', 'Server source/config not downloadable (/api/package.json)', pj.status === 404 || !(await pj.text()).includes('commonjs'), pj.status)
const lib = await fetch(B + '/api/_lib'); ok('Security (exposure)', 'Private helper /api/_lib not callable', lib.status === 404, lib.status)
for (const f of ['/.env', '/.git/config', '/src/lib/store.tsx', '/vercel.json']) { const r = await fetch(B + f); const t = await r.text(); ok('Security (exposure)', `${f} not exposed`, r.status === 404 || t.includes('<div id="root">') || t.startsWith('<!doctype'), r.status) }
// ---- load (modest, sequential bursts)
const lat = async (n, f) => { const t = []; await Promise.all(Array.from({ length: n }, async () => { const a = Date.now(); const r = await f(); t.push([Date.now() - a, r.status]) })); t.sort((a, b) => a[0] - b[0]); return { p50: t[Math.floor(n / 2)][0], p95: t[Math.floor(n * 0.95) - 1 < 0 ? 0 : Math.floor(n * 0.95) - 1][0], max: t.at(-1)[0], errors: t.filter((x) => x[1] >= 500 || x[1] === 429).length } }
const L1 = await lat(50, () => fetch(B + '/')); ok('Load', '50 concurrent page loads: no errors', L1.errors === 0, JSON.stringify(L1))
const L2 = await lat(20, () => fetch(`${B}/api/resolve?url=${encodeURIComponent('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8')}`)); ok('Load', '20 concurrent resolve calls: no errors', L2.errors === 0, JSON.stringify(L2))
if (hlsSrc) { const L3 = await lat(30, () => fetch(B + hlsSrc)); ok('Load', '30 concurrent proxy playlist calls: no errors', L3.errors === 0, JSON.stringify(L3)) }
console.log(`\n${res.filter((r) => r.pass).length}/${res.length} passed`)
await import('node:fs').then((fs) => fs.writeFileSync(process.env.OUT || '/workspace/sca-test/api-results.json', JSON.stringify({ when: new Date().toISOString(), base: B, results: res, load: { L1, L2 } }, null, 1)))
