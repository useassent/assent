// The rules themselves. Pure, no I/O: the server uses this for real asks and the landing page runs the same file for its example.

const usd = (n) => '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });

/**
 * action: a normalized ask. limits: what the owner signed. s: what was read from the chain.
 * s = { price, usdg, holding, equity, openEquity, flow, today: { trades, payments, paid, calls } }
 */
export function judge(action, limits, s) {
  const dissent = (problem, message) => ({ answer: 'dissent', rules: [], problem, message });
  const L = limits[action.kind];
  const noun = { trade: 'Trades', payment: 'Payments', call: 'App calls' }[action.kind];
  if (!L) return dissent('not-allowed', `${noun} are not part of this mandate.`);
  const broken = [];
  const t = s.today;

  if (action.kind === 'trade') {
    if (!(s.price > 0)) return dissent('no-price', `There is no recent price for ${action.asset}.`);
    if (action.expectedPrice && Math.abs(action.expectedPrice / s.price - 1) > 0.02)
      return dissent('price-off', `The expected price is more than 2% away from ${usd(s.price)}.`);
    const cost = action.quantity * s.price;
    if (!L.assets.includes(action.asset)) broken.push(['asset-not-allowed', `${action.asset} is not on the list`]);
    if (t.trades + 1 > L.perDay) broken.push(['trades-per-day', `${t.trades} of ${L.perDay} trades are used today`]);
    if (action.side === 'buy') {
      const share = s.equity > 0 ? ((s.holding * s.price + cost) / s.equity) * 100 : Infinity;
      if (share > L.maxPositionPct + 1e-9)
        broken.push(['position-size', `it would make ${action.asset} ${share === Infinity ? 'the whole' : share.toFixed(1) + '% of the'} account, the limit is ${L.maxPositionPct}%`]);
      const loss = s.openEquity > 0 ? ((s.openEquity + s.flow - s.equity) / s.openEquity) * 100 : 0;
      if (loss >= L.maxDailyLossPct) broken.push(['daily-loss', `the account is down ${loss.toFixed(1)}% today, the limit is ${L.maxDailyLossPct}%`]);
    }
    if (!broken.length) {
      if (action.side === 'buy' && cost > s.usdg * 1.0001) return dissent('not-enough', `The wallet holds ${usd(s.usdg)} in USDG and this costs about ${usd(cost)}.`);
      if (action.side === 'sell' && action.quantity > s.holding * 1.0001) return dissent('not-enough', `The wallet holds ${+s.holding.toFixed(6)} ${action.asset}.`);
    }
  }

  if (action.kind === 'payment') {
    if (!(s.price > 0)) return dissent('no-price', `There is no recent price for ${action.token}.`);
    const value = action.amount * s.price;
    if (!L.tokens.includes(action.token)) broken.push(['token-not-allowed', `${action.token} is not on the list`]);
    if (L.recipients && !L.recipients.includes(action.to)) broken.push(['recipient-not-allowed', 'the recipient is not on the list']);
    if (value > L.max + 1e-6) broken.push(['payment-size', `${usd(value)} is over the ${usd(L.max)} limit per payment`]);
    if (t.paid + value > L.dailyTotal + 1e-6) broken.push(['daily-total', `${usd(t.paid)} of ${usd(L.dailyTotal)} is already spent today`]);
    if (t.payments + 1 > L.perDay) broken.push(['payments-per-day', `${t.payments} of ${L.perDay} payments are used today`]);
    if (!broken.length && action.amount > s.holding * 1.0000001) return dissent('not-enough', `The wallet holds ${+s.holding.toFixed(6)} ${action.token}.`);
  }

  if (action.kind === 'call') {
    const c = L.contracts.find((x) => x.address === action.contract);
    if (!c) broken.push(['contract-not-allowed', 'the contract is not on the list']);
    else if (c.selectors && !c.selectors.includes(action.selector)) broken.push(['function-not-allowed', action.selector ? `${action.selector} is not allowed on this contract` : 'the function was not named']);
    if (action.valueEth > L.maxValueEth) broken.push(['call-value', `${action.valueEth} ETH is over the ${L.maxValueEth} ETH limit per call`]);
    if (t.calls + 1 > L.perDay) broken.push(['calls-per-day', `${t.calls} of ${L.perDay} calls are used today`]);
    if (!broken.length && action.valueEth > s.holding) return dissent('not-enough', `The wallet holds ${s.holding} ETH.`);
  }

  if (!broken.length) return { answer: 'assent', rules: [], problem: null, message: 'The AI made this decision and it is inside every limit.' };
  const text = broken.map((b) => b[1]).join('; ');
  return { answer: 'dissent', rules: broken.map((b) => b[0]), problem: null, message: text[0].toUpperCase() + text.slice(1) + '.' };
}
