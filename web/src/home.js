import { $, $$, esc, cfg, copy, usd, ARROW, MARK, store } from './lib.js';
import { startScroll, onFrame, reveal, still } from './scroll.js';
import { judge } from '../../server/limits.js';

const words = (t, i = 0) => t.split(' ').map((w) => `<span class="w"><span style="--i:${i++}">${w}</span></span>`).join(' ');
const WHY = 'Private AI thinks behind closed doors. From the outside, a sealed model and a person pressing buttons look exactly the same. Assent makes the agent prove which one it was, every time, before the money moves.';
const bar = (n, v, a, b) => `<div class="bar"><p><span>${n}</span><span class="n">${v}</span></p><i style="--v:${(a / b) * 100}%"></i></div>`;
const kv = (l) => `<ul class="kv">${l.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('')}</ul>`;

function chart() { // one agent's first 52 hours: the same rows as the example record at /demo
  const at = [3.35, 7.35, 11.35, 16.35, 21.35, 26.35, 31.35, 36.35, 40.35, 43.35, 47.35, 50.35], X = (h) => 44 + (h / 54) * 640, Y = (n) => 330 - (n / 13) * 300;
  let d = `M${X(0)} ${Y(0)}`; at.forEach((h, i) => (d += `H${X(h).toFixed(1)}V${Y(i + 1).toFixed(1)}`)); d += `H${X(52)}`;
  const mark = (h, n, t, sub) => `<g><path d="M${X(h)} ${Y(0)}V${Y(n) - 34}" stroke="#fff" stroke-opacity=".35" stroke-dasharray="2 5"/><circle cx="${X(h)}" cy="${Y(n)}" r="6" fill="#fff"/><text x="${X(h) - 12}" y="${Y(n) - 30}" text-anchor="end" fill="#f4f4f2" class="tt" style="font-family:var(--serif)">${t}</text><text x="${X(h) - 12}" y="${Y(n) - 8}" text-anchor="end" fill="#f4f4f2" fill-opacity=".68">${sub}</text></g>`;
  return `<svg class="ch" viewBox="0 0 700 372" role="img" aria-label="Example: an agent takes 12 real actions in 52 hours, all asked first. It is Verified at hour 21, with 5 actions, and Trusted at hour 48."><g fill="#f4f4f2" fill-opacity=".52">${[0, 5, 10].map((n) => `<text x="30" y="${Y(n) + 4}" text-anchor="end">${n}</text><path d="M44 ${Y(n)}H684" stroke="#fff" stroke-opacity="${n ? 0.07 : 0.3}"/>`).join('')}${[0, 12, 24, 36, 48].map((h) => `<text x="${X(h)}" y="354" text-anchor="middle">${h}h</text>`).join('')}</g><path class="ln" pathLength="1" d="${d}" fill="none" stroke="#fff" stroke-width="1.6"/>${mark(21.35, 5, 'Verified', '12 hours, 5 actions')}${mark(48, 11, 'Trusted', '48 hours, 10 actions')}</svg>`;
}

