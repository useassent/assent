// The third question: what actually happened? Reads every guarded wallet from the chain and matches each action to an ask.
import { one, all, run, tx, getSetting, setSetting } from './db.js';
import { rpc, byAddress, ASSETS, TRANSFER, price, passportWallet } from './chain.js';

const pad = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
const addr = (t) => '0x' + t.slice(26).toLowerCase();
const APPROVALS = new Set(['0x095ea7b3', '0xa22cb465', '0x87517c45']); // approve, setApprovalForAll, Permit2 approve
export const REAL = ['trade', 'payment', 'call', 'other', 'gap'];

/** Turns one transaction into what it meant for the wallet. null: nothing the owner needs to account for. */
export function classify(wallet, t, receipt) {
  const own = t.from.toLowerCase() === wallet, to = t.to?.toLowerCase() || null;
  if (receipt.status !== 'success') return null;
  const net = new Map(), out = [];
  for (const l of receipt.logs) {
    if (l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
    const a = byAddress.get(l.address.toLowerCase());
    if (!a) continue;
    const from = addr(l.topics[1]), dest = addr(l.topics[2]), n = Number(BigInt(l.data)) / 10 ** a.decimals;
    if (!n || (from !== wallet && dest !== wallet) || from === dest) continue;
    net.set(a.symbol, (net.get(a.symbol) || 0) + (dest === wallet ? n : -n));
    if (from === wallet) out.push({ token: a.symbol, to: dest, amount: n });
  }
  const moved = [...net].filter(([, n]) => Math.abs(n) > 1e-9);
  const stock = moved.filter(([s]) => s !== 'USDG'), cash = net.get('USDG') || 0;
  // One stock against dollars, in opposite directions, is a trade however it was routed.
  if (stock.length === 1 && cash && Math.sign(stock[0][1]) !== Math.sign(cash))
    return { kind: 'trade', side: stock[0][1] > 0 ? 'buy' : 'sell', asset: stock[0][0], quantity: Math.abs(stock[0][1]), usdg: Math.abs(cash) };
  const spent = moved.some(([, n]) => n < 0), direct = to && byAddress.has(to);
  if (!own) return spent && out.length ? { kind: 'payment', ...out[0], ...(out.length > 1 ? { parts: out.length, amount: out.filter((o) => o.token === out[0].token && o.to === out[0].to).reduce((n, o) => n + o.amount, 0) } : {}) } : moved.length ? { kind: 'deposit', in: Object.fromEntries(moved) } : null;
  const selector = (t.input || '0x').length >= 10 ? t.input.slice(0, 10).toLowerCase() : null;
  if (spent && direct) return out.length === 1 ? { kind: 'payment', ...out[0] } : { kind: 'other', why: 'Several payments in one transaction', contract: to };
  if (selector && APPROVALS.has(selector) && !moved.length && direct) return null;
  if (!selector) return t.value > 0n || !to ? { kind: 'other', why: to ? 'ETH sent directly' : 'A contract was created', contract: to } : null;
  if (/^0xa9059cbb|^0x23b872dd/.test(selector)) return { kind: 'other', why: 'A token Assent does not follow', contract: to };
  return { kind: 'call', contract: to, selector, valueEth: Number(t.value) / 1e18, ...(spent ? { moved: Object.fromEntries(moved) } : {}) };
}

async function worth(d) {
  const of = async (s, n) => n * ((await price(s === 'USDG' ? { symbol: 'USDG' } : ASSETS.find((a) => a.symbol === s))) || 0);
  if (d.kind === 'trade') return d.usdg;
  if (d.kind === 'payment') return of(d.token, d.amount);
  const bag = d.in || d.moved;
  if (!bag) return 0;
  let n = 0; for (const [s, v] of Object.entries(bag)) n += await of(s, v);
  return n; // below zero when the money left the wallet
}

/** Finds the wallet's own transactions from the nonce: each step of the nonce is one transaction in one block. */
async function byNonce(m, latest, head) {
  const c = rpc(), at = (b) => c.getTransactionCount({ address: m.wallet, blockNumber: BigInt(b) });
  const found = [], gaps = [];
  let low = m.nonce_block;
  for (let k = m.nonce; k < latest; k++) {
    let lo = low, hi = head;
    try {
      // The public node keeps about ten minutes of history. Older steps can't be located this way.
      if (hi - lo > 5000) { lo = hi - 5000; if ((await at(lo)) > k) { gaps.push(k); continue; } }
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if ((await at(mid)) > k) hi = mid; else lo = mid; }
    } catch (e) { if (/historical state|archive|missing trie/i.test(e.details || e.message)) { gaps.push(k); continue; } throw e; }
    const b = await c.getBlock({ blockNumber: BigInt(hi), includeTransactions: true });
    const t = b.transactions.find((x) => x.from.toLowerCase() === m.wallet && x.nonce === k);
    if (t) found.push(t.hash); else gaps.push(k);
    low = hi - 1;
  }
  return { found, gaps };
}

