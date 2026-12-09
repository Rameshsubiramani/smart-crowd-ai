// Local server: serves dist/ and runs api/*.js handlers the way Vercel does. Usage: node tests/serve-with-api.mjs [port]
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const root = new URL('../dist/', import.meta.url).pathname
const port = +(process.argv[2] || 4320)
process.env.SCA_PROXY_SECRET ||= 'local-test-secret'
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.csv': 'text/csv', '.json': 'application/json', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.mp4': 'video/mp4' }
// apply vercel.json response headers (CSP etc.) so local runs match production
const vj = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url))); const vrules = (vj.headers || []).map((r) => ({ re: new RegExp('^' + r.source + '$'), headers: r.headers }))
http.createServer(async (req, res) => {
  { const pn = req.url.split('?')[0]; for (const r of vrules) if (r.re.test(pn)) for (const h of r.headers) res.setHeader(h.key, h.value) }
  if (req.url === '/fast') { res.statusCode = 302; res.setHeader('Location', '/fast/'); return res.end() }
  if (req.url.startsWith('/fast/')) req.url = req.url.slice(5) // same as the vercel.json rewrite /fast/:path* -> /:path*
  const u = new URL(req.url, 'http://x')
  const m = u.pathname.match(/^\/api\/([a-z]+)$/)
  if (m && fs.existsSync(new URL(`../api/${m[1]}.js`, import.meta.url))) {
    req.query = Object.fromEntries(u.searchParams); try { await require(`../api/${m[1]}.js`)(req, res) } catch (e) { res.statusCode = 500; res.end(String(e)) } return
  }
  let f = path.join(root, decodeURIComponent(u.pathname)); if (u.pathname === '/' || !fs.existsSync(f)) f = u.pathname === '/' ? path.join(root, 'index.html') : f
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('not found') }
  const st = fs.statSync(f); const type = types[path.extname(f)] || 'application/octet-stream'
  const r = req.headers.range?.match(/bytes=(\d+)-(\d*)/)
  if (r) { const a = +r[1], b = r[2] ? +r[2] : st.size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${st.size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); return fs.createReadStream(f, { start: a, end: b }).pipe(res) }
  res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'accept-ranges': 'bytes' }); fs.createReadStream(f).pipe(res)
}).listen(port, () => console.log('listening ' + port))
