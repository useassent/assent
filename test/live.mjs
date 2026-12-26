// Reads the real enclave and the real chain. Spends nothing, needs no key.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'assent-live-'));
const { enclave, enclaveState } = await import('../server/receipt.js'), c = await import('../server/chain.js'), w = await import('../server/watch.js'), db = await import('../server/db.js');
const e = await enclave(); console.log('enclave', enclaveState());
if (!e.ok) throw new Error('attestation failed: ' + e.bad);
const [nvda, aapl, small] = await Promise.all(['NVDA', 'AAPL', 'AAOI'].map((s) => c.price(c.bySymbol.get(s)))); console.log('prices', { nvda, aapl, small });
// Follow a busy public wallet from a few minutes back and see what the reader makes of it.
const rpc = c.rpc(), head = Number(await rpc.getBlockNumber());
const logs = await rpc.request({ method: 'eth_getLogs', params: [{ address: c.USDG.address, topics: [c.TRANSFER], fromBlock: '0x' + (head - 1500).toString(16), toBlock: '0x' + (head - 200).toString(16) }] });
const froms = [...new Set(logs.map((l) => '0x' + l.topics[1].slice(26)))].slice(0, 40); let picked = [];
for (const a of froms) { if (picked.length >= 3) break; const [now, then, code] = await Promise.all([rpc.getTransactionCount({ address: a }), rpc.getTransactionCount({ address: a, blockNumber: BigInt(head - 1600) }), rpc.getCode({ address: a })]); if (now - then > 0 && now - then < 6 && (!code || code === '0x')) picked.push([a, then, now]); }
db.account(froms[0]); db.run("INSERT INTO agents(id,account,name,created) VALUES('g',1,'live',0)");
picked.forEach(([a, n], i) => db.run('INSERT INTO mandates(id,account,agent,wallet,limits,created,start_block,nonce,nonce_block) VALUES(?,1,?,?,?,?,?,?,?)', 'm' + i, 'g', a, '{}', Date.now(), head - 1600, n, head - 1600));
db.setSetting('cursor', head - 1600); const t = Date.now(); await w.tick(); console.log('read', picked.length, 'wallets in', Date.now() - t, 'ms; own transactions', picked.map(([, a, b]) => b - a));
for (const r of db.all('SELECT mandate,kind,data,round(usd,2) usd FROM actions ORDER BY mandate,block')) console.log(r.mandate, r.kind, r.usd, r.data.slice(0, 170));
if (picked.length) { const h = await c.holdings(picked[0][0]); console.log('holdings', h.equity.toFixed(2), h.items.map((x) => x.asset.symbol)); }
console.log('passport 1 →', await c.passportWallet(1)); process.exit(0);