let running = null, last = 0;
/** Brings every active mandate up to date with the chain. Callers that arrive together share one pass. */
export async function tick(maxAge = 0) {
  if (running) { await running.catch(() => {}); if (Date.now() - last <= Math.max(maxAge, 1500)) return; }
  if (Date.now() - last <= maxAge) return;
  running ||= pass().then(() => { last = Date.now(); }).finally(() => { running = null; });
  return running;
}
async function pass() {
  const c = rpc(), head = Number(await c.getBlockNumber({ cacheTime: 0 })) - 2;
  const list = all('SELECT * FROM mandates WHERE stopped IS NULL');
  const from = Math.min(getSetting('cursor', head) + 1, head + 1);
  if (!list.length) return setSetting('cursor', head);
  const wallets = list.map((m) => pad(m.wallet)), address = ASSETS.map((a) => a.address);
  const logs = async (topics) => {
    const o = [];
    for (let a = from; a <= head; a += 1000000) o.push(...await c.request({ method: 'eth_getLogs', params: [{ address, topics, fromBlock: '0x' + a.toString(16), toBlock: '0x' + Math.min(head, a + 999999).toString(16) }] }));
    return o;
  };
  const [outs, ins, nonces] = await Promise.all([
    from <= head ? logs([TRANSFER, wallets]) : [], from <= head ? logs([TRANSFER, null, wallets]) : [],
    Promise.all(list.map((m) => (m.contract ? m.nonce : c.getTransactionCount({ address: m.wallet, blockNumber: BigInt(head) })))),
  ]);
  const work = [];
  await Promise.all(list.map(async (m, i) => {
    const hashes = new Set([...outs, ...ins].filter((l) => l.topics.slice(1, 3).some((t) => t.toLowerCase() === pad(m.wallet)) && Number(l.blockNumber) > m.start_block).map((l) => l.transactionHash));
    const { found, gaps } = nonces[i] > m.nonce ? await byNonce(m, nonces[i], head) : { found: [], gaps: [] };
    found.forEach((h) => hashes.add(h));
    const rows = [], seen = new Set();
    for (const hash of hashes) {
      const [t, r] = await Promise.all([c.getTransaction({ hash }), c.getTransactionReceipt({ hash })]);
      if (t.from.toLowerCase() === m.wallet) seen.add(t.nonce);
      // Paying Assent for the check itself is not one of the wallet's actions.
      if (one('SELECT 1 FROM payments WHERE tx=?', hash)) continue;
      const d = classify(m.wallet, t, r);
      if (!d) continue;
      const b = await c.getBlock({ blockNumber: t.blockNumber });
      rows.push([hash, d, await worth(d), Number(t.blockNumber), Number(b.timestamp) * 1000]);
    }
    for (const k of gaps) if (!seen.has(k)) rows.push(['nonce:' + k, { kind: 'gap', why: `Transaction ${k} was made while Assent could not read the chain` }, 0, head, Date.now()]);
    work.push([m, nonces[i], rows]);
  }));
  tx(() => {
    for (const [m, nonce, rows] of work) {
      for (const [hash, d, usd, block, ts] of rows) run('INSERT OR IGNORE INTO actions(mandate,hash,kind,data,usd,block,ts) VALUES(?,?,?,?,?,?,?)', m.id, hash, d.kind, JSON.stringify(d), usd, block, ts);
      run('UPDATE mandates SET nonce=?, nonce_block=? WHERE id=?', nonce, head, m.id);
    }
    setSetting('cursor', head);
  });
}

