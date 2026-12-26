import { one, all, run, tx, getSetting } from './db.js';
import { rpc, holdings, price, bySymbol } from './chain.js';
import { HttpError, fail, isAddr, limit, token } from './util.js';
import { checkReceipt, PROVIDERS } from './receipt.js';
import { judge } from './limits.js';
import { tick, REAL } from './watch.js';
import * as Pay from './pay.js';

export const DAILY = 2000, WAITING = 15 * 60000;
const num = (v, name, o = {}) => (typeof v === 'number' && Number.isFinite(v) && (o.zero ? v >= 0 : v > 0) && v < 1e15 ? v : fail(422, 'invalid_request', `"${name}" must be a ${o.zero ? 'number of zero or more' : 'positive number'}.`));
const at = (v, name) => (isAddr(v) ? v.toLowerCase() : fail(422, 'invalid_request', `"${name}" must be a full 0x address.`));
const sel = (v) => (/^0x[0-9a-f]{8}$/i.test(v) ? v.toLowerCase() : fail(422, 'invalid_request', '"selector" must be 4 bytes of hex, for example 0xa9059cbb.'));

export function readAction(b) {
  if (b.action === 'trade') {
    if (b.side !== 'buy' && b.side !== 'sell') fail(422, 'invalid_request', '"side" must be buy or sell.');
    const a = bySymbol.get(String(b.asset || '').toUpperCase());
    if (!a || a.symbol === 'USDG') fail(422, 'invalid_request', '"asset" is not a stock token Assent follows.');
    return { kind: 'trade', side: b.side, asset: a.symbol, quantity: num(b.quantity, 'quantity'), ...(b.expectedPrice == null ? {} : { expectedPrice: num(b.expectedPrice, 'expectedPrice') }) };
  }
  if (b.action === 'payment') return { kind: 'payment', token: bySymbol.get(String(b.token || '').toUpperCase())?.symbol || String(b.token || '').slice(0, 20), amount: num(b.amount, 'amount'), to: at(b.to, 'to') };
  if (b.action === 'call') return { kind: 'call', contract: at(b.contract, 'contract'), selector: b.selector == null ? null : sel(b.selector), valueEth: num(b.valueEth ?? 0, 'valueEth', { zero: true }) };
  return fail(422, 'invalid_request', '"action" must be trade, payment or call.');
}
export function readAi(ai) {
  if (!ai || typeof ai !== 'object') fail(422, 'ai_receipt_required', 'Every ask carries the signed receipt of the AI that made the decision, in "ai".');
  if (!PROVIDERS.includes(ai.provider)) fail(422, 'ai_receipt_required', 'Assent can verify receipts from phala today.');
  const bad = (m) => fail(422, 'invalid_ai', m), r = ai.receipt;
  if (!r || typeof r !== 'object' || typeof r.signature !== 'string' || typeof r.key_id !== 'string') bad('"ai.receipt" must be the receipt exactly as the provider returned it.');
  if (typeof ai.reply !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(ai.reply)) bad('"ai.reply" must be the raw response body in base64.');
  if (ai.reply.length > 87400) fail(413, 'too_large', 'The reply can be up to 64 KB.');
  const k = ai.replyKey;
  if (k != null && !(/^(0x)?[0-9a-f]{64}$/i.test(k.privateKey) && /^(0x)?[0-9a-f]{64}$/i.test(k.secret) && typeof k.nonce === 'string' && Number.isInteger(k.ts) && typeof k.model === 'string')) bad('"ai.replyKey" needs privateKey, secret, nonce, ts and model.');
  return { provider: ai.provider, receipt: r, reply: ai.reply, ...(k ? { replyKey: k } : {}) };
}

