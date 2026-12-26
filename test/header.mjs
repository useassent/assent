// node test/header.mjs <out>: the X, Copy CA and GitHub buttons in the header, with stand-in links
import { chromium } from 'playwright-core'; import fs from 'node:fs';
const out = process.argv[2] || 'shots', O = process.env.O || 'http://localhost:5600', CA = '0x' + '12'.repeat(20); fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'chrome' }); let bad = 0;
const run = async (width, full) => {
  const c = await b.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] }), g = await c.newPage(), errs = []; g.on('pageerror', (e) => errs.push(e.message));
  await g.route('**/api/config', async (r) => { const q = await r.fetch(), j = await q.json(); Object.assign(j.site, full ? { ca: CA, x: 'https://x.com/a', github: 'https://github.com/a' } : { ca: '', x: '', github: '' }); await r.fulfill({ response: q, json: j }); });
  await g.goto(O + '/docs'); await g.waitForSelector('.act');
  const m = await g.evaluate(() => { const r = [...document.querySelectorAll('.logo, header.nav nav, .act > *, h1')].map((e) => e.getBoundingClientRect()); const hit = r.some((a, i) => r.some((z, k) => k > i && a.left < z.right - 1 && z.left < a.right - 1 && a.top < z.bottom - 1 && z.top < a.bottom - 1)); return { n: document.querySelectorAll('.act > *').length, over: document.documentElement.scrollWidth - innerWidth, hit, cut: r.some((a) => a.right > innerWidth || a.left < 0) }; });
  const label = full ? await g.evaluate(() => { const e = document.querySelector('#nca'); return e.querySelector('span').offsetWidth ? e.innerText.replace(/\s+/g, ' ') : ''; }) : ''; let said = '-', clip = '-'; await g.screenshot({ path: `${out}/header-${width}-${full ? 'full' : 'empty'}.png`, clip: { x: 0, y: 0, width, height: 150 } });
  if (full) { await g.click('#nca'); await g.waitForTimeout(150); said = await g.evaluate(() => document.querySelector('#nca span').textContent); clip = await g.evaluate(() => navigator.clipboard.readText()); }
  const ok = m.n === (full ? 4 : 1) && !m.over && !m.hit && !m.cut && !errs.length && (!full || (said === 'Copied' && clip === CA && /^\$\w+ 0x1212…1212$/.test(label))); if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', width, full ? 'full' : 'empty', JSON.stringify(m), label, said, clip === CA, errs); await c.close();
};
for (const w of [1440, 1260, 1100, 1000, 768, 390, 360, 320]) await run(w, true); await run(1440, false);
await b.close(); process.exit(bad ? 1 : 0);