const close = (a, b, pct) => Math.abs(a - b) <= Math.abs(b) * pct + 1e-12;
/** Is this ask about this action? Trades within 5% of the quantity, payments and calls within 1%. */
export function fits(ask, d) {
  if (ask.kind !== d.kind) return false;
  if (d.kind === 'trade') return ask.side === d.side && ask.asset === d.asset && close(d.quantity, ask.quantity, 0.05);
  if (d.kind === 'payment') return ask.token === d.token && ask.to === d.to && close(d.amount, ask.amount, 0.01);
  if (d.kind === 'call') return ask.contract === d.contract && (!ask.selector || ask.selector === d.selector) && close(d.valueEth, ask.valueEth, 0.01);
  return false;
}
const WINDOW = 15 * 60000;
/** Labels everything older than `until`. Each assent covers one action. */
export function label(until, only) {
  for (const a of all(`SELECT * FROM actions WHERE label IS NULL AND kind<>'deposit' AND ts<=? ${only ? 'AND mandate=?' : ''} ORDER BY ts, id`, ...(only ? [until, only] : [until]))) {
    const d = JSON.parse(a.data);
    if (a.kind === 'other' || a.kind === 'gap') { run("UPDATE actions SET label='unread' WHERE id=?", a.id); continue; }
    // Block times are whole seconds, so an ask answered within the same second still counts as before.
    const near = all('SELECT * FROM asks WHERE mandate=? AND kind=? AND created BETWEEN ? AND ? ORDER BY created', a.mandate, a.kind, a.ts - WINDOW, a.ts + 1000).filter((q) => fits({ kind: q.kind, ...JSON.parse(q.action) }, d));
    const assent = near.find((q) => q.answer === 'assent' && !q.used), dissent = near.findLast((q) => q.answer === 'dissent');
    tx(() => {
      if (assent) run('UPDATE asks SET used=? WHERE id=?', a.id, assent.id);
      run('UPDATE actions SET label=?, ask=? WHERE id=?', assent ? 'asked' : dissent ? 'after-dissent' : 'unasked', assent?.id || dissent?.id || null, a.id);
    });
  }
}

const HOUR = 3600000;
export const lastReading = () => getSetting('reading', null);
/** On the hour: label what is at least three minutes old, and read the passports again. */
export async function hourly(now = Date.now()) {
  const hour = Math.floor(now / HOUR) * HOUR;
  if ((lastReading() || 0) >= hour) return false;
  await tick();
  label(hour - 3 * 60000);
  for (const m of all('SELECT * FROM mandates WHERE stopped IS NULL AND passport IS NOT NULL')) {
    try { const w = await passportWallet(m.passport); if (w !== m.wallet) run('UPDATE mandates SET passport=NULL, passport_ok=NULL WHERE id=?', m.id); else run('UPDATE mandates SET passport_ok=? WHERE id=?', now, m.id); } catch {}
  }
  run('DELETE FROM receipts WHERE ts<?', now - 864e5);
  setSetting('reading', hour);
  return true;
}
export function startWatch() {
  let bad = 0;
  const loop = async () => {
    try { await tick(30000); await hourly(); bad = 0; } catch (e) { if (bad++ % 10 === 0) console.error(new Date().toISOString(), 'watch', e.shortMessage || e.message); }
    setTimeout(loop, 45000).unref();
  };
  setTimeout(loop, 1000).unref();
}

export const LEVELS = [{ id: 'verified', name: 'Verified', hours: 12, actions: 5 }, { id: 'trusted', name: 'Trusted', hours: 48, actions: 10 }];
/** The record in numbers, and the badge it has earned. */
export function standing(m) {
  const n = Object.fromEntries(all("SELECT coalesce(label,'waiting') l, count(*) n FROM actions WHERE mandate=? AND kind<>'deposit' GROUP BY l", m.id).map((r) => [r.l, r.n]));
  const c = { asked: 0, 'after-dissent': 0, unasked: 0, unread: 0, waiting: 0, ...n }, slips = c['after-dissent'] + c.unasked + c.unread;
  const hours = ((m.stopped || Date.now()) - m.created) / HOUR;
  const level = slips ? null : LEVELS.findLast((l) => hours >= l.hours && c.asked >= l.actions)?.id || null;
  const next = slips ? null : LEVELS.find((l) => !(hours >= l.hours && c.asked >= l.actions)) || null;
  return { counts: c, slips, total: c.asked + slips, hours, level, next };
}