/** Limits as the owner sets them, cleaned and bounded. */
export function readLimits(b) {
  const bad = (m) => fail(400, 'bad_limits', m), out = {};
  const n = (v, lo, hi, what) => { const x = Number(v); return v !== '' && v != null && x >= lo && x <= hi ? x : bad(`${what} must be between ${lo} and ${hi.toLocaleString('en-US')}.`); };
  const whole = (v, what) => Math.round(n(v, 1, 1000, what));
  const list = (v, what, max = 60) => (Array.isArray(v) && v.length && v.length <= max ? v : bad(`Choose 1 to ${max} ${what}.`));
  if (b?.trade) out.trade = { maxPositionPct: n(b.trade.maxPositionPct, 0.1, 100, 'Largest position'), perDay: whole(b.trade.perDay, 'Trades per day'), maxDailyLossPct: n(b.trade.maxDailyLossPct, 0.1, 100, 'Largest daily loss'), assets: [...new Set(list(b.trade.assets, 'stock tokens', 120).map((s) => { const a = bySymbol.get(String(s).toUpperCase()); return a && a.symbol !== 'USDG' ? a.symbol : bad(`${String(s).slice(0, 12)} is not a stock token Assent follows.`); }))] };
  if (b?.payment) {
    const p = b.payment, max = n(p.max, 0.01, 1e7, 'Largest payment'), dailyTotal = n(p.dailyTotal, 0.01, 1e8, 'Daily total');
    if (max > dailyTotal) bad('The largest payment is over the daily total.');
    out.payment = { max, dailyTotal, perDay: whole(p.perDay, 'Payments per day'), tokens: [...new Set(list(p.tokens, 'tokens', 120).map((s) => bySymbol.get(String(s).toUpperCase())?.symbol || bad(`${String(s).slice(0, 12)} is not a token Assent follows.`)))], recipients: p.recipients == null ? null : [...new Set(list(p.recipients, 'recipients', 100).map((a) => (isAddr(a) ? a.toLowerCase() : bad('Every recipient must be a full 0x address.'))))] };
  }
  if (b?.call) out.call = { maxValueEth: n(b.call.maxValueEth, 0, 10000, 'Largest ETH value'), perDay: whole(b.call.perDay, 'Calls per day'), contracts: list(b.call.contracts, 'contracts', 40).map((c) => ({ address: isAddr(c.address) ? c.address.toLowerCase() : bad('Every contract must be a full 0x address.'), selectors: c.selectors == null ? null : list(c.selectors, 'functions', 40).map((s) => (/^0x[0-9a-f]{8}$/i.test(s) ? s.toLowerCase() : bad('Functions are 4 bytes of hex, for example 0xa9059cbb.'))) })) };
  if (!Object.keys(out).length) bad('Allow at least one kind of action.');
  return out;
}

const dayOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
/** Everything the rules need, read from the wallet itself. */
export async function readState(m, action) {
  const [h, eth, unit] = await Promise.all([holdings(m.wallet), action.kind === 'call' ? rpc().getBalance({ address: m.wallet }) : 0n, action.kind === 'call' ? null : (async () => { const a = bySymbol.get((action.asset || action.token).toUpperCase()); return a ? price(a) : 0; })()]);
  const day = dayOf(), start = Date.parse(day);
  // The opening value already includes every action read so far, so remember the last one of those.
  run('INSERT OR IGNORE INTO days VALUES(?,?,?,?)', m.id, day, h.equity, one('SELECT coalesce(max(id),0) n FROM actions').n);
  const open = one('SELECT open, seen FROM days WHERE mandate=? AND day=?', m.id, day);
  const rows = all("SELECT id, kind, data, usd, ts FROM actions WHERE mandate=? AND ts>=?", m.id, start);
  const t = { trades: 0, payments: 0, calls: 0, paid: 0 }; let flow = 0;
  for (const r of rows) {
    if (r.kind === 'trade') t.trades++;
    if (r.kind === 'payment') { t.payments++; t.paid += r.usd; }
    if (r.kind === 'call') t.calls++;
    // Money that came in or went out since the day's first reading is not profit or loss.
    if (r.id > open.seen) flow += r.kind === 'payment' ? -r.usd : r.kind === 'trade' ? 0 : r.usd;
  }
  // An assent the agent has not acted on yet still takes up room, for fifteen minutes.
  const { fits } = await import('./watch.js');
  const free = rows.filter((r) => ['trade', 'payment', 'call'].includes(r.kind)).map((r) => ({ d: JSON.parse(r.data), ts: r.ts }));
  for (const q of all("SELECT * FROM asks WHERE mandate=? AND answer='assent' AND used IS NULL AND created>=? ORDER BY created", m.id, Math.max(start, Date.now() - WAITING))) {
    const a = { kind: q.kind, ...JSON.parse(q.action) }, i = free.findIndex((x) => x.ts + 1000 >= q.created && fits(a, x.d));
    if (i >= 0) { free.splice(i, 1); continue; }
    if (q.kind === 'trade') t.trades++;
    if (q.kind === 'payment') { t.payments++; t.paid += a.amount * (q.price || 0); }
    if (q.kind === 'call') t.calls++;
  }
  return { price: unit, usdg: h.of('USDG'), holding: action.kind === 'call' ? Number(eth) / 1e18 : h.of(action.asset || action.token), equity: h.equity, openEquity: open.open, flow, today: t };
}