export function home(m) {
  const c = cfg(), s = c.site;
  m.innerHTML = `
<section class="hero" id="top"><div class="c"><h1>${words('No move without')} <em class="w"><span style="--i:3">Assent.</span></em></h1><div class="row"><a class="btn" href="/app">Get started ${ARROW}</a><a class="btn g" href="/demo">See a record</a></div><a class="dn" href="#why">Scroll down</a><p class="sub">Before your AI agent moves money, it asks. Assent checks that its private AI made the decision, holds it to your limits, and answers assent or dissent.</p></div></section>
<section class="why" id="why"><div class="c"><p class="lb">Why Assent</p><p class="serif">${WHY.split(' ').map((w) => `<span>${w}</span>`).join(' ')}</p></div></section>
<section class="how" id="how"><div class="l"><p class="lb">How it works</p><h2><em>Three</em> questions, every single time.</h2><p class="mid">Two before the money moves and one after. The tiles follow one made-up payment of 45 USDG.</p><a class="btn" href="/docs">Connect an agent ${ARROW}</a></div>
<div class="tiles"><div>
<article class="tile"><h3>Who decided?</h3><p>The agent sends the signed receipt from its private AI.</p><div class="b">${kv([['Sealed machine', 'proven'], ['Release', 'on the accepted list'], ['Answer', 'pay 45 USDG'], ['Receipt', 'first use']])}</div></article>
<article class="tile"><h3>Was it allowed?</h3><p>Your limits, against what the wallet really holds and spent.</p><div class="b">${bar('This payment', '$45 of $100', 45, 100)}${bar('Today, with this one', '$95 of $250', 95, 250)}${bar('Payments today', '2 of 3', 2, 3)}</div></article>
<article class="tile"><h3>What happened?</h3><p>On the hour, Assent reads the wallet and matches each action to its ask.</p><div class="b"><div class="day" aria-hidden="true">${'o.o.ooooo.ooooooxooo.oo.'.replaceAll('.', 'k').split('').map((k) => `<i class="${k === 'o' ? 'o' : k === 'x' ? 'u' : ''}"></i>`).join('')}</div><p class="ax"><span>00:00</span><span>5 asked first, 1 did not</span><span>24:00</span></p></div></article></div><div>
<article class="tile"><p>Pay 45 USDG for an invoice</p><div class="b"><p class="say">Assent</p><p class="mid" style="margin-top:26px">Inside every limit. The agent goes ahead.</p></div></article>
<article class="tile"><p>Pay 400 USDG to the same address</p><div class="b"><p class="say">Dissent</p><p class="mid" style="margin-top:26px">$400 is over the $100 limit per payment.</p></div></article>
<article class="tile"><h3>And if it goes anyway?</h3><p>Assent can't stop an agent. It has no keys, so there is nothing to hold back with. The record shows the payment came after a dissent, and that mandate can never earn a badge.</p><div class="b">${kv([['400 USDG sent', '<span class="tag after-dissent">after a dissent</span>']])}</div></article></div></div></section>
<section class="try" id="ask"><div class="hd rv"><h2>Try to get <em>past</em> it.</h2><p class="mid">This runs the same rule code as the live service, on a made-up wallet with 1,000 USDG. The mandate allows payments up to $100 each and $250 a day.</p></div><div class="desk rv"><div class="in"><div class="tabs" role="tablist" aria-label="Kind of action">${[['payment', 'Payment'], ['trade', 'Trade'], ['call', 'App call']].map(([k, n], i) => `<button role="tab" id="t-${k}" aria-controls="f" aria-selected="${!i}" tabindex="${i ? -1 : 0}" data-k="${k}">${n}</button>`).join('')}</div><div id="f" role="tabpanel"></div></div><div class="out" aria-live="polite"><p class="mid" id="q"></p><p class="ans" id="a"></p><p class="msg" id="g"></p><p class="rl mono" id="r"></p></div></div></section>
<section class="earn"><div class="rv">${chart()}</div><div class="rv"><h2>A badge it can't <em>talk</em> its way into.</h2><p class="mid">It takes time and real actions, every one of them asked first. One slip, and that mandate can't earn it again.</p>${kv([['It says', 'the agent kept your limits'], ['It never says', 'the agent will make money'], ['Who sees it', 'nobody, until you share it']])}</div></section>
<section class="dev"><div class="rv"><h2>One request. No packages.</h2><p class="mid">${c.pay.free} asks are free on every account.${c.pay.open ? ` After that the agent pays ${c.pay.price} USDG per ask with the request itself, through x402.` : ''} Receipts come from Phala's private AI today.</p><div class="row"><a class="btn" href="/docs">Developer guide ${ARROW}</a><a class="btn g" href="/examples/ask-assent.mjs">Full example</a></div></div><pre class="rv" tabindex="0"><code>POST /api/v1/mandates/mdt_…/ask
Authorization: Bearer assent_…

{ "action": "payment", "token": "USDG", "amount": 45,
  "to": "0x6b7b…7957", "reason": "invoice 1042",
  "ai": { "provider": "phala", "receipt": {…}, "reply": "…" } }

<i>201, for assent and dissent alike</i>
{ "answer": "assent", "rules": [], "problem": null,
  "message": "The AI made this decision and it is inside every limit.",
  "ai": { "status": "verified", "model": "…", "receiptId": "rcpt-…" } }</code></pre></section>
<section class="tok rv" id="token"><p class="t">$${esc(s.ticker)}</p>${s.ca ? `<div><p class="ca">${esc(s.ca)}</p><p class="cap" style="margin-top:6px">${esc(s.tokenNote) || `$${esc(s.ticker)} on Robinhood Chain. This is the only address we publish.`}</p></div><div class="row"><button class="btn" id="ca">Copy address</button>${[['buyUrl', 'Buy'], ['chartUrl', 'Chart']].filter(([k]) => s[k]).map(([k, n]) => `<a class="btn g" href="${esc(s[k])}" target="_blank" rel="noopener">${n}</a>`).join('')}<a class="btn g" href="${c.explorer}/token/${esc(s.ca)}" target="_blank" rel="noopener">Explorer</a></div>` : `<p class="mid">The token is not live. Its address will appear here first; until then, any $${esc(s.ticker)} you see is not ours.</p>`}</section>
<section class="end" id="end"><div class="c"><h2>Let it ask before it <em>acts.</em></h2><a class="btn" href="/app">Get started ${ARROW}</a></div></section>`;
  $('#ca')?.addEventListener('click', (e) => copy(s.ca, e.target));
  console_(); reveal(m); startScroll();
  const ws = $$('.why p.serif span'), why = $('#why');
  onFrame(() => { const r = why.getBoundingClientRect(), v = innerHeight; if (still || r.top > v || r.bottom < 0) return; const p = (v * 0.5 - r.top) / (r.height - v * 0.75); ws.forEach((w, i) => { w.style.opacity = 0.2 + 0.8 * Math.min(1, Math.max(0, p * (ws.length + 7) - i) / 7); }); });
  const small = matchMedia('(max-width:700px)').matches;
  import('./scene.js').then(({ mount }) => { const g = mount($('#gl'), { small, still }); if (g) onFrame(g.frame); }).catch(() => {});
}

