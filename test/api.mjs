import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assent-api-')); process.env.ADMIN_PASSWORD = 'test-password-1';
const chain = await import('../server/chain.js'), { useProbe } = await import('../server/receipt.js');
const { Sim, stamp, gateway, PRICES } = await import('./sim.mjs');
const sim = new Sim(); chain.useClient(sim.client()); useProbe(gateway);
const { start } = await import('../server/index.js'), db = await import('../server/db.js'), watch = await import('../server/watch.js');
const srv = await start(0, false), O = `http://127.0.0.1:${srv.address().port}`;
test.after(() => { srv.close(); srv.closeAllConnections(); });

const jar = {};
const call = async (who, m, p, body, headers = {}) => { const r = await fetch(O + p, { method: m, headers: { 'content-type': 'application/json', ...(jar[who] ? { cookie: jar[who] } : {}), ...headers }, body: body && JSON.stringify(body) }); const c = r.headers.getSetCookie()[0]; if (c) jar[who] = c.split(';')[0]; const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, h: r.headers }; };
const owner = privateKeyToAccount(generatePrivateKey()), wallet = privateKeyToAccount(generatePrivateKey()), W = wallet.address.toLowerCase(), TO = '0x' + '7'.repeat(40), POOL = '0x' + '9'.repeat(40), APP = '0x' + 'c'.repeat(40);
const login = async (who, acc) => { const n = await call(who, 'POST', '/api/auth/nonce', { wallet: acc.address }); return call(who, 'POST', '/api/auth/verify', { nonce: n.j.nonce, signature: await acc.signMessage({ message: n.j.message }) }); };
const limits = { trade: { maxPositionPct: 50, perDay: 3, maxDailyLossPct: 10, assets: ['NVDA'] }, payment: { max: 100, dailyTotal: 250, perDay: 4, tokens: ['USDG'], recipients: [TO] }, call: { maxValueEth: 0, perDay: 2, contracts: [{ address: APP, selectors: null }] } };
let key, agent, id;
const ask = (b, ai, headers) => call('agent', 'POST', `/api/v1/mandates/${id}/ask`, { ...b, ai }, { authorization: 'Bearer ' + key, ...headers });
const PAY = (amount, to = TO) => [{ action: 'payment', token: 'USDG', amount, to }, { action: 'pay', token: 'USDG', amount, to }];
const askPay = async (n, o, h) => { const [b, d] = PAY(n); return ask(b, await stamp(d, o), h); };
const send = (n, to = TO) => sim.tx(W, { to: chain.USDG.address, input: '0xa9059cbb' + '0'.repeat(128), moves: [['USDG', W, to, n]] });

