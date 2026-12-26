import { build } from 'esbuild'; import fs from 'node:fs';
const O = 'web/dist'; fs.rmSync(O, { recursive: true, force: true }); fs.cpSync('web/public', O, { recursive: true });
const o = { bundle: true, minify: true, target: 'es2022', logLevel: 'warning', outdir: O };
await Promise.all([build({ ...o, entryPoints: { main: 'web/src/main.js', admin: 'web/admin/admin.js' }, format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]' }), build({ ...o, entryPoints: ['web/src/style.css'], loader: { '.woff2': 'file', '.woff': 'empty' }, assetNames: 'fonts/[name]-[hash]' })]);
fs.copyFileSync('web/index.html', O + '/index.html'); fs.copyFileSync('web/admin/admin.html', O + '/admin.html');
console.log('built:', ['main.js', 'admin.js', 'style.css'].map((f) => `${f} ${Math.round(fs.statSync(`${O}/${f}`).size / 1024)} KB`).join(', '));
