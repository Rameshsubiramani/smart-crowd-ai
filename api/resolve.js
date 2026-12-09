// GET /api/resolve?url=<any video link or web page>  (YouTube, Twitch, Vimeo, Dailymotion, webcam pages, HLS/MP4/MJPEG, generic pages)
// Resolves a YouTube watch/live/short link to a low-resolution HLS (live) or MP4 (VOD) stream and returns a signed,
// same-origin, CORS-enabled proxy URL so the browser can draw frames to a canvas for person detection.
const { proxyUrl, publicHttpUrl, assertPublicHost, json } = require('./_lib')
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
    if (withVisitor && tried.filter((t) => /LOGIN_REQUIRED/.test(t)).length >= 4) break // IP-level bot check: visitorData won't help, save time for the relays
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

const INVIDIOUS = ['yt.chocolatemoo53.com', 'invidious.nerdvpn.de', 'inv.nadeko.net', 'invidious.tiekoetter.com', 'yewtu.be', 'invidious.privacyredirect.com', 'iv.melmac.space', 'invidious.f5.si', 'inv.tux.pizza', 'invidious.protokolla.fi', 'iv.datura.network', 'invidious.materialio.us']
const PIPED = ['pipedapi.kavin.rocks', 'api.piped.private.coffee', 'pipedapi.adminforge.de', 'pipedapi.reallyaweso.me', 'pipedapi.leptons.xyz', 'piped-api.lunar.icu']
let invList = null, invAt = 0
async function invidiousHosts() {
  if (invList && Date.now() - invAt < 3600e3) return invList
  try { const r = await fetch('https://api.invidious.io/instances.json?sort_by=health', { signal: AbortSignal.timeout(3000) }); const d = await r.json()
    const live = d.filter(([, i]) => i && i.type === 'https' && i.api !== false).map(([n]) => n); invList = [...new Set([...INVIDIOUS, ...live])].slice(0, 16) } catch { invList = INVIDIOUS }
  invAt = Date.now(); return invList
}
const any = (ps) => new Promise((res, rej) => { let n = ps.length, errs = []; if (!n) rej(new Error('no relays')); ps.forEach((p) => p.then(res, (e) => { errs.push(e.message); if (--n === 0) rej(new Error(errs.slice(0, 30).join('; '))) })) })
async function youtubeViaRelays(id, q) {
  const hosts = await invidiousHosts()
  const inv = hosts.map(async (h) => {
    const r = await fetch(`https://${h}/api/v1/videos/${id}?fields=title,liveNow,hlsUrl,formatStreams`, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': P.BROWSER_UA } })
    if (!r.ok) throw new Error(h + ' HTTP ' + r.status); const j = await r.json(); if (j.error) throw new Error(h + ': ' + j.error)
    if (j.hlsUrl) {
      const master = new URL(j.hlsUrl, `https://${h}/`); master.searchParams.set('local', 'true')
      const mr = await fetch(master, { signal: AbortSignal.timeout(8000) }); const t = await mr.text(); if (!t.startsWith('#EXTM3U')) throw new Error(h + ' bad HLS')
      const v = pickVariant(t, master.toString(), q); if (!v) throw new Error(h + ' no variant')
      const vu = new URL(v.uri); if (!vu.searchParams.has('local')) vu.searchParams.set('local', 'true')
      const pr = await fetch(vu, { signal: AbortSignal.timeout(8000) }); const pt = await pr.text(); if (!pt.startsWith('#EXTM3U')) throw new Error(h + ' variant refused')
      return { type: 'hls', url: vu.toString(), height: v.h, via: `YouTube via Invidious relay (${h})`, title: j.title, isLive: !!j.liveNow }
    }
    const f = (j.formatStreams || []).find((x) => /mp4/.test(x.type || '')); if (!f) throw new Error(h + ' no stream')
    const fu = new URL(f.url, `https://${h}/`); fu.searchParams.set('local', 'true')
    if (!(await P.isPlayable(fu.toString(), 'mp4'))) throw new Error(h + ' mp4 refused')
    return { type: 'mp4', url: fu.toString(), via: `YouTube via Invidious relay (${h})`, title: j.title }
  })
  const piped = PIPED.map(async (h) => {
    const r = await fetch(`https://${h}/streams/${id}`, { signal: AbortSignal.timeout(7000) }); const j = await r.json(); if (j.error || !j.hls) throw new Error(h + ': ' + String(j.error || 'no hls').slice(0, 80))
    const mr = await fetch(j.hls, { signal: AbortSignal.timeout(6000) }); const t = await mr.text(); if (!t.startsWith('#EXTM3U')) throw new Error(h + ' bad HLS')
    const v = pickVariant(t, j.hls, q); return { type: 'hls', url: v ? v.uri : j.hls, height: v && v.h, via: `YouTube via Piped relay (${h})`, title: j.title, isLive: !!j.livestream }
  })
  return any([...inv, ...piped])
}
async function youtubeSnapshot(id) {
  for (const f of ['maxresdefault_live.jpg', 'hqdefault_live.jpg']) {
    const u = `https://i.ytimg.com/vi/${id}/${f}`
    const r = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(4000) }).catch(() => null)
    if (r && r.ok) return { type: 'snapshot', url: u, via: 'YouTube live snapshot (thumbnail refreshed by YouTube, not full video)', isLive: true, refreshMs: 15000 }
  }
  throw new Error('no live thumbnail (not a live stream)')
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
  const yt = youtubeId(raw)
  if (yt) {
    let first
    try { return await resolveYouTube(yt, q) } catch (e) { first = e; if (/ERROR: This video is unavailable/.test(e.message)) { e.embed = embedFor(raw, ''); e.platform = 'YouTube'; throw e } }
    // Cloud IPs get YouTube's bot check: try public Invidious/Piped relays, then the live-thumbnail snapshot mode.
    try { return await youtubeViaRelays(yt, q) } catch (e2) { first.relays = e2.message }
    try { const sn = await youtubeSnapshot(yt); sn.notes = `innertube: ${first.message}; relays: ${first.relays}`.slice(0, 1500); return sn } catch (e3) { first.snapshot = e3.message }
    first.embed = embedFor(raw, ''); first.platform = 'YouTube'; first.message += ` (relays: ${first.relays}; snapshot: ${first.snapshot})`; throw first
  }
  const u = publicHttpUrl(raw); if (!u) throw new Error('Only public http(s) links can be opened')
  const h = P.host(raw); const fail = (e, platform) => { e.platform = e.platform || platform; if (e.embed === undefined) e.embed = embedFor(raw, h); return e }
  if (/(^|\.)twitch\.tv$/.test(h)) { try { return await P.twitch(raw) } catch (e) { throw fail(e, 'Twitch') } }
  if (/(^|\.)vimeo\.com$/.test(h)) { try { return await P.vimeo(raw) } catch (e) { throw fail(e, 'Vimeo') } }
  if (/(^|\.)(dailymotion\.com|dai\.ly)$/.test(h)) { try { return await P.dailymotion(raw) } catch (e) { throw fail(e, 'Dailymotion') } }
  if (/(^|\.)skylinewebcams\.com$/.test(h)) { try { return await P.skyline(raw) } catch (e) { throw fail(e, 'SkylineWebcams') } }
  try { await assertPublicHost(u.toString()) } catch (e) { throw fail(new Error('This link cannot be opened: ' + e.message), 'link') }
  // Direct media links are checked before a proxy link is issued (no signed links for dead or non-media URLs).
  if (/\.m3u8(\?|#|$)/i.test(u.pathname + u.search)) { if (!(await P.isPlayable(u.toString(), 'hls'))) throw fail(new Error('This .m3u8 link did not return an HLS playlist (stream offline, wrong address, or the server refuses access)'), 'HLS'); return { type: 'hls', url: u.toString(), via: 'direct HLS link' } }
  if (/\.(mp4|webm|m4v|mov|ogv)(\?|#|$)/i.test(u.pathname)) { if (!(await P.isPlayable(u.toString(), 'file'))) throw fail(new Error('This video file link did not return a video (wrong address, removed, or access refused)'), 'video file'); return { type: 'mp4', url: u.toString(), via: 'direct video file' } }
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
  const q = Math.min(1080, Math.max(144, +((req.query && req.query.q) || 360) || 360)) // the app asks for more pixels when a small-object (tiled) model is selected
  if (!raw) return json(res, 400, { ok: false, reason: 'Missing ?url=' })
  if (!/^[a-z]+:\/\//i.test(raw) && !/^[A-Za-z0-9_-]{11}$/.test(raw)) raw = 'https://' + raw
  try {
    const x = await resolveAny(raw, q)
    const src = x.type === 'mjpeg' ? x.url : x.type === 'snapshot' ? proxyUrl(x.url) + '&snap=1' : proxyUrl(x.url)
    return json(res, 200, { ok: true, type: x.type, src, direct: x.url, via: x.via, title: x.title || '', isLive: !!x.isLive, height: x.height, refreshMs: x.refreshMs, notes: x.notes, embed: embedFor(raw, P.host(raw)) })
  } catch (e) {
    return json(res, 200, { ok: false, platform: e.platform || '', reason: String(e && e.message || e), embed: e.embed || null, title: e.title || (e.meta && e.meta.title) || '', ...(e.meta ? { tried: e.meta.tried } : {}) })
  }
}