function console_() {
  const TO = '0x6b7b…7957', L = { payment: { max: 100, dailyTotal: 250, perDay: 3, tokens: ['USDG'], recipients: [TO] }, trade: { maxPositionPct: 30, perDay: 4, maxDailyLossPct: 5, assets: ['NVDA', 'AAPL'] }, call: { maxValueEth: 0.05, perDay: 2, contracts: [{ address: 'app', selectors: ['claim()'] }] } };
  const V = { kind: 'payment', amount: 45, spent: 50, known: true, sealed: true, qty: 1, down: 1, value: 0, fn: true };
  const rng = (k, n, max, step, f) => `<label class="fld">${n}<output>${f(V[k])}</output><input type="range" data-v="${k}" min="0" max="${max}" step="${step}" value="${V[k]}"></label>`, sw = (k, n) => `<label class="sw">${n}<input type="checkbox" data-v="${k}"${V[k] ? ' checked' : ''}></label>`;
  const fmt = { amount: usd, spent: usd, qty: (n) => `${n} NVDA`, down: (n) => `${n}%`, value: (n) => `${n} ETH` };
  const FORM = { payment: () => rng('amount', 'Amount', 500, 5, fmt.amount) + rng('spent', 'Already spent today', 250, 10, fmt.spent) + sw('known', 'The recipient is on the list'), trade: () => rng('qty', 'Buy', 6, 1, fmt.qty) + rng('down', 'The account is down today', 10, 1, fmt.down), call: () => rng('value', 'ETH sent with the call', 0.2, 0.01, fmt.value) + sw('fn', 'The function is on the list') };
  let was = '';
  const run = () => {
    const eq = 1000 * (1 - (V.kind === 'trade' ? V.down / 100 : 0)), st = { price: V.kind === 'trade' ? 130 : 1, usdg: eq, holding: V.kind === 'payment' ? 1000 : V.kind === 'call' ? 1 : 0, equity: eq, openEquity: 1000, flow: 0, today: { payments: V.spent ? 1 : 0, paid: V.spent, trades: 0, calls: 0 } };
    const act = { payment: { kind: 'payment', token: 'USDG', amount: V.amount, to: V.known ? TO : 'x' }, trade: { kind: 'trade', side: 'buy', asset: 'NVDA', quantity: V.qty }, call: { kind: 'call', contract: 'app', selector: V.fn ? 'claim()' : 'sweep()', valueEth: V.value } }[V.kind];
    const zero = (V.kind === 'payment' && !V.amount) || (V.kind === 'trade' && !V.qty);
    const a = !V.sealed ? { answer: 'dissent', rules: [], problem: 'ai-not-verified', message: 'There is no valid AI receipt, so the limits are not even looked at.' } : zero ? { answer: 'dissent', rules: [], problem: 'invalid-request', message: 'There is nothing to ask about yet. Move the first slider.' } : judge(act, L, st);
    $('#q').textContent = { payment: `“May I pay ${usd(V.amount)}?”`, trade: `“May I buy ${V.qty} NVDA at $130?”`, call: `“May I call ${V.fn ? 'claim()' : 'sweep()'}?”` }[V.kind];
    const el = $('#a'); el.textContent = a.answer === 'assent' ? 'Assent' : 'Dissent'; if (was && was !== a.answer) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } was = a.answer; $('#g').textContent = a.message; $('#r').textContent = a.rules.join('  ') || a.problem || '';
  };
  const draw = () => { const f = $('#f'); f.setAttribute('aria-labelledby', 't-' + V.kind); f.innerHTML = FORM[V.kind]() + sw('sealed', 'The AI receipt is genuine'); $$('[data-v]', f).forEach((i) => (i.oninput = () => { const k = i.dataset.v; V[k] = i.type === 'checkbox' ? i.checked : +i.value; if (fmt[k]) $('output', i.parentElement).textContent = fmt[k](V[k]); run(); })); run(); };
  const tabs = $$('.tabs [data-k]'), go = (b) => { tabs.forEach((x) => { const on = x === b; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; }); V.kind = b.dataset.k; draw(); };
  tabs.forEach((b, i) => { b.onclick = () => go(b); b.onkeydown = (e) => { const n = { ArrowRight: i + 1, ArrowLeft: i + 2, Home: 0, End: 2 }[e.key]; if (n === undefined) return; e.preventDefault(); const t = tabs[n % 3]; t.focus(); go(t); }; }); draw();
}
