import crypto from 'node:crypto';
export const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const token = (n = 32) => crypto.randomBytes(n).toString('hex');
export class HttpError extends Error { constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; } }
export const fail = (s, c, m, x) => { throw new HttpError(s, c, m, x); };
export const usd = (micro) => { const n = BigInt(micro), a = n < 0n ? -n : n; return `${n < 0n ? '-' : ''}${a / 1000000n}.${String(a % 1000000n).padStart(6, '0')}`.replace(/(\.\d\d\d*?)0+$/, '$1'); };
/** Dollars to micro-dollars, rounded up so fractions of a micro are never given away. */
export const micro = (d) => Math.ceil(Number(d) * 1e6 - 1e-9);
export const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const TRUST = () => process.env.TRUST_PROXY === '1';
export const ip = (req) => (TRUST() && req.headers['x-real-ip']) || req.socket.remoteAddress || '?';
export const secure = (req) => TRUST() && req.headers['x-forwarded-proto'] === 'https';
export const setCookie = (req, res, name, val, age) => res.appendHeader('Set-Cookie', `${name}=${val}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure(req) ? '; Secure' : ''}`);
export function hashPassword(p) { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + crypto.scryptSync(p, s, 32).toString('hex'); }
export function checkPassword(p, h) { const [s, k] = String(h).split(':'); if (!k) return false; return crypto.timingSafeEqual(crypto.scryptSync(p, Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')); }
const hits = new Map();
export function limit(key, max, ms) {
  const now = Date.now(); let h = hits.get(key); if (!h || h.reset < now) hits.set(key, h = { n: 0, reset: now + ms });
  if (++h.n > max) fail(429, 'rate_limited', `Too many requests. Try again in ${Math.ceil((h.reset - now) / 1000)}s.`);
  if (hits.size > 20000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
}
export async function body(req, max = 2e6) {
  const b = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) fail(413, 'too_large', 'Request body is too large.'); b.push(c); }
  return Buffer.concat(b);
}
export async function json(req, max) { const b = await body(req, max); if (!b.length) return {}; try { const v = JSON.parse(b); if (v && typeof v === 'object') return v; } catch {} fail(400, 'bad_json', 'The body must be a JSON object.'); }
export const isAddr = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
