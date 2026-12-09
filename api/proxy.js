// GET /api/proxy?u=&e=&s=  – signed, CORS-enabled media proxy. HLS playlists are rewritten so every child playlist,
// segment and key also goes through this proxy (same-origin for the page → canvas pixels readable by the detector).
const { proxyUrl, verify, publicHttpUrl, assertPublicHost, cors } = require('./_lib')
const { Readable } = require('node:stream')
const MAX_CHUNK = 3 * 1024 * 1024 // keep each response under the function payload limit

module.exports = async (req, res) => {
  const sp = new URL(req.url, 'http://x').searchParams
  const u = sp.get('u') || '', e = sp.get('e') || '', s = sp.get('s') || ''
  cors(res)
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end() }
  if (!verify(u, e, s) || !publicHttpUrl(u)) { res.statusCode = 403; return res.end('Invalid or expired proxy link') }
  const headers = { 'user-agent': 'Mozilla/5.0 (Linux; Android 11) SmartCrowdAI/1.0' }
  let range = req.headers.range
  if (range) { const m = range.match(/bytes=(\d+)-(\d*)/); if (m) { const a = +m[1]; const b = m[2] ? Math.min(+m[2], a + MAX_CHUNK - 1) : a + MAX_CHUNK - 1; range = `bytes=${a}-${b}` } }
  const isMp4 = /\.(mp4|webm|m4v|mov)(\?|$)/i.test(u) || /videoplayback/.test(u) && !/\/hls_chunk_host\/|\/live\/1\//.test(u) && /mime=video/.test(u)
  if (!range && isMp4) range = `bytes=0-${MAX_CHUNK - 1}`
  if (range) headers.range = range
  let r
  const snap = sp.get('snap') === '1' // live-thumbnail snapshot: bypass upstream caches so each poll gets the newest still
  const target = snap ? u + (u.includes('?') ? '&' : '?') + '_=' + Math.floor(Date.now() / 5000) : u
  try { await assertPublicHost(u) } catch (err) { res.statusCode = 403; return res.end('Blocked: ' + err.message) }
  try { r = await fetch(target, { headers, redirect: 'follow', signal: AbortSignal.timeout(20000) }) } catch (err) { res.statusCode = 502; return res.end('Upstream fetch failed: ' + (err && err.message || err)) }
  const ct = r.headers.get('content-type') || ''
  if (r.url && !publicHttpUrl(r.url)) { res.statusCode = 403; return res.end('Blocked: redirected to a private address') }
  const isSegment = /\/(seg|sq)\/|\.(ts|m4s|aac|mp4)(\?|$)/i.test(u) || /video\/|audio\/|octet-stream/i.test(ct)
  const looksM3u8 = /mpegurl/i.test(ct) || (!isSegment && /\.m3u8(\?|$)|hls_playlist|hls_variant/i.test(u))
  if (r.ok && looksM3u8) {
    const text = await r.text()
    if (text.startsWith('#EXTM3U')) {
      const base = r.url || u
      const abs = (x) => proxyUrl(new URL(x, base).toString())
      const out = text.split('\n').map((l) => { const t = l.trim(); if (!t) return l; if (t.startsWith('#')) return l.replace(/URI="([^"]+)"/g, (_, x) => `URI="${abs(x)}"`); return abs(t) }).join('\n')
      res.statusCode = 200; res.setHeader('Content-Type', 'application/vnd.apple.mpegurl'); res.setHeader('Cache-Control', 'no-store'); return res.end(out)
    }
    res.statusCode = r.status; res.setHeader('Content-Type', ct || 'text/plain'); return res.end(text)
  }
  // Media-only proxy: refuse web pages, scripts and API responses so a signed link cannot be used as a general web proxy.
  if (/text\/html|javascript|json|xml|text\/css/i.test(ct) && !looksM3u8) { try { await r.body?.cancel() } catch { /* */ } res.statusCode = 415; return res.end('Not a media response') }
  res.statusCode = r.status
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified']) { const v = r.headers.get(h); if (v) res.setHeader(h, v) }
  if (!r.headers.get('accept-ranges') && isMp4) res.setHeader('accept-ranges', 'bytes')
  res.setHeader('Cache-Control', r.ok && !snap ? 'public, max-age=30' : 'no-store')
  if (!r.body) return res.end()
  Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res)
}
