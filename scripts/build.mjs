import { build } from 'esbuild'; import fs from 'node:fs'; import { createHash } from 'node:crypto';
const O = 'web/dist'; fs.rmSync(O, { recursive: true, force: true }); fs.cpSync('web/public', O, { recursive: true });
const o = { bundle: true, minify: true, target: 'es2022', logLevel: 'warning', outdir: O };
await Promise.all([build({ ...o, entryPoints: { main: 'web/src/main.js', admin: 'web/admin/admin.js' }, format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]' }), build({ ...o, entryPoints: ['web/src/style.css'], loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]-[hash]' })]);
// The entry files keep their names, so the pages ask for them by content: a cached main.js would look for chunks that are gone
const tag = (f) => createHash('sha256').update(fs.readFileSync(`${O}/${f}`)).digest('hex').slice(0, 10);
for (const [from, to] of [['web/index.html', 'index.html'], ['web/admin/admin.html', 'admin.html']]) fs.writeFileSync(`${O}/${to}`, fs.readFileSync(from, 'utf8').replace(/((?:src|href)="\/)((?:main|admin)\.js|style\.css)"/g, (_, a, f) => `${a}${f}?v=${tag(f)}"`));
console.log('built:', ['main.js', 'admin.js', 'style.css'].map((f) => `${f} ${Math.round(fs.statSync(`${O}/${f}`).size / 1024)} KB`).join(', '));
