import fs from 'node:fs';
import path from 'node:path';
import { one, all, run, getSetting, setSetting, audit, DATA_DIR } from './db.js';
import { sha, token, fail, cookies, setCookie, limit, ip, json, isAddr, hashPassword, checkPassword } from './util.js';
import { releases, enclaveState, enclave } from './receipt.js';
import { rpc } from './chain.js';
import { lastReading } from './watch.js';
import * as Pay from './pay.js';

const FILE = path.join(DATA_DIR, 'admin.json'), sessions = new Map(), AGE = 12 * 3600;
const stored = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).hash; } catch { return ''; } };
export function initAdmin() {
  if (process.env.ADMIN_PASSWORD || stored()) return;
  const p = token(9);
  fs.writeFileSync(FILE, JSON.stringify({ hash: hashPassword(p) }), { mode: 0o600 });
  console.log(`\n  Admin password (shown once): ${p}\n`);
}
const good = (p) => (process.env.ADMIN_PASSWORD ? sha(p) === sha(process.env.ADMIN_PASSWORD) : checkPassword(p, stored()));
const isAdmin = (req) => { const t = cookies(req).assent_admin, e = t && sessions.get(sha(t)); return !!e && e > Date.now(); };

export const SITE = { ca: '', ticker: 'ASSENT', x: 'https://x.com/assentxyz', github: 'https://github.com/useassent/assent', telegram: '', email: '', buyUrl: '', chartUrl: '', tokenNote: '', banner: '', bannerUrl: '' };
const LINKS = ['x', 'github', 'telegram', 'buyUrl', 'chartUrl', 'bannerUrl'];
export const site = () => ({ ...SITE, ...getSetting('site', {}) });
/** Accepts a full https link, or a bare handle for X and GitHub. */
function link(k, v) {
  if (!v) return '';
  if (k === 'x' && /^@?\w{1,15}$/.test(v)) return 'https://x.com/' + v.replace('@', '');
  if (k === 'github' && /^@?[\w-]{1,39}$/.test(v)) return 'https://github.com/' + v.replace('@', '');
  try { const u = new URL(/^https?:/.test(v) ? v : 'https://' + v); if (u.protocol === 'https:' && u.hostname.includes('.')) return u.href; } catch {}
  return fail(400, 'bad_url', 'Tautan harus lengkap dan diawali https://');
}
const publicPay = () => { const c = Pay.conf(); return { payTo: c.payTo, hasKey: !!c.key, price: c.price, free: c.free, open: Pay.open(c) }; };

