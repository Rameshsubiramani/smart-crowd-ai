// GET /api/resolve?url=<any video link or web page>  (YouTube, Twitch, Vimeo, Dailymotion, webcam pages, HLS/MP4/MJPEG, generic pages)
// Resolves a YouTube watch/live/short link to a low-resolution HLS (live) or MP4 (VOD) stream and returns a signed,
// same-origin, CORS-enabled proxy URL so the browser can draw frames to a canvas for person detection.
const { proxyUrl, publicHttpUrl, json } = require('./_lib')
const P = require('./_platforms')

// Several innertube clients are tried in turn: YouTube applies bot checks per client and per IP range, so the first one
// that returns playable streamingData wins.
const CLIENTS = [
  { n: 3, c: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, osName: 'Android', osVersion: '11' }, ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip' },
  { n: 28, c: { clientName: 'ANDROID_VR', clientVersion: '1.62.27', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L' }, ua: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip' },
  { n: 5, c: { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82' }, ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)' },
  { n: 85, c: { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0' }, embed: true, ua: 'Mozilla/5.0 (PlayStation; PlayStation 4/12.00) AppleWebKit/605.1.15 (KHTML, like Gecko)' },
  { n: 56, c: { clientName: 'WEB_EMBEDDED_PLAYER', clientVersion: '1.20250310.01.00' }, embed: true, ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
  { n: 2, c: { clientName: 'MWEB', clientVersion: '2.20250311.03.00' }, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.3 Mobile/15E148 Safari/604.1' },
  { n: 7, c: { clientName: 'TVHTML5', clientVersion: '7.20250312.16.00' }, ua: 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version' },
]
function youtubeId(raw) {
  try { const u = new URL(raw.trim()); const h = u.hostname.replace(/^(www|m|music)\./, '')
    if (h === 'youtu.be') return u.pathname.slice(1, 12)
    if (h === 'youtube.com' || h === 'youtube-nocookie.com') {
      if (u.searchParams.get('v')) return u.searchParams.get('v').slice(0, 11)
      const m = u.pathname.match(/^\/(live|embed|shorts|v)\/([A-Za-z0-9_-]{11})/); if (m) return m[2]
    }
  } catch { /* not a URL */ }
  return /^[A-Za-z0-9_-]{11}$/.test(raw.trim()) ? raw.trim() : null
}
let visitor = null
async function visitorData() {
  if (visitor) return visitor
  try { const t = await (await fetch('https://www.youtube.com/sw.js_data', { signal: AbortSignal.timeout(4000), headers: { 'user-agent': 'Mozilla/5.0' } })).text()
    visitor = JSON.parse(t.replace(/^\)\]\}'/, ''))[0][2][0][0][13] || '' } catch { visitor = '' }
  return visitor
}
async function playerWith(cl, id, withVisitor) {
  const vd = withVisitor ? await visitorData() : ''
  const body = { videoId: id, context: { client: { ...cl.c, hl: 'en', gl: 'US', ...(vd ? { visitorData: vd } : {}) }, ...(cl.embed ? { thirdParty: { embedUrl: 'https://www.youtube.com/' } } : {}) }, contentCheckOk: true, racyCheckOk: true }
  const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', { method: 'POST', signal: AbortSignal.timeout(7000),
    headers: { 'content-type': 'application/json', 'user-agent': cl.ua, 'x-youtube-client-name': String(cl.n), 'x-youtube-client-version': cl.c.clientVersion, origin: 'https://www.youtube.com', ...(vd ? { 'x-goog-visitor-id': vd } : {}) }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error('HTTP ' + r.status)
  return r.json()
}
async function player(id, tried) {
  let last = null
  for (const withVisitor of [false, true]) for (const cl of CLIENTS) {
    try {
      const j = await playerWith(cl, id, withVisitor); const ps = j.playabilityStatus || {}; const sd = j.streamingData || {}
      const live = !!(j.videoDetails && (j.videoDetails.isLive || j.videoDetails.isLiveContent && !j.videoDetails.lengthSeconds))
      const usable = live ? !!sd.hlsManifestUrl : !!sd.hlsManifestUrl || [...(sd.formats || []), ...(sd.adaptiveFormats || [])].some((f) => f.url)
      tried.push(`${cl.c.clientName}${withVisitor ? '+vd' : ''}:${ps.status || '?'}${ps.status === 'OK' && !usable ? '(no stream)' : ''}`)
      if (ps.status === 'OK' && usable) return j
      if (!last || ps.status === 'OK') last = j
      if (ps.status === 'ERROR' && tried.length === 1 && /unavailable/i.test(ps.reason || '')) return j // the video does not exist
    } catch (e) { tried.push(`${cl.c.clientName}:${e && e.message || e}`) }
  }
  if (last) return last
  throw new Error('YouTube player API unreachable (' + tried.join(', ') + ')')
}
function pickVariant(master, base, want = 360) {
  const lines = master.split('\n'); const vs = []
  for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
    const h = +(lines[i].match(/RESOLUTION=\d+x(\d+)/) || [])[1] || 0; const uri = (lines[i + 1] || '').trim()
    if (uri && !uri.startsWith('#')) vs.push({ h, uri: new URL(uri, base).toString() })
  }
  vs.sort((a, b) => Math.abs(a.h - want) - Math.abs(b.h - want) || a.h - b.h)
  return vs[0] || null
}

async function resolveYouTube(id, q) {
  const tried = []; const j = await player(id, tried); const ps = j.playabilityStatus || {}
  const meta = { videoId: id, title: (j.videoDetails && j.videoDetails.title) || '', isLive: !!(j.videoDetails && j.videoDetails.isLive) }
  if (ps.status !== 'OK') { const e = new Error(ps.status === 'LOGIN_REQUIRED' && /bot/i.test(ps.reason || '') ? 'YouTube blocks direct stream access from cloud servers (“confirm you’re not a bot” check)' : `YouTube refused server-side playback (${ps.status}${ps.reason ? ': ' + ps.reason : ''})`); e.meta = { ...meta, tried }; throw e }
  const sd = j.streamingData || {}
  if (sd.hlsManifestUrl) {
    const mr = await fetch(sd.hlsManifestUrl, { signal: AbortSignal.timeout(8000) }); if (!mr.ok) throw new Error('HLS manifest HTTP ' + mr.status)
    const v = pickVariant(await mr.text(), sd.hlsManifestUrl, q)
    if (v) return { type: 'hls', url: v.uri, height: v.h, via: 'YouTube (' + tried[tried.length - 1] + ')', ...meta }
  }
  const fmts = [...(sd.formats || []), ...(sd.adaptiveFormats || [])].filter((f) => f.url && /^video\/(mp4|webm)/.test(f.mimeType || '') && f.height)
  fmts.sort((a, b) => Math.abs(a.height - q) - Math.abs(b.height - q) || (/mp4/.test(b.mimeType) - /mp4/.test(a.mimeType)))
  if (fmts[0]) return { type: 'mp4', url: fmts[0].url, height: fmts[0].height, via: 'YouTube (' + tried[tried.length - 1] + ')', ...meta }
  throw new Error('No directly playable stream was returned (protected video or signature cipher)')
}
const WALLED = /(^|\.)(facebook\.com|fb\.watch|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|threads\.net|linkedin\.com|snapchat\.com)$/i
function embedFor(raw, h) {
  try {
    const u = new URL(raw); const yt = youtubeId(raw); if (yt) return `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&mute=1&playsinline=1&rel=0`
    if (/twitch\.tv$/.test(h)) { const p = u.pathname.split('/').filter(Boolean); if (h === 'clips.twitch.tv') return `https://clips.twitch.tv/embed?clip=${p[0]}&parent=__HOST__&muted=true`
      if (p[0] === 'videos') return `https://player.twitch.tv/?video=v${p[1]}&parent=__HOST__&muted=true`; if (p[1] === 'clip') return `https://clips.twitch.tv/embed?clip=${p[2]}&parent=__HOST__&muted=true`; if (p[0]) return `https://player.twitch.tv/?channel=${p[0]}&parent=__HOST__&muted=true` }
    let m
    if ((m = raw.match(/vimeo\.com\/(?:video\/)?(\d{5,})/))) return `https://player.vimeo.com/video/${m[1]}?autoplay=1&muted=1`
    if ((m = raw.match(/(?:dailymotion\.com\/(?:embed\/)?video\/|dai\.ly\/)([a-z0-9]+)/i))) return `https://www.dailymotion.com/embed/video/${m[1]}?autoplay=1&mute=1`
    if (/facebook\.com|fb\.watch/.test(h)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(raw)}&show_text=false&autoplay=true&mute=true`
    if (/instagram\.com/.test(h) && (m = u.pathname.match(/^\/(p|reel|reels|tv)\/([\w-]+)/))) return `https://www.instagram.com/${m[1] === 'reels' ? 'reel' : m[1]}/${m[2]}/embed`
    if (/(^|\.)(x|twitter)\.com$/.test(h) && (m = u.pathname.match(/\/status\/(\d+)/))) return `https://platform.twitter.com/embed/Tweet.html?id=${m[1]}`
    if (/tiktok\.com/.test(h) && (m = u.pathname.match(/\/video\/(\d+)/))) return `https://www.tiktok.com/embed/v2/${m[1]}`
  } catch { /* */ }
  return null
}
// Returns a media descriptor or throws Error (with .embed when a viewable page/player is known).
async function resolveAny(raw, q, depth = 0) {
  const yt = youtubeId(raw); if (yt) { try { return await resolveYouTube(yt, q) } catch (e) { e.embed = embedFor(raw, ''); e.platform = 'YouTube'; throw e } }
  const u = publicHttpUrl(raw); if (!u) throw new Error('Only public http(s) links can be opened')
  const h = P.host(raw); const fail = (e, platform) => { e.platform = e.platform || platform; if (e.embed === undefined) e.embed = embedFor(raw, h); return e }
  if (/(^|\.)twitch\.tv$/.test(h)) { try { return await P.twitch(raw) } catch (e) { throw fail(e, 'Twitch') } }
  if (/(^|\.)vimeo\.com$/.test(h)) { try { return await P.vimeo(raw) } catch (e) { throw fail(e, 'Vimeo') } }
  if (/(^|\.)(dailymotion\.com|dai\.ly)$/.test(h)) { try { return await P.dailymotion(raw) } catch (e) { throw fail(e, 'Dailymotion') } }
  if (/(^|\.)skylinewebcams\.com$/.test(h)) { try { return await P.skyline(raw) } catch (e) { throw fail(e, 'SkylineWebcams') } }
  if (/\.m3u8(\?|#|$)/i.test(u.pathname + u.search)) return { type: 'hls', url: u.toString(), via: 'direct HLS link' }
  if (/\.(mp4|webm|m4v|mov|ogv)(\?|#|$)/i.test(u.pathname)) return { type: 'mp4', url: u.toString(), via: 'direct video file' }
  // Unknown link: look at what it actually serves.
  let r; try { r = await fetch(u.toString(), { redirect: 'follow', signal: AbortSignal.timeout(9000), headers: { 'user-agent': P.BROWSER_UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml,*/*' } }) }
  catch (e) { throw fail(new Error('The server could not reach this link: ' + (e && e.message || e)), WALLED.test(h) ? h : 'web page') }
  if (r.url && !publicHttpUrl(r.url)) throw new Error('The link redirects to a private address')
  const ct = (r.headers.get('content-type') || '').toLowerCase()
  if (/mpegurl/.test(ct)) { r.body && r.body.cancel().catch(() => {}); return { type: 'hls', url: r.url || u.toString(), via: 'HLS stream' } }
  if (/^video\//.test(ct)) { r.body && r.body.cancel().catch(() => {}); return { type: 'mp4', url: r.url || u.toString(), via: 'video file' } }
  if (/multipart\/x-mixed-replace|^image\//.test(ct)) { r.body && r.body.cancel().catch(() => {}); return { type: 'mjpeg', url: u.toString(), via: /multipart/.test(ct) ? 'MJPEG stream' : 'image snapshot' } }
  const html = Buffer.from(await r.arrayBuffer()).subarray(0, 3_000_000).toString('utf8')
  const pageFrameable = r.ok && P.frameable(r); const base = r.url || u.toString()
  const title = ((html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)/i) || html.match(/<title[^>]*>([^<]{1,200})/i) || [])[1] || '').trim()
  const walled = WALLED.test(h) || /login|sign in|log in/i.test(title) && !/video/i.test(title)
  if (!r.ok && !walled) throw fail(new Error(`The page returned HTTP ${r.status}`), 'web page')
  const cands = P.extract(html, base)
  for (const c of cands.slice(0, 12)) {
    if (c.kind === 'hls' || c.kind === 'mp4') { if (await P.isPlayable(c.url, c.kind)) return { type: c.kind, url: c.url, via: `web page (${c.how})`, title } }
    else if (c.kind === 'mjpeg') return { type: 'mjpeg', url: c.url, via: `web page (${c.how})`, title }
  }
  // Known players embedded in the page (YouTube/Twitch/Vimeo/Dailymotion iframes, webcam player pages).
  if (depth < 2) for (const c of cands.filter((x) => x.kind === 'page').slice(0, 4)) {
    const ch = P.host(c.url); if (ch === h && depth > 0) continue
    if (!(youtubeId(c.url) || /twitch\.tv|vimeo\.com|dailymotion\.com|skylinewebcams|player|embed|webcam|live|stream|cam/i.test(c.url))) continue
    try { const x = await resolveAny(c.url, q, depth + 1); return { ...x, via: `${x.via} (embedded in page)`, title: x.title || title } } catch (e) { if (e.embed && !walled) { const err = fail(new Error(e.message), e.platform); err.embed = e.embed; err.title = title; throw err } }
  }
  const e = new Error(walled ? `${h} requires a login / blocks server access, so the video can’t be fetched directly` : 'No directly playable video found on this page (it may load video with scripts, DRM or a login)')
  e.platform = walled ? h : 'web page'; e.title = title; e.embed = embedFor(raw, h) || (pageFrameable && !walled ? base : null); throw e
}
module.exports = async (req, res) => {
  let raw = String((req.query && req.query.url) || new URL(req.url, 'http://x').searchParams.get('url') || '').trim()
  const q = Math.min(480, Math.max(144, +((req.query && req.query.q) || 360) || 360))
  if (!raw) return json(res, 400, { ok: false, reason: 'Missing ?url=' })
  if (!/^[a-z]+:\/\//i.test(raw) && !/^[A-Za-z0-9_-]{11}$/.test(raw)) raw = 'https://' + raw
  try {
    const x = await resolveAny(raw, q)
    const src = x.type === 'mjpeg' ? x.url : proxyUrl(x.url)
    return json(res, 200, { ok: true, type: x.type, src, direct: x.url, via: x.via, title: x.title || '', isLive: !!x.isLive, height: x.height, embed: embedFor(raw, P.host(raw)) })
  } catch (e) {
    return json(res, 200, { ok: false, platform: e.platform || '', reason: String(e && e.message || e), embed: e.embed || null, title: e.title || (e.meta && e.meta.title) || '', ...(e.meta ? { tried: e.meta.tried } : {}) })
  }
}
