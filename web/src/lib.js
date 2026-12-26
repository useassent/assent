import { MARK_D } from '../../server/mark.js';
export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const short = (a, n = 4) => (a ? a.slice(0, n + 2) + '…' + a.slice(-n) : '');
export const usd = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 }), num = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 6 });
export const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export async function api(p, { method = 'GET', body } = {}) {
  let r; try { r = await fetch(p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error('No connection. Nothing was changed.'); }
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error?.message || 'Something went wrong.'), { status: r.status, code: j.error?.code }); return j;
}
export const post = (p, body = {}) => api(p, { method: 'POST', body });
let C; export const cfg = () => C, loadCfg = async () => (C = await api('/api/config'));
let tt; export function toast(m, bad) { let e = $('#toast'); if (!e) { e = document.createElement('div'); e.id = 'toast'; e.setAttribute('role', 'status'); document.body.append(e); } e.textContent = m; e.className = 'on' + (bad ? ' bad' : ''); clearTimeout(tt); tt = setTimeout(() => (e.className = ''), 4200); }
export function dialog(html, cls = '') { const d = document.createElement('dialog'); d.className = cls; d.dataset.lenisPrevent = ''; d.innerHTML = `<button class="x" aria-label="Close">×</button>${html}`; document.body.append(d); $('.x', d).onclick = () => d.close(); d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); d.addEventListener('close', () => d.remove()); d.showModal(); return d; }
export async function copy(t, b) { try { await navigator.clipboard.writeText(t); if (b) { const o = b.textContent; b.textContent = 'Copied'; setTimeout(() => (b.textContent = o), 1400); } else toast('Copied'); } catch { toast('Copying is blocked here. Select the text instead.', true); } }
export const store = { get: (k) => { try { return JSON.parse(localStorage.getItem('assent:' + k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('assent:' + k) : localStorage.setItem('assent:' + k, JSON.stringify(v)); } catch {} } };
export const MARK = `<svg class="mk" viewBox="-24 -24 48 48" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${MARK_D}"/></svg>`;
export const ARROW = '<i class="ar"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6.4 4.6 9.8 8l-3.4 3.4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></i>';