const queue = new Map();
/** One ask at a time per mandate, so two asks can't both take the last of a limit. */
async function alone(id, fn) {
  const prev = queue.get(id) || Promise.resolve(), p = prev.catch(() => {}).then(fn);
  queue.set(id, p);
  try { return await p; } finally { if (queue.get(id) === p) queue.delete(id); }
}

const STEP = { attestation: 'the machine that answered could not be proven', signature: 'its signature does not match', reply: 'the reply is not the one it signed', stale: 'it is older than ten minutes', reused: 'it was already used for another ask', 'no-decision': 'the reply holds no decision', mismatch: 'the AI decided something else' };
export const view = (q) => ({ answer: q.answer, rules: JSON.parse(q.rules), problem: q.problem, message: q.message, askId: q.id, ai: JSON.parse(q.ai), referencePrice: q.price, account: q.state ? JSON.parse(q.state) : null });

/** Answers one ask. `header` is an x402 payment, when there is one. */
export async function ask(m, body, header, url) {
  const action = readAction(body), ai = readAi(body.ai), reason = body.reason == null ? null : String(body.reason).slice(0, 500);
  if (one('SELECT count(*) n FROM asks WHERE mandate=? AND created>=?', m.id, Date.parse(dayOf())).n >= DAILY) fail(429, 'daily_limit', `This mandate had ${DAILY} asks today. No answer means no action.`);
  return alone(m.id, async () => {
    const free = () => { const a = one('SELECT free_used, bonus FROM accounts WHERE id=?', m.account); return a.free_used < Pay.conf().free + a.bonus; };
    let paid = null;
    if (header) paid = await Pay.charge(header, m.id, url);
    else if (!free()) {
      if (!Pay.open()) throw new HttpError(402, 'free_asks_used', 'The free asks on this account are used, and paid asks are not open yet. No answer means no action.');
      throw Pay.terms('payment_required', `The free asks are used. One ask costs ${Pay.conf().price} USDG.`, url);
    }
    const proof = await checkReceipt(ai, action);
    let v, state = null;
    if (proof.status !== 'verified') v = { answer: 'dissent', rules: [], problem: 'ai-not-verified', message: `The AI receipt did not pass: ${STEP[proof.step]}.` };
    else if (action.kind === 'payment' && !bySymbol.has(action.token.toUpperCase())) v = { answer: 'dissent', rules: [], problem: 'invalid-request', message: 'Assent can read payments in USDG and the stock tokens it follows.' };
    else {
      try { await tick(2000); state = await readState(one('SELECT * FROM mandates WHERE id=?', m.id), action); }
      catch (e) { if (e instanceof HttpError) throw e; console.error(new Date().toISOString(), 'state', e.shortMessage || e.message); fail(503, 'chain_unavailable', 'The chain could not be read. Nothing was saved; ask again with the same receipt.'); }
      v = judge(action, m.limits, state);
    }
    const id = 'ask_' + token(9), { kind, ...rest } = action;
    const account = state && { equity: +state.equity.toFixed(2), usdg: +state.usdg.toFixed(6), holding: state.holding, today: { ...state.today, paid: +state.today.paid.toFixed(2) } };
    tx(() => {
      if (one('SELECT stopped FROM mandates WHERE id=?', m.id)?.stopped !== null) fail(410, 'mandate_stopped', 'The owner stopped this mandate.');
      if (proof.status === 'verified') run('INSERT INTO receipts VALUES(?,?)', proof.receiptId, Date.now());
      run('INSERT INTO asks(id,mandate,kind,action,reason,answer,rules,problem,message,ai,price,state,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', id, m.id, kind, JSON.stringify(rest), reason, v.answer, JSON.stringify(v.rules), v.problem, v.message, JSON.stringify(proof), state?.price ?? null, account && JSON.stringify(account), Date.now());
      if (paid) run('UPDATE payments SET ask=? WHERE id=?', id, paid.id); else run('UPDATE accounts SET free_used=free_used+1 WHERE id=?', m.account);
    });
    return { ...view(one('SELECT * FROM asks WHERE id=?', id)), payment: paid?.tx || null };
  });
}
export const rate = (key) => limit('ask:' + key, getSetting('perMinute', 120), 60000);
export { REAL };
