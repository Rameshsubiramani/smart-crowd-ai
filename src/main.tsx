import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import './index.css'
import App from './App'
import { loadState } from './lib/store'

function render() { createRoot(document.getElementById('root')!).render(<StrictMode><HashRouter><App /></HashRouter></StrictMode>) }
function escapeHtml(s: string) { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' } as Record<string, string>)[c]) }
function showStartupError(err: unknown) {
  const root = document.getElementById('root'); if (!root || root.childElementCount) return
  const detail = escapeHtml(String((err as Error)?.message || err || 'unknown error')).slice(0, 300)
  root.innerHTML = `<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1630;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px"><div style="max-width:460px;text-align:center">
    <h1 style="font-size:22px;margin:0 0 8px">SMART CROWD AI</h1><p style="margin:0 0 16px">The app could not start in this browser.</p>
    <p style="font-size:13px;color:#94a3b8;word-break:break-word">${detail}</p>
    <div style="display:flex;gap:10px;justify-content:center;margin-top:18px"><button id="sca-retry" style="padding:10px 16px;border-radius:10px;border:0;background:#2563eb;color:#fff;font-weight:600">Reload</button>
    <button id="sca-reset" style="padding:10px 16px;border-radius:10px;border:1px solid #475569;background:transparent;color:#e2e8f0;font-weight:600">Reset saved data &amp; reload</button></div></div></div>`
  document.getElementById('sca-retry')!.onclick = () => location.reload()
  document.getElementById('sca-reset')!.onclick = () => { try { localStorage.removeItem('sca-state-v1'); localStorage.removeItem('sca-session') } catch { /* */ } location.reload() }
}
window.addEventListener('error', (e) => showStartupError(e.error || e.message))
window.addEventListener('unhandledrejection', (e) => showStartupError(e.reason))
// Render even if loading saved data stalls (slow/blocked IndexedDB), with a hard stop that shows a recovery screen instead of a blank page.
const guard = setTimeout(() => showStartupError('Startup is taking too long – the browser storage may be blocked or slow.'), 12000)
Promise.resolve().then(() => loadState()).then(() => { clearTimeout(guard); render() }).catch((e) => {
  console.error('Startup failed, retrying with fresh saved data', e)
  try { localStorage.removeItem('sca-state-v1'); localStorage.removeItem('sca-session') } catch { /* */ }
  Promise.resolve().then(() => loadState()).then(() => { clearTimeout(guard); render() }).catch((e2) => { clearTimeout(guard); showStartupError(e2) })
})