export function adminRoutes(route) {
  const g = (m, p, fn) => route(m, '/api/admin' + p, async (c) => { if (!isAdmin(c.req)) fail(401, 'login', 'Silakan masuk dulu.'); return fn(c); });
  const n = (s, ...a) => one(s, ...a).n;
  route('POST', '/api/admin/login', async ({ req, res }) => {
    limit('adm:' + ip(req), 8, 600000);
    const { password } = await json(req);
    if (typeof password !== 'string' || !good(password)) { audit('login gagal', ip(req)); fail(401, 'bad_password', 'Kata sandi salah.'); }
    const t = token(); sessions.set(sha(t), Date.now() + AGE * 1000); setCookie(req, res, 'assent_admin', t, AGE); audit('login', ip(req));
    return { ok: true };
  });
  g('POST', '/logout', ({ req, res }) => { sessions.delete(sha(cookies(req).assent_admin)); setCookie(req, res, 'assent_admin', '', 0); return { ok: true }; });
  g('POST', '/password', async ({ req }) => {
    if (process.env.ADMIN_PASSWORD) fail(400, 'env', 'Kata sandi diatur lewat ADMIN_PASSWORD di server.');
    const { current, next } = await json(req);
    if (!good(String(current))) fail(401, 'bad_password', 'Kata sandi lama salah.');
    if (String(next).length < 10) fail(400, 'short', 'Minimal 10 karakter.');
    fs.writeFileSync(FILE, JSON.stringify({ hash: hashPassword(String(next)) }), { mode: 0o600 });
    const me = sha(cookies(req).assent_admin); for (const k of sessions.keys()) if (k !== me) sessions.delete(k);
    audit('kata sandi diganti'); return { ok: true };
  });
  g('GET', '/overview', async () => {
    const d = Date.now() - 864e5; let block = null; const t = Date.now();
    try { block = Number(await rpc().getBlockNumber({ cacheTime: 0 })); } catch {}
    await enclave().catch(() => {});
    const today = new Date().setUTCHours(0, 0, 0, 0);
    return {
      accounts: n('SELECT count(*) n FROM accounts'), agents: n('SELECT count(*) n FROM agents WHERE revoked IS NULL'), mandates: n('SELECT count(*) n FROM mandates WHERE stopped IS NULL'),
      asks: n('SELECT count(*) n FROM asks'), day: n('SELECT count(*) n FROM asks WHERE created>?', d), dissents: n("SELECT count(*) n FROM asks WHERE answer='dissent'"),
      paid: n("SELECT count(*) n FROM payments WHERE status='paid'"), usdg: n("SELECT coalesce(sum(CAST(value AS REAL)),0)/1e6 n FROM payments WHERE status='paid'"), actions: n("SELECT count(*) n FROM actions WHERE kind<>'deposit'"),
      days: Array.from({ length: 14 }, (_, i) => { const s = today - (13 - i) * 864e5; return { day: new Date(s).toISOString().slice(5, 10), assent: n("SELECT count(*) n FROM asks WHERE answer='assent' AND created>=? AND created<?", s, s + 864e5), dissent: n("SELECT count(*) n FROM asks WHERE answer='dissent' AND created>=? AND created<?", s, s + 864e5) }; }),
      chain: { block, ms: Date.now() - t, cursor: getSetting('cursor', null), reading: lastReading() }, enclave: enclaveState(),
    };
  });
  g('GET', '/settings', () => ({ site: site(), pay: publicPay(), releases: releases(), seen: getSetting('seen_release', null), enclave: enclaveState() }));
  g('PUT', '/site', async ({ req }) => {
    const b = await json(req), s = site();
    for (const k of Object.keys(SITE)) if (b[k] !== undefined) { const v = String(b[k]).trim().slice(0, 400); s[k] = LINKS.includes(k) ? link(k, v) : v; }
    if (s.ca && !isAddr(s.ca)) fail(400, 'bad_ca', 'CA harus alamat 0x yang lengkap (42 karakter).');
    if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) fail(400, 'bad_email', 'Email tidak valid.');
    s.ticker = s.ticker.replace(/^\$/, '').toUpperCase().slice(0, 12) || SITE.ticker;
    setSetting('site', s); audit('situs diubah', JSON.stringify(b)); return s;
  });
  g('PUT', '/pay', async ({ req }) => {
    const b = await json(req), c = Pay.conf();
    const next = { payTo: String(b.payTo || '').trim(), key: b.key ? String(b.key).trim().slice(0, 300) : b.clearKey ? '' : c.key, price: Number(b.price), free: Math.round(Number(b.free)) };
    if (next.payTo && !isAddr(next.payTo)) fail(400, 'wallet', 'Alamat penerima tidak valid.');
    if (!(next.price >= 0.001 && next.price <= 100)) fail(400, 'price', 'Harga antara 0,001 dan 100 USDG.');
    if (!(next.free >= 0 && next.free <= 100000)) fail(400, 'free', 'Ask gratis antara 0 dan 100000.');
    setSetting('pay', next); audit('pembayaran diubah', JSON.stringify({ ...next, key: next.key ? '(terisi)' : '' })); return publicPay();
  });
  g('POST', '/releases', async ({ req }) => {
    const { hash, note } = await json(req);
    if (!/^[0-9a-f]{64}$/.test(hash)) fail(400, 'hash', 'Hash rilis harus 64 karakter hex.');
    if (!releases().some((r) => r.hash === hash)) { setSetting('releases', [...releases(), { hash, note: String(note || '').slice(0, 200), ts: Date.now() }]); audit('rilis diterima', hash); }
    if (getSetting('seen_release') === hash) setSetting('seen_release', null);
    return { releases: releases() };
  });
  g('POST', '/releases/remove', async ({ req }) => { const { hash } = await json(req); setSetting('releases', releases().filter((r) => r.hash !== hash)); audit('rilis dicabut', hash); return { releases: releases() }; });
  g('GET', '/accounts', ({ url }) => all('SELECT a.*, (SELECT count(*) FROM mandates m WHERE m.account=a.id AND m.stopped IS NULL) mandates, (SELECT count(*) FROM asks q JOIN mandates m ON m.id=q.mandate WHERE m.account=a.id) asks FROM accounts a WHERE wallet LIKE ? ORDER BY id DESC LIMIT 200', `%${(url.searchParams.get('q') || '').toLowerCase().replace(/[%_]/g, '')}%`));
  g('POST', '/accounts', async ({ req }) => {
    const { id, bonus, suspended } = await json(req);
    if (!one('SELECT 1 FROM accounts WHERE id=?', Number(id))) fail(404, 'account', 'Akun tidak ada.');
    if (bonus !== undefined) { const b = Math.round(Number(bonus)); if (!(b >= 0 && b <= 100000)) fail(400, 'bonus', 'Bonus antara 0 dan 100000.'); run('UPDATE accounts SET bonus=? WHERE id=?', b, Number(id)); audit('bonus ask', `${id}: ${b}`); }
    if (suspended !== undefined) { run('UPDATE accounts SET suspended=? WHERE id=?', suspended ? 1 : 0, Number(id)); audit(suspended ? 'akun dibekukan' : 'akun dibuka', id); }
    return { ok: true };
  });
  g('GET', '/audit', () => all('SELECT * FROM audit ORDER BY id DESC LIMIT 200'));
}
