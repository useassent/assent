// Writes the chosen mark (D) everywhere it is used: node logos/apply.mjs, then npm run build
import fs from 'node:fs';
const T = Math.PI * 2, f = (n) => String(+n.toFixed(2)), pt = (r, a) => `${f(r * Math.sin(a))} ${f(-r * Math.cos(a))}`;
function mark(thin, thick, dot) { // blades go from thick to thin around the circle, like light falling on the plates
  let d = ''; const N = 10, r0 = 8.4, r1 = 22, tw = 0.55;
  for (let i = 0; i < 16; i++) { const k = 0.5 - Math.cos((i / 16 - 0.62) * T) / 2, wm = thin + (thick - thin) * (1 - k), L = [], R = [];
    for (let j = 0; j <= N; j++) { const u = j / N, r = r0 + (r1 - r0) * u, c = (i / 16) * T + tw * u * (0.4 + 0.6 * u), w = u < 0.62 ? 0.6 + (wm - 0.6) * Math.sin((u / 0.62) * Math.PI / 2) : 0.45 + (wm - 0.45) * Math.cos(((u - 0.62) / 0.38) * Math.PI / 2); L.push(pt(r, c - w / 2 / r)); R.unshift(pt(r, c + w / 2 / r)); }
    d += `M${L.join('L')}L${R.join('L')}Z`; }
  return d + `M${dot} 0A${dot} ${dot} 0 1 1 ${-dot} 0A${dot} ${dot} 0 1 1 ${dot} 0Z`;
}
const D = mark(1, 3.5, 3), SMALL = mark(1.9, 3.7, 3.6);
fs.writeFileSync('server/mark.js', `// The Assent mark, 48 units across, centred on 0 0. Made by logos/apply.mjs\nexport const MARK_D = '${D}';\n`);
if (fs.existsSync('marketing')) fs.writeFileSync('marketing/mark.js', `// Made by logos/apply.mjs\nwindow.MARK_D = '${D}';\n`);
fs.writeFileSync('web/public/mark.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-32 -32 64 64"><rect x="-32" y="-32" width="64" height="64" rx="14" fill="#0a0a0b"/><path fill="#f4f4f2" transform="scale(1.08)" d="${SMALL}"/></svg>`);
fs.writeFileSync('logos/assent-mark-white.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 48 48"><path fill="#f4f4f2" d="${D}"/></svg>`);
fs.writeFileSync('logos/assent-mark-black.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 48 48"><path fill="#0a0a0b" d="${D}"/></svg>`);
