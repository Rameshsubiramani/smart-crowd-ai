// Platform resolvers for the Video / Live link camera (no external dependencies).
// Each returns { type: 'hls'|'mp4'|'mjpeg', url, via, title?, isLive? } or throws an Error whose
// message explains why; `embedFor()` gives a viewable embed for the "Analyze this tab" fallback.
const { publicHttpUrl, assertPublicHost } = require('./_lib')
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const TWITCH_CID = 'kimne78kx3ncx6brgo4mv6wki5h1ko' // public web-player client id
const RESERVED_TWITCH = new Set(['directory', 'videos', 'p', 'settings', 'downloads', 'search', 'subscriptions', 'inventory', 'wallet', 'drops', 'turbo', 'friends', 'jobs'])

const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^(www|m|mobile)\./, '') } catch { return '' } }
const timeout = (ms) => AbortSignal.timeout(ms)
async function getText(url, opts = {}, limit = 2_500_000) {
  await assertPublicHost(url)
  const r = await fetch(url, { redirect: 'follow', signal: timeout(opts.ms || 8000), headers: { 'user-agent': BROWSER_UA, 'accept-language': 'en-US,en;q=0.9', ...(opts.headers || {}) }, method: opts.method || 'GET', body: opts.body })
  if (r.url && !publicHttpUrl(r.url)) throw new Error('redirected to a private address')
  const buf = Buffer.from(await r.arrayBuffer()); return { r, text: buf.subarray(0, limit).toString('utf8') }
}
async function isPlayable(url, kind) {
  try {
    if (kind === 'hls') { const { r, text } = await getText(url, { ms: 6000 }, 4000); return r.ok && text.trimStart().startsWith('#EXTM3U') }
    await assertPublicHost(url); const r = await fetch(url, { headers: { 'user-agent': BROWSER_UA, range: 'bytes=0-1' }, redirect: 'follow', signal: timeout(6000) }); if (r.url && !publicHttpUrl(r.url)) return false; try { await r.body?.cancel() } catch { /* */ }
    return r.ok && /video|octet|mp4|webm/i.test(r.headers.get('content-type') || 'video')
  } catch { return false }
}

// ---------- Twitch (public live channels, VODs, clips) ----------
async function twitchGql(body) {
  const r = await fetch('https://gql.twitch.tv/gql', { method: 'POST', signal: timeout(8000), headers: { 'Client-ID': TWITCH_CID, 'content-type': 'application/json', 'user-agent': BROWSER_UA }, body: JSON.stringify(body) })
  if (!r.ok) throw new Error('Twitch API HTTP ' + r.status); return r.json()
}
function twitchTarget(u) {
  const x = new URL(u); const h = host(u); const p = x.pathname.split('/').filter(Boolean)
  if (h === 'clips.twitch.tv' && p[0]) return { clip: p[0] }
  if (h === 'player.twitch.tv') { if (x.searchParams.get('channel')) return { login: x.searchParams.get('channel').toLowerCase() }; if (x.searchParams.get('video')) return { vod: x.searchParams.get('video').replace(/^v/, '') } }
  if (h !== 'twitch.tv') return null
  if (p[0] === 'videos' && p[1]) return { vod: p[1] }
  if (p[1] === 'clip' && p[2]) return { clip: p[2] }
  if (p[1] === 'v' && p[2]) return { vod: p[2] }
  if (p[0] && !RESERVED_TWITCH.has(p[0])) return { login: p[0].toLowerCase() }
  return null
}
async function twitch(u) {
  const t = twitchTarget(u); if (!t) throw new Error('not a Twitch channel, video or clip link')
  const params = '{platform:"web",playerBackend:"mediaplayer",playerType:"site"}'
  if (t.clip) {
    const j = await twitchGql({ query: `query{clip(slug:${JSON.stringify(t.clip)}){title playbackAccessToken(params:${params}){value signature} videoQualities{quality sourceURL}}}` })
    const c = j.data && j.data.clip; if (!c || !c.videoQualities || !c.videoQualities.length) throw new Error('Twitch clip not found')
    const q = [...c.videoQualities].sort((a, b) => Math.abs(+a.quality - 480) - Math.abs(+b.quality - 480))[0]
    return { type: 'mp4', url: `${q.sourceURL}?sig=${c.playbackAccessToken.signature}&token=${encodeURIComponent(c.playbackAccessToken.value)}`, via: 'Twitch clip', title: c.title }
  }
  const rand = Math.floor(Math.random() * 1e7)
  if (t.vod) {
    const j = await twitchGql({ query: `query{videoPlaybackAccessToken(id:${JSON.stringify(t.vod)},params:${params}){value signature} video(id:${JSON.stringify(t.vod)}){title}}` })
    const tok = j.data && j.data.videoPlaybackAccessToken; if (!tok) throw new Error('Twitch video not found or subscriber-only')
    return { type: 'hls', url: `https://usher.ttvnw.net/vod/${t.vod}.m3u8?sig=${tok.signature}&token=${encodeURIComponent(tok.value)}&allow_source=true&p=${rand}`, via: 'Twitch VOD', title: j.data.video && j.data.video.title }
  }
  const j = await twitchGql({ query: `query{streamPlaybackAccessToken(channelName:${JSON.stringify(t.login)},params:${params}){value signature} user(login:${JSON.stringify(t.login)}){stream{title viewersCount}}}` })
  const tok = j.data && j.data.streamPlaybackAccessToken; const st = j.data && j.data.user && j.data.user.stream
  if (!j.data || !j.data.user) throw new Error(`Twitch channel “${t.login}” does not exist`)
  if (!st) throw new Error(`Twitch channel “${t.login}” is offline right now`)
  if (!tok) throw new Error('Twitch did not issue a playback token')
  const url = `https://usher.ttvnw.net/api/channel/hls/${t.login}.m3u8?sig=${tok.signature}&token=${encodeURIComponent(tok.value)}&allow_source=true&fast_bread=true&p=${rand}`
  if (!(await isPlayable(url, 'hls'))) throw new Error('Twitch refused the stream from the server (geo/ads restriction)')
  return { type: 'hls', url, via: 'Twitch live', title: st.title, isLive: true }
}