test('sign in, add an agent, prove the wallet, start a mandate', async () => {
  assert.equal((await call('x', 'GET', '/api/me')).s, 401);
  assert.equal((await login('owner', owner)).s, 200);
  const a = await call('owner', 'POST', '/api/agents', { name: 'Scout' }); ({ key, id: agent } = a.j); assert.match(key, /^assent_/);
  sim.set(W, 'USDG', 1000); sim.set(W, 'ETH', 1);
  const bad = await call('owner', 'POST', '/api/mandates/prepare', { agent, wallet: W, limits: { payment: { ...limits.payment, max: 500 } } }); assert.equal(bad.j.error.code, 'bad_limits');
  const p = await call('owner', 'POST', '/api/mandates/prepare', { agent, wallet: W, limits }); assert.equal(p.s, 200, JSON.stringify(p.j));
  assert.equal((await call('owner', 'POST', '/api/mandates', { nonce: p.j.nonce, signature: await owner.signMessage({ message: p.j.message }) })).s, 401, 'another wallet cannot sign');
  const m = await call('owner', 'POST', '/api/mandates', { nonce: p.j.nonce, signature: await wallet.signMessage({ message: p.j.message }) }); assert.equal(m.s, 200, JSON.stringify(m.j)); id = m.j.id;
  assert.equal((await call('owner', 'POST', '/api/mandates/prepare', { agent, wallet: W, limits })).s, 409);
});
test('the receipt is checked first, step by step', async () => {
  db.run('UPDATE accounts SET bonus=1000');
  const step = async (o) => { const r = await askPay(45, o); assert.equal(r.s, 201, JSON.stringify(r.j)); assert.equal(r.j.problem, 'ai-not-verified'); return r.j.ai.step; };
  assert.equal(await step({ digest: 'sha256:' + '00'.repeat(32) }), 'attestation');
  assert.equal(await step({ upstream: 'failed' }), 'attestation');
  assert.equal(await step({ tamper: true }), 'signature');
  assert.equal(await step({ swap: true }), 'reply');
  assert.equal(await step({ age: 700 }), 'stale');
  assert.equal(await step({ text: 'I would rather not.' }), 'no-decision');
  assert.equal(await step({ text: '{"action":"pay","token":"USDG","amount":450,"to":"' + TO + '"}' }), 'mismatch');
  assert.equal((await ask(PAY(45)[0])).j.error.code, 'ai_receipt_required');
  assert.equal((await ask(PAY(45)[0], { provider: 'other' })).s, 422);
  assert.equal((await call('agent', 'POST', `/api/v1/mandates/${id}/ask`, {}, { authorization: 'Bearer assent_' + '0'.repeat(48) })).s, 401);
});
test('assent, then the same receipt again, then dissent', async () => {
  const [b, d] = PAY(45), ai = await stamp(d), a = await ask(b, ai);
  assert.equal(a.j.answer, 'assent', JSON.stringify(a.j)); assert.equal(a.j.ai.status, 'verified');
  assert.equal((await ask(b, ai)).j.ai.step, 'reused');
  send(45);
  const n = await askPay(400); assert.deepEqual(n.j.rules, ['payment-size', 'daily-total']);
});
test('two asks at once cannot both take the last of a limit', async () => {
  const r = await Promise.all([askPay(100), askPay(100), askPay(100)]);
  assert.equal(r.filter((x) => x.j.answer === 'assent').length, 2, JSON.stringify(r.map((x) => x.j.message)));
  send(100); send(100);
  await watch.tick(); assert.equal(db.all("SELECT * FROM actions WHERE kind='payment'").length, 3);
});
test('trades and calls are read from the chain', async () => {
  const t = await ask({ action: 'trade', side: 'buy', asset: 'NVDA', quantity: 2 }, await stamp({ action: 'buy', asset: 'NVDA', quantity: 2 }));
  assert.equal(t.j.answer, 'assent', JSON.stringify(t.j)); assert.equal(t.j.referencePrice, PRICES.NVDA);
  sim.tx(W, { to: POOL, input: '0x12345678', moves: [['USDG', W, POOL, 260], ['NVDA', POOL, W, 2]] });
  const c = await ask({ action: 'call', contract: APP, selector: '0x4e71d92d' }, await stamp({ action: 'call', contract: APP, function: '0x4e71d92d', value: 0 }));
  assert.equal(c.j.answer, 'assent', JSON.stringify(c.j)); sim.tx(W, { to: APP, input: '0x4e71d92d' }); // moves no token: only the nonce shows it
  await watch.tick(); assert.deepEqual(db.all('SELECT kind FROM actions ORDER BY id').map((x) => x.kind).sort(), ['call', 'payment', 'payment', 'payment', 'trade']);
  watch.label(Date.now() + 5000); assert.equal(db.all("SELECT * FROM actions WHERE label='asked'").length, 5);
});
test('the badge needs time and actions, and one slip ends it', async () => {
  const get = async () => (await call('owner', 'GET', '/api/mandates/' + id)).j;
  assert.equal((await get()).level, null);
  db.run('UPDATE mandates SET created=created-?', 13 * 36e5); assert.equal((await get()).level, 'verified');
  const s = await call('owner', 'POST', `/api/mandates/${id}/share`, { on: true }), rec = await call('x', 'GET', '/api/record/' + s.j.share);
  assert.equal(rec.j.level, 'verified'); assert.equal(rec.j.asks, undefined, 'asks stay private'); assert.equal(rec.j.share, undefined);
  assert.match((await call('x', 'GET', `/badge/${s.j.share}.svg`)).j, /Verified/);
  send(400); await watch.tick(); watch.label(Date.now() + 5000);
  const m = await get(); assert.equal(m.counts['after-dissent'] + m.counts.unasked, 1); assert.equal(m.level, null);
  await call('owner', 'POST', `/api/mandates/${id}/share`, { on: false }); assert.equal((await call('x', 'GET', '/api/record/' + s.j.share)).s, 404);
});
test('a transaction made while Assent was away is a gap, not a pass', async () => {
  sim.tx(W, { to: APP, input: '0x4e71d92d' }); sim.t0 -= 700; await watch.tick(); watch.label(Date.now() + 1e6);
  const g = db.one("SELECT * FROM actions WHERE kind='gap'"); assert.equal(g.label, 'unread');
});
test('when the chain is down there is no answer, and nothing is used up', async () => {
  const [b, d] = PAY(1), ai = await stamp(d), before = db.one('SELECT free_used n FROM accounts').n; await new Promise((r) => setTimeout(r, 2100)); sim.down = true;
  const r = await ask(b, ai); sim.down = false; assert.equal(r.s, 503, JSON.stringify(r.j)); assert.equal(r.j.error.code, 'chain_unavailable'); assert.equal(db.one('SELECT free_used n FROM accounts').n, before);
  assert.notEqual((await ask(b, ai)).j.ai?.step, 'reused');
});
test('admin sets the CA, X and GitHub', async () => {
  assert.equal((await call('x', 'PUT', '/api/admin/site', { ca: TO })).s, 401);
  assert.equal((await call('adm', 'POST', '/api/admin/login', { password: 'wrong' })).s, 401);
  assert.equal((await call('adm', 'POST', '/api/admin/login', { password: 'test-password-1' })).s, 200);
  assert.equal((await call('adm', 'PUT', '/api/admin/site', { ca: '0x12' })).s, 400);
  assert.equal((await call('adm', 'PUT', '/api/admin/site', { x: 'javascript:alert(1)' })).s, 400);
  assert.equal((await call('adm', 'PUT', '/api/admin/site', { ca: TO, x: '@useassent', github: 'useassent' })).s, 200);
  const c = (await call('x', 'GET', '/api/config')).j.site; assert.deepEqual([c.ca, c.x, c.github], [TO, 'https://x.com/useassent', 'https://github.com/useassent']);
  assert.equal((await call('adm', 'GET', '/api/admin/overview')).s, 200);
});
test('paying per ask', async () => {
  const seen = []; let mode = 'ok';
  const fac = http.createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; const j = JSON.parse(b), a = j.paymentPayload.payload.authorization; seen.push([q.headers.authorization, j]); if (mode === 'refuse') { s.end(JSON.stringify({ success: false, errorReason: 'busy' })); return; } sim.used.add((a.from + a.nonce).toLowerCase()); const hash = sim.tx('0x' + 'f'.repeat(40), { to: chain.USDG.address, input: '0xe3ee160e', moves: [['USDG', a.from, mode === 'liar' ? POOL : a.to, 0.05]], logs: [{ address: chain.USDG.address, topics: ['0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5', '0x' + a.from.slice(2).toLowerCase().padStart(64, '0'), a.nonce], data: '0x' }] }); s.end(JSON.stringify({ success: true, transaction: hash })); });
  await new Promise((r) => fac.listen(0, '127.0.0.1', r));
  const payTo = '0x' + 'd'.repeat(40); db.run('UPDATE accounts SET bonus=0');
  assert.equal((await askPay(1)).j.error.code, 'free_asks_used');
  assert.equal((await call('adm', 'PUT', '/api/admin/pay', { payTo, key: 'mk_1', price: 0.05, free: 0 })).s, 200);
  assert.ok(!JSON.stringify((await call('adm', 'GET', '/api/admin/settings')).j).includes('mk_1'), 'the key is never shown again');
  db.setSetting('pay', { ...db.getSetting('pay'), facilitator: `http://127.0.0.1:${fac.address().port}` });
  const r = await askPay(1); assert.equal(r.s, 402); assert.equal(r.j.accepts[0].maxAmountRequired, '50000'); const v2 = JSON.parse(Buffer.from(r.h.get('payment-required'), 'base64')); assert.equal(v2.accepts[0].network, 'eip155:4663');
  const sign = async (value = '50000') => { const now = Math.floor(Date.now() / 1000), a = { from: wallet.address, to: payTo, value, validAfter: '0', validBefore: String(now + 600), nonce: generatePrivateKey() }; const signature = await wallet.signTypedData({ domain: { name: 'Global Dollar', version: '1', chainId: 4663, verifyingContract: chain.USDG.address }, types: { TransferWithAuthorization: [['from', 'address'], ['to', 'address'], ['value', 'uint256'], ['validAfter', 'uint256'], ['validBefore', 'uint256'], ['nonce', 'bytes32']].map(([name, type]) => ({ name, type })) }, primaryType: 'TransferWithAuthorization', message: a }); return Buffer.from(JSON.stringify({ x402Version: 2, accepted: v2.accepts[0], payload: { signature, authorization: a } })).toString('base64'); };
  assert.equal((await askPay(1, {}, { 'payment-signature': await sign('1') })).j.error.code, 'payment_invalid');
  mode = 'refuse'; const h = await sign(); assert.equal((await askPay(1, {}, { 'payment-signature': h })).j.error.code, 'payment_failed');
  mode = 'ok'; const ok = await askPay(1, {}, { 'payment-signature': h }); assert.equal(ok.s, 201, JSON.stringify(ok.j)); assert.ok(ok.h.get('x-payment-response')); assert.equal(seen.at(-1)[0], 'Bearer mk_1');
  assert.equal((await askPay(1, {}, { 'payment-signature': h })).j.error.code, 'payment_used');
  const n = db.one('SELECT count(*) n FROM actions').n; await watch.tick(); assert.equal(db.one("SELECT count(*) n FROM actions WHERE data LIKE '%" + payTo + "%'").n, 0, 'paying Assent is not an action'); assert.ok(n);
  mode = 'liar'; assert.equal((await askPay(1, {}, { 'x-payment': await sign() })).j.error.code, 'payment_failed', 'a facilitator is not believed without the transfer'); fac.close();
});
test('stop, replace the key, delete everything', async () => {
  assert.equal((await call('owner', 'POST', `/api/agents/${agent}/revoke`)).s, 409);
  assert.equal((await call('owner', 'POST', `/api/mandates/${id}/stop`)).s, 200); assert.equal((await askPay(1)).j.error.code, 'mandate_stopped');
  const k = await call('owner', 'POST', `/api/agents/${agent}/key`); assert.equal((await askPay(1)).s, 401); assert.match(k.j.key, /^assent_/);
  assert.equal((await call('owner', 'POST', '/api/me/delete', { confirm: 'delete' })).s, 200); for (const t of ['agents', 'mandates', 'asks', 'actions', 'sessions']) assert.equal(db.one(`SELECT count(*) n FROM ${t}`).n, 0, t);
});
