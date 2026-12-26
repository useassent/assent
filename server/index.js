import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { one, all, run, tx, account } from './db.js';
import { HttpError, fail, sha, token, cookies, setCookie, limit, ip, json, isAddr, secure } from './util.js';
import { rpc, STOCKS, CHAIN_ID, EXPLORER, passportWallet } from './chain.js';
import { ask, rate, readLimits, view } from './asks.js';
import { tick, startWatch, standing, lastReading, LEVELS } from './watch.js';
import { enclaveState, enclave } from './receipt.js';
import { adminRoutes, initAdmin, site } from './admin.js';
import { demo } from './demo.js';
import { llms, example, badge } from './texts.js';
import * as Pay from './pay.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), DIST = path.join(ROOT, 'web/dist');
const PORT = Number(process.env.PORT || 5600);
export const ORIGIN = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const routes = [];
const route = (m, p, fn) => routes.push({ m, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

/* ---------- who is asking ---------- */
const who = (req) => { const t = cookies(req).assent_session, s = t && one('SELECT account FROM sessions WHERE hash=? AND expires>?', sha(t), Date.now()); return s ? one('SELECT * FROM accounts WHERE id=?', s.account) : null; };
const me = (req) => { limit('app:' + ip(req), 240, 60000); const a = who(req); if (!a) fail(401, 'sign_in', 'Sign in with your wallet first.'); if (a.suspended) fail(403, 'suspended', 'This account is suspended.'); return a; };
const wal = (w) => (isAddr(w) ? w.toLowerCase() : fail(400, 'bad_wallet', 'That is not a full 0x wallet address.'));
// Works for plain keys and for smart wallets (ERC-1271), which answer on chain.
const signed = (address, message, signature) => (/^0x([0-9a-f]{2})+$/i.test(signature) && signature.length < 20000 ? rpc().verifyMessage({ address, message, signature }).catch(() => false) : false);
const nonces = new Map();
const hold = (o) => { for (const [k, v] of nonces) if (v.exp < Date.now()) nonces.delete(k); const n = token(12); nonces.set(n, { ...o, exp: Date.now() + 900000 }); return n; };
const take = (n, type) => { const v = nonces.get(n); if (!v || v.type !== type || v.exp < Date.now()) fail(400, 'expired', 'That request expired. Start again.'); return v; };

route('POST', '/api/auth/nonce', async ({ req }) => {
  limit('nonce:' + ip(req), 30, 60000);
  const wallet = wal((await json(req)).wallet), n = hold({ type: 'login', wallet });
  const message = `Sign in to Assent\n\nSite: ${ORIGIN}\nWallet: ${wallet}\nNonce: ${n}\n\nThis is not a transaction and costs nothing.`;
  nonces.get(n).message = message;
  return { nonce: n, message };
});
route('POST', '/api/auth/verify', async ({ req, res }) => {
  limit('verify:' + ip(req), 30, 60000);
  const { nonce, signature } = await json(req), v = take(nonce, 'login'); nonces.delete(nonce);
  if (!(await signed(v.wallet, v.message, signature))) fail(401, 'bad_signature', 'The signature does not match this wallet.');
  const a = account(v.wallet), t = token();
  run('DELETE FROM sessions WHERE expires<?', Date.now());
  run('INSERT INTO sessions VALUES(?,?,?)', sha(t), a.id, Date.now() + 7 * 864e5);
  setCookie(req, res, 'assent_session', t, 7 * 86400);
  return { wallet: a.wallet };
});
route('POST', '/api/auth/logout', ({ req, res }) => { const t = cookies(req).assent_session; if (t) run('DELETE FROM sessions WHERE hash=?', sha(t)); setCookie(req, res, 'assent_session', '', 0); return { ok: true }; });

/* ---------- public ---------- */
const freeLeft = (a) => Math.max(0, Pay.conf().free + a.bonus - a.free_used);
route('GET', '/api/config', ({ req }) => {
  const a = who(req), c = Pay.conf();
  return { site: site(), origin: ORIGIN, chainId: CHAIN_ID, explorer: EXPLORER, me: a && { wallet: a.wallet, freeLeft: freeLeft(a) }, pay: { open: Pay.open(c), price: c.price, free: c.free }, stocks: STOCKS.map((s) => ({ symbol: s.symbol, name: s.name })), enclave: enclaveState(), reading: lastReading(), levels: LEVELS };
});
route('GET', '/api/demo', () => demo());

/* ---------- the owner's side ---------- */
const mine = (req, id) => { const a = me(req), m = one('SELECT * FROM mandates WHERE id=? AND account=?', id, a.id); return m || fail(404, 'not_found', 'There is no such mandate on this account.'); };
const brief = (m) => { const s = standing(m); return { id: m.id, agent: m.agent, agentName: one('SELECT name FROM agents WHERE id=?', m.agent)?.name, wallet: m.wallet, created: m.created, stopped: m.stopped, level: s.level, counts: s.counts, total: s.total, kinds: Object.keys(JSON.parse(m.limits)) }; };
const actionRow = (a) => ({ id: a.id, hash: a.hash.startsWith('0x') ? a.hash : null, kind: a.kind, data: JSON.parse(a.data), usd: a.usd, ts: a.ts, label: a.label || 'waiting', ask: a.ask });
function full(m, isPublic = false) {
  const s = standing(m), asks = all('SELECT * FROM asks WHERE mandate=? ORDER BY created DESC LIMIT 100', m.id);
  const out = { ...brief(m), standing: s, passport: m.passport, limits: JSON.parse(m.limits), actions: all("SELECT * FROM actions WHERE mandate=? AND kind<>'deposit' ORDER BY ts DESC, id DESC LIMIT 100", m.id).map(actionRow), askCount: one("SELECT count(*) n, sum(answer='dissent') dissents FROM asks WHERE mandate=?", m.id), reading: lastReading() };
  if (isPublic) return { ...out, id: undefined, agent: undefined, actions: out.actions.map((a) => ({ ...a, ask: undefined })) };
  return { ...out, share: m.share, asks: asks.map((q) => ({ ...view(q), kind: q.kind, action: JSON.parse(q.action), reason: q.reason, created: q.created, used: !!q.used })) };
}
route('GET', '/api/me', ({ req }) => {
  const a = me(req);
  return { wallet: a.wallet, freeLeft: freeLeft(a), agents: all('SELECT id,name,key_hint,created FROM agents WHERE account=? AND revoked IS NULL ORDER BY created DESC', a.id), mandates: all('SELECT * FROM mandates WHERE account=? ORDER BY stopped IS NOT NULL, created DESC', a.id).map(brief) };
});
const newKey = () => { const k = 'assent_' + token(24); return [k, sha(k), k.slice(0, 8) + '…' + k.slice(-4)]; };
route('POST', '/api/agents', async ({ req }) => {
  const a = me(req), name = String((await json(req)).name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!name) fail(400, 'name', 'Give the agent a name.');
  if (one('SELECT count(*) n FROM agents WHERE account=? AND revoked IS NULL', a.id).n >= 20) fail(400, 'too_many', 'An account can hold 20 agents.');
  const id = 'agt_' + token(6), [key, hash, hint] = newKey();
  run('INSERT INTO agents(id,account,name,key_hash,key_hint,created) VALUES(?,?,?,?,?,?)', id, a.id, name, hash, hint, Date.now());
  return { id, name, key };
});
const agentOf = (req, id) => { const a = me(req); return one('SELECT * FROM agents WHERE id=? AND account=? AND revoked IS NULL', id, a.id) || fail(404, 'not_found', 'There is no such agent on this account.'); };
route('POST', '/api/agents/:id/key', ({ req, p }) => { const g = agentOf(req, p.id), [key, hash, hint] = newKey(); run('UPDATE agents SET key_hash=?, key_hint=? WHERE id=?', hash, hint, g.id); return { key }; });
route('POST', '/api/agents/:id/revoke', ({ req, p }) => {
  const g = agentOf(req, p.id);
  if (one('SELECT 1 FROM mandates WHERE agent=? AND stopped IS NULL', g.id)) fail(409, 'in_use', 'Stop this agent\'s mandates first.');
  run('UPDATE agents SET revoked=?, key_hash=NULL WHERE id=?', Date.now(), g.id); return { ok: true };
});

route('POST', '/api/mandates/prepare', async ({ req }) => {
  const b = await json(req, 60000), g = agentOf(req, b.agent), wallet = wal(b.wallet), limits = readLimits(b.limits);
  if (one('SELECT 1 FROM mandates WHERE wallet=? AND stopped IS NULL', wallet)) fail(409, 'guarded', 'This wallet already has an active mandate. Stop it before starting a new one.');
  const n = hold({ type: 'mandate', wallet, limits, agent: g.id, account: g.account });
  const message = `Start an Assent mandate\n\nSite: ${ORIGIN}\nAgent wallet: ${wallet}\nAgent: ${g.name}\nLimits: sha256 ${sha(JSON.stringify(limits))}\nNonce: ${n}\n\nThis proves the wallet is yours. It is not a transaction, and it gives Assent no access to your money.`;
  nonces.get(n).message = message;
  return { nonce: n, message, limits };
});
route('POST', '/api/mandates', async ({ req }) => {
  const a = me(req), { nonce, signature } = await json(req), v = take(nonce, 'mandate');
  if (v.account !== a.id) fail(403, 'not_yours', 'That request belongs to another account.');
  if (!(await signed(v.wallet, v.message, String(signature || '').trim()))) fail(401, 'bad_signature', 'The signature does not come from the agent wallet.');
  const c = rpc(), head = Number(await c.getBlockNumber({ cacheTime: 0 })) - 2;
  const [count, code] = await Promise.all([c.getTransactionCount({ address: v.wallet, blockNumber: BigInt(head) }), c.getCode({ address: v.wallet })]);
  // A delegated plain key (EIP-7702) still counts its own transactions; a contract wallet does not.
  const contract = code && code !== '0x' && !code.startsWith('0xef0100') ? 1 : 0, id = 'mdt_' + token(9);
  if (one('SELECT 1 FROM mandates WHERE wallet=? AND stopped IS NULL', v.wallet)) fail(409, 'guarded', 'This wallet already has an active mandate.');
  nonces.delete(nonce);
  run('INSERT INTO mandates(id,account,agent,wallet,contract,limits,created,start_block,nonce,nonce_block) VALUES(?,?,?,?,?,?,?,?,?,?)', id, a.id, v.agent, v.wallet, contract, JSON.stringify(v.limits), Date.now(), head, count, head);
  return { id };
});
route('GET', '/api/mandates/:id', ({ req, p }) => full(mine(req, p.id)));
route('POST', '/api/mandates/:id/stop', async ({ req, p }) => { const m = mine(req, p.id); if (!m.stopped) { await tick().catch(() => {}); run('UPDATE mandates SET stopped=? WHERE id=?', Date.now(), m.id); } return { ok: true }; });
route('POST', '/api/mandates/:id/share', async ({ req, p }) => { const m = mine(req, p.id), { on } = await json(req), share = on ? m.share || token(8) : null; run('UPDATE mandates SET share=? WHERE id=?', share, m.id); return { share }; });
route('POST', '/api/mandates/:id/passport', async ({ req, p }) => {
  const m = mine(req, p.id), { number } = await json(req);
  if (number == null || number === '') { run('UPDATE mandates SET passport=NULL, passport_ok=NULL WHERE id=?', m.id); return { passport: null }; }
  if (!/^\d{1,18}$/.test(String(number))) fail(400, 'number', 'The agent number is a whole number.');
  const w = await passportWallet(String(number));
  if (w !== m.wallet) fail(400, 'not_this_wallet', w ? 'That agent number names another wallet.' : 'There is no such agent number in the registry.');
  run('UPDATE mandates SET passport=?, passport_ok=? WHERE id=?', String(number), Date.now(), m.id);
  return { passport: String(number) };
});
route('POST', '/api/me/delete', async ({ req, res }) => {
  const a = me(req), { confirm } = await json(req);
  if (confirm !== 'delete') fail(400, 'confirm', 'Type delete to confirm.');
  tx(() => { run('DELETE FROM payments WHERE status=\'paid\' AND mandate IN (SELECT id FROM mandates WHERE account=?)', a.id); run('DELETE FROM asks WHERE mandate IN (SELECT id FROM mandates WHERE account=?)', a.id); run('DELETE FROM mandates WHERE account=?', a.id); run('DELETE FROM agents WHERE account=?', a.id); run('DELETE FROM sessions WHERE account=?', a.id);
    // The wallet stays only as "free asks used", so deleting is not a way to get more of them.
    if (a.free_used) run('UPDATE accounts SET bonus=0 WHERE id=?', a.id); else run('DELETE FROM accounts WHERE id=?', a.id); });
  setCookie(req, res, 'assent_session', '', 0);
  return { ok: true };
});

/* ---------- public records ---------- */
const shared = (s) => (/^[0-9a-f]{16}$/.test(s) && one('SELECT * FROM mandates WHERE share=?', s)) || fail(404, 'not_found', 'This record is not shared, or no longer is.');
route('GET', '/api/record/:share', ({ req, p }) => { limit('rec:' + ip(req), 120, 60000); return full(shared(p.share), true); });

/* ---------- the agent's side ---------- */
const byKey = (req, id) => {
  const k = /^Bearer (assent_[0-9a-f]{48})$/.exec(req.headers.authorization || '')?.[1];
  if (!k) { limit('badkey:' + ip(req), 60, 60000); fail(401, 'unauthorized', 'Send the agent key as "Authorization: Bearer assent_…".'); }
  const g = one('SELECT g.*, a.suspended FROM agents g JOIN accounts a ON a.id=g.account WHERE key_hash=?', sha(k));
  if (!g) { limit('badkey:' + ip(req), 60, 60000); fail(401, 'unauthorized', 'This agent key is not known. It may have been replaced.'); }
  if (g.suspended) fail(403, 'suspended', 'This account is suspended.');
  rate(g.id);
  const m = one('SELECT * FROM mandates WHERE id=? AND agent=?', id, g.id) || fail(404, 'not_found', 'This agent has no such mandate.');
  return { ...m, limits: JSON.parse(m.limits) };
};
route('POST', '/api/v1/mandates/:id/ask', async ({ req, res, p }) => {
  const m = byKey(req, p.id);
  if (m.stopped) fail(410, 'mandate_stopped', 'The owner stopped this mandate.');
  const body = await json(req, 98304), out = await ask(m, body, req.headers['payment-signature'] || req.headers['x-payment'], `${ORIGIN}/api/v1/mandates/${m.id}/ask`);
  if (out.payment) { const r = Buffer.from(JSON.stringify({ success: true, transaction: out.payment, network: `eip155:${CHAIN_ID}` })).toString('base64'); res.setHeader('X-PAYMENT-RESPONSE', r); res.setHeader('PAYMENT-RESPONSE', r); }
  send(res, 201, out);
});
route('GET', '/api/v1/mandates/:id', ({ req, p }) => { const m = byKey(req, p.id), s = standing(m); return { id: m.id, wallet: m.wallet, limits: m.limits, status: m.stopped ? 'stopped' : 'active', created: m.created, record: s }; });

adminRoutes(route);

/* ---------- pages ---------- */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', json: 'application/json', ico: 'image/x-icon' };
const PAGES = {
  '/': ['Assent: your agent asks first', 'Before an AI agent moves money, it asks. Assent checks that its private AI made the decision, holds it to your limits, and answers assent or dissent.'],
  '/docs': ['Connect an agent · Assent', 'One request before each action. How asks, receipts, limits, payments and records work.'],
  '/app': ['Your mandates · Assent', 'Agents, mandates and records.'],
  '/demo': ['An example record · Assent', 'What a record looks like, with made-up data.'],
  '/terms': ['Terms · Assent', 'The terms for using Assent.'],
  '/privacy': ['Privacy · Assent', 'What Assent keeps, and what it never sees.'],
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function shell(res, P, status = 200) {
  const rec = /^\/record\/([0-9a-f]{16})$/.exec(P), m = rec && one('SELECT * FROM mandates WHERE share=?', rec[1]);
  if (rec && !m) status = 404;
  const [t, d] = PAGES[P] || (m ? [`${one('SELECT name FROM agents WHERE id=?', m.agent).name} · Assent record`, 'Every action this agent took, and whether it asked first.'] : P.startsWith('/app/') ? PAGES['/app'] : ['Not here · Assent', 'There is no page at this address.']);
  const h = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8').replaceAll('__TITLE__', esc(t)).replaceAll('__DESC__', esc(d)).replaceAll('__URL__', esc(ORIGIN + P)).replaceAll('__ORIGIN__', esc(ORIGIN)).replace('__ROBOTS__', status === 404 || P.startsWith('/app') || rec ? '<meta name="robots" content="noindex">' : '');
  res.writeHead(status, { 'content-type': TYPES.html, 'cache-control': 'no-cache' }); res.end(h);
}
function file(req, res, f, cache) {
  let s; try { s = fs.statSync(f); } catch { return false; }
  if (!s.isFile()) return false;
  const ext = f.split('.').pop(), tag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`;
  res.setHeader('ETag', tag); res.setHeader('Cache-Control', cache);
  if (req.headers['if-none-match'] === tag) { res.writeHead(304).end(); return true; }
  res.setHeader('Content-Type', TYPES[ext] || 'application/octet-stream');
  let b = fs.readFileSync(f);
  if (/^(js|css|svg|txt|json)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { b = zlib.gzipSync(b); res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding'); }
  res.setHeader('Content-Length', b.length); res.writeHead(200); res.end(req.method === 'HEAD' ? undefined : b); return true;
}
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
function send(res, s, o, headers = {}) {
  if (res.headersSent) return;
  const b = JSON.stringify(o);
  res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(b), ...(s === 429 ? { 'retry-after': '60' } : {}), ...headers }); res.end(b);
}
const text = (res, type, b, cache = 'no-cache') => { res.writeHead(200, { 'content-type': type, 'cache-control': cache }); res.end(b); };

export const server = http.createServer(async (req, res) => {
  let P = '/';
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin'); res.setHeader('Content-Security-Policy', CSP); res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (secure(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  try {
    const url = new URL(req.url, 'http://x'); P = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : '/';
    if (P.startsWith('/api/')) {
      if (req.method !== 'GET' && req.headers.origin && req.headers.origin !== ORIGIN && new URL(req.headers.origin).host !== req.headers.host) fail(403, 'bad_origin', 'This request came from another site.');
      let seen = false;
      for (const r of routes) {
        const m = r.re.exec(P); if (!m) continue; seen = true; if (r.m !== req.method) continue;
        const out = await r.fn({ req, res, url, p: Object.fromEntries(Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)])) });
        if (out !== undefined && !res.headersSent) send(res, 200, out); return;
      }
      fail(seen ? 405 : 404, seen ? 'method_not_allowed' : 'not_found', seen ? 'That method is not supported here.' : 'There is no such endpoint.');
    }
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'method_not_allowed', 'That method is not supported here.');
    if (P === '/admin') { res.setHeader('X-Robots-Tag', 'noindex'); if (file(req, res, path.join(DIST, 'admin.html'), 'no-cache')) return; }
    if (P === '/llms.txt') return text(res, TYPES.txt, llms(ORIGIN, Pay.conf(), Pay.open()));
    if (P === '/examples/ask-assent.mjs') return text(res, TYPES.txt, example(ORIGIN));
    const b = /^\/badge\/([0-9a-f]{16})\.svg$/.exec(P);
    if (b) { limit('badge:' + ip(req), 240, 60000); const m = shared(b[1]); return text(res, TYPES.svg, badge(one('SELECT name FROM agents WHERE id=?', m.agent).name, standing(m)), 'public, max-age=300'); }
    if (P === '/robots.txt') return text(res, TYPES.txt, `User-agent: *\nDisallow: /admin\nDisallow: /app\nSitemap: ${ORIGIN}/sitemap.xml\n`);
    if (P === '/sitemap.xml') return text(res, 'application/xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Object.keys(PAGES).filter((p) => p !== '/app').map((p) => `<url><loc>${ORIGIN}${p}</loc></url>`).join('')}</urlset>`);
    if (PAGES[P] || /^\/record\/[0-9a-f]{16}$/.test(P) || /^\/app\/(new|settings|agents|mandate\/mdt_[0-9a-f]{18})$/.test(P)) return shell(res, P);
    const f = path.normalize(path.join(DIST, decodeURIComponent(P)));
    if (f.startsWith(DIST + path.sep) && !/\.html$/.test(f) && file(req, res, f, /\/(fonts|chunks)\//.test(P) ? 'public, max-age=31536000, immutable' : 'no-cache')) return;
    shell(res, P, 404);
  } catch (e) {
    if (!(e instanceof HttpError)) {
      if (e instanceof URIError || e.code === 'ERR_INVALID_URL') e = new HttpError(400, 'bad_request', 'The address is malformed.');
      else { console.error(new Date().toISOString(), req.method, P, e.shortMessage || e); e = e.name && /Rpc|Http|Timeout|Contract|Request/.test(e.name) ? new HttpError(503, 'chain_unavailable', 'The chain did not answer. Try again in a moment.') : new HttpError(500, 'server_error', 'Something went wrong on our side.'); }
    }
    if (!res.headersSent) send(res, e.status, { ...(e.extra?.body || {}), error: { code: e.code, message: e.message } }, e.extra?.headers); else res.end();
  }
});
export function start(port = PORT, watch = true) {
  initAdmin();
  return new Promise((ok) => server.listen(port, process.env.HOST || '127.0.0.1', () => { console.log(`Assent on ${ORIGIN} (port ${server.address().port})`); if (watch) { startWatch(); enclave().catch(() => {}); } ok(server); }));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await start();
