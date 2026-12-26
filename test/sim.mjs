// A small in-memory Robinhood Chain and a stand-in AI gateway, so the whole server can be tested without money or network.
import crypto from 'node:crypto';
import { verifyMessage } from 'viem';
import { jcsBytes, hashBody } from '@phala/aci-verifier';
import { USDG, bySymbol, TRANSFER } from '../server/chain.js';

const pad = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0'), h = () => '0x' + crypto.randomBytes(32).toString('hex');
export const PRICES = { NVDA: 130, AAPL: 240 };
export class Sim {
  constructor() { this.head = 1000000; this.t0 = Math.floor(Date.now() / 1000) - this.head / 10; this.txs = []; this.bal = new Map(); this.keep = 6000; this.used = new Set(); this.down = false; }
  time(b) { return BigInt(Math.floor(this.t0 + Number(b) / 10)); }
  sync() { this.head = Math.floor((Date.now() / 1000 - this.t0) * 10) + 30; }
  set(w, s, n) { this.bal.set(w.toLowerCase() + s, n); } get(w, s) { return this.bal.get(w.toLowerCase() + s) || 0; }
  /** moves: [symbol, from, to, amount] */
  tx(from, { to, input = '0x', value = 0n, moves = [], logs = [], status = 'success' }) {
    this.sync(); const nonce = this.txs.filter((t) => t.from === from.toLowerCase()).length, hash = h(), blockNumber = BigInt(this.head + 1); this.t0 -= 1;
    const l = moves.map(([s, a, b, n]) => { this.set(a, s, this.get(a, s) - n); this.set(b, s, this.get(b, s) + n); const as = bySymbol.get(s); return { address: as.address, topics: [TRANSFER, pad(a), pad(b)], data: '0x' + BigInt(Math.round(n * 1e6)).toString(16).padStart(64, '0').replace(/^/, '') , dec: as.decimals, n }; }).map((x) => ({ address: x.address, topics: x.topics, data: '0x' + (BigInt(Math.round(x.n * 1e6)) * 10n ** BigInt(x.dec - 6)).toString(16).padStart(64, '0') }));
    this.txs.push({ hash, from: from.toLowerCase(), to, input, value, nonce, blockNumber, status, logs: [...l, ...logs].map((x) => ({ ...x, blockNumber: '0x' + blockNumber.toString(16), transactionHash: hash })) }); return hash;
  }
  client() {
    const S = this, up = () => { if (S.down) throw Object.assign(new Error('fetch failed'), { name: 'HttpRequestError' }); };
    const find = (hash) => S.txs.find((t) => t.hash === hash);
    return {
      getBlockNumber: async () => { up(); S.sync(); return BigInt(S.head); },
      getTransactionCount: async ({ address, blockNumber }) => { up(); if (blockNumber < S.head - S.keep) throw Object.assign(new Error('x'), { details: 'historical state abc is not available' }); return S.txs.filter((t) => t.from === address.toLowerCase() && t.blockNumber <= blockNumber).length; },
      getBlock: async ({ blockNumber }) => { up(); return { timestamp: S.time(blockNumber), transactions: S.txs.filter((t) => t.blockNumber === blockNumber) }; },
      getTransaction: async ({ hash }) => find(hash), getTransactionReceipt: async ({ hash }) => find(hash), waitForTransactionReceipt: async ({ hash }) => find(hash) || Promise.reject(new Error('timeout')),
      getCode: async () => undefined, getBalance: async ({ address }) => BigInt(Math.round(S.get(address, 'ETH') * 1e18)),
      verifyMessage: (o) => verifyMessage(o),
      multicall: async ({ contracts }) => { up(); return contracts.map((c) => { const a = [...bySymbol.values()].find((x) => x.address === c.address); return BigInt(Math.round(S.get(c.args[0], a.symbol) * 1e6)) * 10n ** BigInt(a.decimals - 6); }); },
      readContract: async ({ address, functionName, args }) => { up(); if (functionName === 'decimals') return 8; if (functionName === 'latestRoundData') { const a = [...bySymbol.values()].find((x) => x.feed === address); return [1n, BigInt(PRICES[a.symbol] * 1e8), 0n, BigInt(Math.floor(Date.now() / 1000)), 1n]; } if (functionName === 'balanceOf') return BigInt(Math.round(S.get(args[0], 'USDG') * 1e6)); if (functionName === 'authorizationState') return S.used.has((args[0] + args[1]).toLowerCase()); if (functionName === 'getAgentWallet') return S.passport || Promise.reject(new Error('execution reverted')); throw new Error(functionName); },
      request: async ({ params: [f] }) => { up(); const ad = [f.address].flat().map((a) => a.toLowerCase()); return S.txs.filter((t) => t.status === 'success').flatMap((t) => t.logs).filter((l) => ad.includes(l.address.toLowerCase()) && Number(l.blockNumber) >= Number(f.fromBlock) && (f.toBlock === 'latest' || Number(l.blockNumber) <= Number(f.toBlock)) && f.topics.every((x, i) => x == null || [x].flat().map((y) => y.toLowerCase()).includes(l.topics[i]?.toLowerCase()))); },
    };
  }
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
export const RELEASE = '13af36ec0cfa0862bed46d765e7a0a9e2a77e18e91f084922677b250cb146641', DIGEST = 'sha256:' + 'ab'.repeat(32);
export const KEYSET = { subject: null, not_after: 4e9, receipt_signing_keys: [{ key_id: 'k1', algo: 'ed25519', public_key: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('hex') }], e2ee_public_keys: [] };
export const gateway = async () => ({ ok: true, bad: [], release: RELEASE, digest: DIGEST, keyset: KEYSET });
/** A receipt the way the gateway makes them. `o` bends one part of it. */
export async function stamp(decision, o = {}) {
  const raw = o.raw || Buffer.from(JSON.stringify({ id: 'c1', choices: [{ message: { content: o.text ?? 'Decision: ' + JSON.stringify(decision) } }] }));
  const doc = { api_version: 'aci/1', receipt_id: 'rcpt-' + crypto.randomBytes(8).toString('hex'), chat_id: 'c1', model: 'phala/test', workload_keyset_digest: o.digest || DIGEST, endpoint: '/v1/chat/completions', method: 'POST', served_at: Math.floor(Date.now() / 1000) - (o.age || 1), event_log: [{ type: 'request.received', body_hash: 'sha256:00' }, { type: 'upstream.verified', result: o.upstream || 'verified', required: true, session_id: 'x' }, { type: 'response.returned', body_hash: await hashBody(new Uint8Array(raw)) }], key_id: 'k1' };
  doc.signature = crypto.sign(null, Buffer.from(jcsBytes(doc)), privateKey).toString('hex');
  if (o.tamper) doc.model = 'other';
  return { provider: 'phala', receipt: doc, reply: (o.swap ? Buffer.concat([raw, Buffer.from(' ')]) : raw).toString('base64') };
}
