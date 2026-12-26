// Writes the Assent mark everywhere it is used: node logos/apply.mjs, then npm run build
// The mark is a coin with the italic A of Instrument Serif (SIL Open Font License) cut out of it. logos/letter.json holds the outline.
import fs from 'node:fs';
const { coin, tile } = JSON.parse(fs.readFileSync('logos/letter.json', 'utf8')), R = 21.8;
const D = `M${R} 0A${R} ${R} 0 1 1 ${-R} 0A${R} ${R} 0 1 1 ${R} 0Z${coin}`;
fs.writeFileSync('server/mark.js', `// The Assent mark, 48 units across, centred on 0 0; fill it with the evenodd rule. Made by logos/apply.mjs\nexport const MARK_D = '${D}';\n`);
if (fs.existsSync('marketing')) fs.writeFileSync('marketing/mark.js', `// Made by logos/apply.mjs\nwindow.MARK_D = '${D}';\n`);
fs.writeFileSync('web/public/mark.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-32 -32 64 64"><rect x="-32" y="-32" width="64" height="64" rx="14" fill="#f0ede6"/><path fill="#0a0a0b" stroke="#0a0a0b" stroke-width=".7" d="${tile}"/></svg>`);
for (const [n, c] of [['white', '#f4f4f2'], ['black', '#0a0a0b']]) fs.writeFileSync(`logos/assent-mark-${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 48 48"><path fill="${c}" fill-rule="evenodd" d="${D}"/></svg>`);
