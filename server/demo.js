// A made-up record, always shown with an "example" label. Every number on it is counted from the rows below.
const H = 3600000;
const W = '0xa9e0000000000000000000000000000000000a9e', TO = '0x6b7b000000000000000000000000000000007957', APP = '0xc0de00000000000000000000000000000000f00d';
const row = (h, kind, data, usd) => ({ h, kind, data, usd });
const pay = (h, n, to = TO) => row(h, 'payment', { token: 'USDG', amount: n, to }, n);
const buy = (h, asset, quantity, usdg, side = 'buy') => row(h, 'trade', { side, asset, quantity, usdg }, usdg);
const call = (h) => row(h, 'call', { contract: APP, selector: '0x4e71d92d', valueEth: 0 }, 0);
const ROWS = [pay(2, 45), buy(5, 'NVDA', 2, 262), pay(9, 12.5), call(12), buy(16, 'AAPL', 1, 241), pay(21, 45), buy(26, 'NVDA', 1, 129, 'sell'), pay(31, 80), call(36), buy(41, 'AMD', 1, 204), pay(45, 18), pay(49, 45)];
export function demo() {
  const now = Math.floor(Date.now() / H) * H, created = now - 52 * H;
  const actions = ROWS.map((r, i) => ({ id: ROWS.length - i, hash: null, kind: r.kind, data: { kind: r.kind, ...r.data }, usd: r.usd, ts: now - r.h * H + 1260000, label: 'asked' }));
  const n = actions.length, counts = { asked: n, 'after-dissent': 0, unasked: 0, unread: 0, waiting: 0 };
  const limits = { trade: { maxPositionPct: 25, perDay: 4, maxDailyLossPct: 5, assets: ['AAPL', 'AMD', 'NVDA'] }, payment: { max: 100, dailyTotal: 250, perDay: 3, tokens: ['USDG'], recipients: [TO] }, call: { maxValueEth: 0, perDay: 2, contracts: [{ address: APP, selectors: ['0x4e71d92d'] }] } };
  return { example: true, agentName: 'Research scout', wallet: W, created, stopped: null, level: 'trusted', counts, total: n, kinds: Object.keys(limits), limits, passport: null, reading: now, askCount: { n: n + 1, dissents: 1 }, standing: { counts, slips: 0, total: n, hours: 52, level: 'trusted', next: null }, actions,
    asks: [{ askId: 'example', answer: 'dissent', kind: 'payment', action: { token: 'USDG', amount: 400, to: TO }, rules: ['payment-size', 'daily-total'], problem: null, message: '$400 is over the $100 limit per payment; $80 of $250 is already spent today.', ai: { status: 'verified' }, created: now - 30.5 * H, used: false }] };
}
