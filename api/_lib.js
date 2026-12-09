// Shared helpers for the Video / Live link functions (no external dependencies).
const crypto = require('node:crypto')
const SECRET = process.env.SCA_PROXY_SECRET || ''
const TTL = 6 * 3600 * 1000
const YT_HOSTS = /(^|\.)(googlevideo\.com|youtube\.com|ytimg\.com|youtu\.be)$/i

function sign(u, exp) { return crypto.createHmac('sha256', SECRET || 'unset').update(u + '|' + exp).digest('base64url').slice(0, 32) }
function proxyUrl(u) { const e = Date.now() + TTL; return `/api/proxy?u=${encodeURIComponent(u)}&e=${e}&s=${sign(u, e)}` }
function verify(u, e, s) {
  if (!u || !e || !s || +e < Date.now()) return false
  let host = ''; try { host = new URL(u).hostname } catch { return false }
  // Without a configured secret only YouTube media hosts can be proxied.
  if (!SECRET && !YT_HOSTS.test(host)) return false
  const good = sign(u, e); return good.length === s.length && crypto.timingSafeEqual(Buffer.from(good), Buffer.from(s))
}
/** Reject non-http(s) and private/loopback targets (basic SSRF guard). */
function publicHttpUrl(raw) {
  let u; try { u = new URL(raw) } catch { return null }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h === '::1' || /^f[cd]/.test(h) || /^fe80/.test(h) || h === 'metadata.google.internal') return null
  return u
}
/** DNS-level SSRF guard: the host name must not resolve to a private / loopback / link-local address (e.g. 127.0.0.1.nip.io). */
const dns = require('node:dns').promises
const PRIV4 = /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/
async function assertPublicHost(raw) {
  const u = publicHttpUrl(raw); if (!u) throw new Error('only public http(s) links are allowed')
  const h = u.hostname.replace(/^\[|\]$/g, '')
  let addrs; try { addrs = await dns.lookup(h, { all: true }) } catch { throw new Error('the link’s server name could not be found') }
  for (const a of addrs) { const ip = a.address.toLowerCase(); if (PRIV4.test(ip) || ip === '::1' || ip === '::' || /^f[cd]/.test(ip) || /^fe80/.test(ip) || /^::ffff:(127|10|192\.168|169\.254)\./.test(ip)) throw new Error('the link points to a private network address') }
  return u
}
function cors(res) { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Range'); res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges') }
function json(res, code, obj) { cors(res); res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)) }
module.exports = { sign, proxyUrl, verify, publicHttpUrl, assertPublicHost, cors, json, YT_HOSTS }
