import { $, esc, cfg, loadCfg, MARK, ARROW, toast, post, short, store, copy } from './lib.js';
document.documentElement.classList.add('js');
const P = location.pathname.replace(/(.)\/$/, '$1'), home = P === '/', inApp = P.startsWith('/app');
await loadCfg().catch(() => {});
const c = cfg() || { site: { ticker: 'ASSENT' }, pay: {}, stocks: [], levels: [] }, s = c.site;
const links = home ? [['#how', 'How it works'], ['#ask', 'Try it'], ['/docs', 'Developers']] : inApp && c.me ? [['/app', 'Mandates'], ['/app/agents', 'Agents'], ['/app/settings', 'Account']] : [['/#how', 'How it works'], ['/demo', 'Example'], ['/docs', 'Developers']];
const socials = [['x', 'X'], ['github', 'GitHub'], ['telegram', 'Telegram']].filter(([k]) => s[k]).map(([k, n]) => `<a href="${esc(s[k])}" target="_blank" rel="noopener">${n}</a>`).join('');
const ICON = {
  x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z"/></svg>',
  github: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57L9 21.07c-3.34.72-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.08-.74.09-.73.09-.73 1.2.09 1.83 1.24 1.83 1.24 1.08 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.63-5.48 5.92.42.36.81 1.1.81 2.22l-.01 3.29c0 .31.2.69.82.57A12 12 0 0 0 12 .3"/></svg>',
  ca: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8.5" y="8.5" width="12" height="12" rx="2.2"/><path d="M15.5 8.5V5.7a2.2 2.2 0 0 0-2.2-2.2H5.7a2.2 2.2 0 0 0-2.2 2.2v7.6a2.2 2.2 0 0 0 2.2 2.2h2.8"/></g></svg>',
};
// Each one shows only once it is filled in under Admin
const out = (k, n) => (s[k] ? `<a class="btn g ic" href="${esc(s[k])}" target="_blank" rel="noopener" aria-label="Assent on ${n}" title="${n}">${ICON[k]}</a>` : '');
const quick = out('x', 'X') + (s.ca ? `<button class="btn g ic ca" id="nca" type="button" aria-label="Copy the $${esc(s.ticker)} contract address" title="${esc(s.ca)}"><b>$${esc(s.ticker)}</b><span>${esc(short(s.ca))}</span>${ICON.ca}</button>` : '') + out('github', 'GitHub');
$('#app').innerHTML = `${s.banner ? `<a class="ban"${s.bannerUrl ? ` href="${esc(s.bannerUrl)}" target="_blank" rel="noopener"` : ''}>${esc(s.banner)}</a>` : ''}
<div class="back"></div>${home ? '<canvas id="gl" aria-hidden="true"></canvas>' : ''}
<header class="nav"><a class="logo" href="/" aria-label="Assent, home">${MARK}<span>Assent.</span></a><nav aria-label="Main">${links.map(([h, n]) => `<a href="${h}"${h === P ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav>${inApp && c.me ? '<a class="btn" href="/app/new">New mandate</a>' : `<div class="act">${quick}<a class="btn" href="/app">${c.me ? 'Open app' : 'Get started'}</a></div>`}</header>
<main id="main"></main>
<footer class="ft"><div class="a"><p class="serif">It asks first.<br><span class="mid">Then it moves money.</span></p><nav aria-label="Footer"><a href="/app">App</a><a href="/demo">Example record</a><a href="/docs">Developers</a><a href="/llms.txt">llms.txt</a>${socials}${s.email ? `<a href="mailto:${esc(s.email)}">Email</a>` : ''}<a href="/terms">Terms</a><a href="/privacy">Privacy</a></nav></div><div class="z"><span>© 2026 Assent</span><span>Assent holds no keys and no funds, and cannot stop a transaction. Not investment advice.</span></div></footer>`;
$('#nca')?.addEventListener('click', (e) => copy(s.ca, $('span', e.currentTarget)));
const nav = $('header.nav'), lit = () => nav.classList.toggle('on', scrollY > 30); addEventListener('scroll', lit, { passive: true }); lit();
const m = $('#main');
if (!cfg()) m.innerHTML = '<div class="pg gate"><h1>No connection.</h1><p class="mid">Assent could not be reached. Reload the page to try again.</p></div>';
else if (home) (await import('./home.js')).home(m);
else if (inApp) (await import('./app.js')).app(m, P);
else if (P === '/demo' || P.startsWith('/record/')) (await import('./record.js')).page(m, P);
else (await import('./docs.js')).docs(m, P);