// ---------- Vimeo ----------
async function vimeo(u) {
  const m = u.match(/vimeo\.com\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/|)(\d{5,})(?:\/([0-9a-f]{6,}))?/i); if (!m) throw new Error('not a Vimeo video link')
  const { r, text } = await getText(`https://player.vimeo.com/video/${m[1]}/config${m[2] ? '?h=' + m[2] : ''}`, { headers: { referer: 'https://vimeo.com/' } })
  if (!r.ok) throw new Error(r.status === 403 ? 'Vimeo video is private or embed-restricted' : 'Vimeo config HTTP ' + r.status)
  const d = JSON.parse(text); const f = (d.request && d.request.files) || {}
  // Vimeo's HLS uses keys/CDN tokens bound to its own player (keyLoadError through a proxy), so only progressive MP4 is used;
  // otherwise the caller falls back to the official embed + “Analyze this tab”.
  const h = null; if (h && h.cdns) { const c = h.cdns.fastly_skyfire || h.cdns[h.default_cdn] || Object.values(h.cdns)[0]; if (c) return { type: 'hls', url: c.avc_url || c.url, via: 'Vimeo', title: d.video && d.video.title, isLive: !!(d.video && d.video.live_event) } }
  const p = (f.progressive || []).sort((a, b) => Math.abs(a.height - 480) - Math.abs(b.height - 480))[0]
  if (p) return { type: 'mp4', url: p.url, via: 'Vimeo', title: d.video && d.video.title }
  throw new Error('Vimeo serves this video only to its own player (protected HLS)')
}

// ---------- Dailymotion ----------
async function dailymotion(u) {
  const m = u.match(/(?:dailymotion\.com\/(?:video|embed\/video)\/|dai\.ly\/)([a-z0-9]+)/i); if (!m) throw new Error('not a Dailymotion video link')
  const { text } = await getText(`https://www.dailymotion.com/player/metadata/video/${m[1]}`)
  const d = JSON.parse(text); if (d.error) throw new Error('Dailymotion: ' + (d.error.title || d.error.message || 'unavailable'))
  const url = d.qualities && d.qualities.auto && d.qualities.auto[0] && d.qualities.auto[0].url
  if (!url) throw new Error('Dailymotion returned no stream')
  // Dailymotion's CDN director answers the server but refuses the proxied player (403), so use the official embed + tab capture.
  throw new Error('Dailymotion only serves this stream to its own player (signed CDN)')
  return { type: 'hls', url, via: 'Dailymotion', title: d.title, isLive: !!d.is_live }
}

