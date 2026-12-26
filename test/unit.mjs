import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assent-unit-'));
const { judge } = await import('../server/limits.js');
const { decision, matches } = await import('../server/receipt.js');
const { classify, fits } = await import('../server/watch.js');
const { USDG, bySymbol, TRANSFER } = await import('../server/chain.js');

const base = { price: 130, usdg: 1000, holding: 0, equity: 1000, openEquity: 1000, flow: 0, today: { trades: 0, payments: 0, calls: 0, paid: 0 } };
const L = { trade: { maxPositionPct: 30, perDay: 2, maxDailyLossPct: 5, assets: ['NVDA'] }, payment: { max: 100, dailyTotal: 250, perDay: 3, tokens: ['USDG'], recipients: ['0xaa'] }, call: { maxValueEth: 0.1, perDay: 1, contracts: [{ address: '0xcc', selectors: ['0x11111111'] }] } };
const buy = { kind: 'trade', side: 'buy', asset: 'NVDA', quantity: 2 }, pay = { kind: 'payment', token: 'USDG', amount: 45, to: '0xaa' }, S = (o) => ({ ...base, ...o, today: { ...base.today, ...o?.today } });

test('trades: size, count, loss, list, price, balance', () => {
  assert.equal(judge(buy, L, S()).answer, 'assent');
  assert.deepEqual(judge({ ...buy, quantity: 3 }, L, S()).rules, ['position-size']);
  assert.deepEqual(judge(buy, L, S({ holding: 1 })).rules, ['position-size']);
  assert.deepEqual(judge(buy, L, S({ today: { trades: 2 } })).rules, ['trades-per-day']);
  assert.deepEqual(judge(buy, L, S({ equity: 940 })).rules, ['daily-loss']);
  assert.equal(judge(buy, L, S({ equity: 940, flow: -60 })).answer, 'assent', 'a payment out is not a loss');
  assert.equal(judge({ ...buy, side: 'sell' }, L, S({ equity: 900, holding: 5 })).answer, 'assent', 'selling stays possible after a loss');
  assert.deepEqual(judge({ ...buy, asset: 'AAPL' }, L, S()).rules, ['asset-not-allowed']);
  assert.equal(judge({ ...buy, expectedPrice: 140 }, L, S()).problem, 'price-off');
  assert.equal(judge(buy, L, S({ price: null })).problem, 'no-price');
  assert.equal(judge(buy, L, S({ usdg: 100 })).problem, 'not-enough');
  assert.equal(judge(buy, { payment: L.payment }, S()).problem, 'not-allowed');
});
test('payments: size, total, count, recipient, token', () => {
  const p = S({ price: 1, holding: 1000 });
  assert.equal(judge(pay, L, p).answer, 'assent');
  assert.equal(judge({ ...pay, amount: 100 }, L, p).answer, 'assent', 'exactly at the limit is inside it');
  assert.deepEqual(judge({ ...pay, amount: 400 }, L, p).rules, ['payment-size', 'daily-total']);
  assert.deepEqual(judge(pay, L, S({ price: 1, holding: 1000, today: { paid: 210 } })).rules, ['daily-total']);
  assert.deepEqual(judge(pay, L, S({ price: 1, holding: 1000, today: { payments: 3 } })).rules, ['payments-per-day']);
  assert.deepEqual(judge({ ...pay, to: '0xbb', token: 'NVDA' }, L, p).rules, ['token-not-allowed', 'recipient-not-allowed']);
  assert.equal(judge(pay, L, S({ price: 1, holding: 10 })).problem, 'not-enough');
});
test('calls: contract, function, value, count', () => {
  const c = { kind: 'call', contract: '0xcc', selector: '0x11111111', valueEth: 0 };
  assert.equal(judge(c, L, S()).answer, 'assent');
  assert.deepEqual(judge({ ...c, contract: '0xdd' }, L, S()).rules, ['contract-not-allowed']);
  assert.deepEqual(judge({ ...c, selector: null }, L, S()).rules, ['function-not-allowed']);
  assert.deepEqual(judge({ ...c, valueEth: 1 }, L, S({ holding: 5, today: { calls: 1 } })).rules, ['call-value', 'calls-per-day']);
});
test('reads the decision out of a reply', () => {
  assert.deepEqual(decision('thinking {"x":1} ok {"action":"buy","note":"a } in text","quantity":2} {"action":"sell"}'), { action: 'buy', note: 'a } in text', quantity: 2 });
  assert.equal(decision('no json here {'), null);
  assert.ok(matches({ action: 'pay', token: 'usdg', amount: 45.3, to: '0xAA' }, pay));
  assert.ok(!matches({ action: 'pay', token: 'USDG', amount: 46, to: '0xaa' }, pay));
  assert.ok(!matches({ action: 'pay', token: 'USDG', amount: '45', to: '0xaa' }, pay), 'amounts are numbers');
  assert.ok(!matches({ action: 'sell', asset: 'NVDA', quantity: 2 }, buy));
});
test('reads what a transaction meant', () => {
  const W = '0x' + '1'.repeat(40), X = '0x' + '2'.repeat(40), N = bySymbol.get('NVDA'), pad = (a) => '0x' + a.slice(2).padStart(64, '0');
  const log = (a, f, t, n) => ({ address: a.address, topics: [TRANSFER, pad(f), pad(t)], data: '0x' + (BigInt(Math.round(n * 1e6)) * 10n ** BigInt(a.decimals - 6)).toString(16) });
  const T = (o) => ({ from: W, to: X, input: '0x12345678', value: 0n, ...o }), R = (...logs) => ({ status: 'success', logs });
  assert.equal(classify(W, T(), R(log(USDG, W, X, 260), log(N, X, W, 2))).side, 'buy');
  assert.equal(classify(W, T(), R(log(N, W, X, 2), log(USDG, X, W, 260))).side, 'sell');
  assert.deepEqual(classify(W, T({ to: USDG.address, input: '0xa9059cbb' + '0'.repeat(128) }), R(log(USDG, W, X, 45))), { kind: 'payment', token: 'USDG', to: X, amount: 45 });
  assert.equal(classify(W, T({ from: X }), R(log(USDG, W, X, 45))).kind, 'payment', 'a relayed payment still counts');
  assert.equal(classify(W, T({ from: X }), R(log(USDG, X, W, 45))).kind, 'deposit');
  assert.equal(classify(W, T(), R(log(USDG, W, X, 45))).kind, 'call');
  assert.equal(classify(W, T({ to: USDG.address, input: '0x095ea7b3' + '0'.repeat(128) }), R()), null);
  assert.equal(classify(W, T({ input: '0x', value: 5n }), R()).kind, 'other');
  assert.equal(classify(W, T({ input: '0xa9059cbb' + '0'.repeat(128) }), R()).kind, 'other', 'a token that is not followed');
  assert.equal(classify(W, T(), { status: 'reverted', logs: [] }), null);
  assert.ok(fits({ ...buy, quantity: 2.05 }, { kind: 'trade', side: 'buy', asset: 'NVDA', quantity: 2 }));
  assert.ok(!fits({ ...buy, quantity: 2.2 }, { kind: 'trade', side: 'buy', asset: 'NVDA', quantity: 2 }));
});