// ---------- Generic web page (webcam pages, news live pages, any page with a <video>) ----------
const decode = (s) => s.replace(/\\u0026/gi, '&').replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&quot;/g, '"')
function attr(tag, name) { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null }
function extract(html, base) {
  const raw = html; html = raw.replace(/\\\//g, '/').replace(/\\u002F/gi, '/').replace(/\\u0026/gi, '&')
  const out = []; const seen = new Set()
  const add = (raw, how) => { if (!raw) return; let u; try { u = new URL(decode(raw.trim()), base).toString() } catch { return } if (seen.has(u) || !/^https?:/.test(u)) return; seen.add(u)
    const kind = /\.m3u8(\?|$|#)|\/manifest\/hls|format=m3u8/i.test(u) ? 'hls' : /\.(mp4|webm|m4v|mov|ogv)(\?|$|#)/i.test(u) ? 'mp4' : /\.(mjpe?g|cgi)(\?|$)|mjpg|video\.cgi|faststream|nphMotionJpeg/i.test(u) ? 'mjpeg' : 'page'
    out.push({ url: u, kind, how }) }
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const p = (attr(m[0], 'property') || attr(m[0], 'name') || '').toLowerCase(); if (/^(og:video(:secure_url|:url)?|twitter:player:stream|og:video:iframe|twitter:player)$/.test(p)) add(attr(m[0], 'content'), p) }
  for (const m of html.matchAll(/<(video|source)\b[^>]*>/gi)) { add(attr(m[0], 'src'), '<' + m[1].toLowerCase() + '>'); add(attr(m[0], 'data-src'), '<' + m[1].toLowerCase() + '>') }
  for (const m of html.matchAll(/"(?:contentUrl|embedUrl|hlsUrl|hls_url|streamUrl|stream_url|videoUrl|video_url|file|src|source|url)"\s*:\s*"([^"]+\.(?:m3u8|mp4|webm)[^"]*)"/gi)) add(m[1], 'JSON')
  for (const m of html.matchAll(/https?:(?:\\?\/){2}[^"'\s<>()\\]+?\.(?:m3u8|mp4|webm)(?:\?[^"'\s<>()]*)?/gi)) add(m[0], 'URL in page')
  for (const m of html.matchAll(/["'](\/?[\w\-./]+\.m3u8(?:\?[^"'\s]*)?)["']/gi)) add(m[1], 'relative .m3u8')
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) { const s = attr(m[0], 'src') || ''; if (/mjpe?g|\.cgi|faststream|video\?/i.test(s)) add(s, '<img> MJPEG') }
  for (const m of html.matchAll(/<iframe\b[^>]*>/gi)) add(attr(m[0], 'src') || attr(m[0], 'data-src'), '<iframe>')
  const rank = { hls: 0, mp4: 1, mjpeg: 2, page: 3 }; return out.sort((a, b) => rank[a.kind] - rank[b.kind])
}
function frameable(r) {
  const xfo = (r.headers.get('x-frame-options') || '').toLowerCase(); const csp = (r.headers.get('content-security-policy') || '').toLowerCase()
  if (/deny|sameorigin/.test(xfo)) return false
  const fa = csp.match(/frame-ancestors([^;]*)/); if (fa && !/\*/.test(fa[1])) return false
  return true
}
async function skyline(u) {
  const { text } = await getText(u); const m = text.match(/source\s*:\s*['"]livee\.m3u8\?a=([a-z0-9]+)['"]/i) || text.match(/live(?:e)?\.m3u8\?a=([a-z0-9]+)/i)
  if (!m) throw new Error('SkylineWebcams page has no live stream right now')
  const title = (text.match(/<title>([^<]*)/i) || [])[1]
  return { type: 'hls', url: `https://hd-auth.skylinewebcams.com/live.m3u8?a=${m[1]}`, via: 'SkylineWebcams', title, isLive: true }
}
module.exports = { BROWSER_UA, host, getText, isPlayable, twitch, vimeo, dailymotion, skyline, extract, frameable }
