// Paying per ask with x402: a signed USDG transfer that a facilitator submits. Assent believes the chain, not the facilitator.
import { verifyTypedData, parseAbi, getAddress } from 'viem';
import { one, run, getSetting } from './db.js';
import { rpc, USDG, ERC20, CHAIN_ID, TRANSFER } from './chain.js';
import { HttpError, fail, isAddr } from './util.js';

const NETWORK = `eip155:${CHAIN_ID}`;
export const PAY = { payTo: '', key: '', price: 0.05, free: 5, facilitator: 'https://facilitator.priors.trade' };
export const conf = () => ({ ...PAY, ...getSetting('pay', {}) });
export const open = (c = conf()) => isAddr(c.payTo) && !!c.key;
export const units = (c = conf()) => BigInt(Math.round(c.price * 1e6));
const TYPES = { TransferWithAuthorization: [['from', 'address'], ['to', 'address'], ['value', 'uint256'], ['validAfter', 'uint256'], ['validBefore', 'uint256'], ['nonce', 'bytes32']].map(([name, type]) => ({ name, type })) };
const AUTH = parseAbi(['function authorizationState(address,bytes32) view returns (bool)']);
const USED = '0x98de503528ee59b575ef0c0a2576a82497bfc029a5685b209e9ec333479b10a5'; // AuthorizationUsed(address,bytes32)

const want = (c) => ({ scheme: 'exact', network: NETWORK, asset: USDG.address, amount: String(units(c)), payTo: getAddress(c.payTo), maxTimeoutSeconds: 600, extra: { name: 'Global Dollar', version: '1' } });
export function terms(code, message, url) {
  const c = conf(), w = want(c), resource = { url, description: 'One ask to Assent', mimeType: 'application/json' };
  const v2 = { x402Version: 2, error: message, resource, accepts: [w] };
  return new HttpError(402, code, message, {
    headers: { 'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(v2)).toString('base64') },
    body: { x402Version: 1, accepts: [{ ...w, maxAmountRequired: w.amount, resource: url, description: resource.description, mimeType: resource.mimeType }] },
  });
}

/** The transfer behind an authorization, read from a receipt's logs. */
const landed = (logs, a, c) => logs.some((l) => l.address.toLowerCase() === USDG.address.toLowerCase() && l.topics[0] === USED && l.topics[1].slice(26).toLowerCase() === a.from.toLowerCase().slice(2) && l.topics[2].toLowerCase() === a.nonce.toLowerCase())
  && logs.some((l) => l.address.toLowerCase() === USDG.address.toLowerCase() && l.topics[0] === TRANSFER && l.topics[1].slice(26).toLowerCase() === a.from.toLowerCase().slice(2) && l.topics[2].slice(26).toLowerCase() === c.payTo.toLowerCase().slice(2) && BigInt(l.data) >= units(c));

async function find(a) {
  const c = rpc(), head = Number(await c.getBlockNumber({ cacheTime: 0 }));
  const logs = await c.request({ method: 'eth_getLogs', params: [{ address: USDG.address, topics: [USED, '0x' + a.from.slice(2).toLowerCase().padStart(64, '0'), a.nonce], fromBlock: '0x' + Math.max(0, head - 80000).toString(16), toBlock: 'latest' }] });
  return logs[0]?.transactionHash || null;
}

const busy = new Set();
/** Takes one payment for one ask. Returns { id, tx }. A payment that landed stays good until an ask uses it. */
export async function charge(header, mandate, url) {
  const c = conf(); let p;
  try { p = JSON.parse(Buffer.from(header, 'base64').toString('utf8')); } catch { throw terms('payment_invalid', 'The payment header is not base64 JSON.', url); }
  const bad = (m) => { throw terms('payment_invalid', m, url); };
  const a = p?.payload?.authorization, signature = p?.payload?.signature;
  if (!a || !isAddr(a.from) || !isAddr(a.to) || !/^0x[0-9a-f]{64}$/i.test(a.nonce) || !/^0x[0-9a-f]{130}$/i.test(signature) || ![a.value, a.validAfter, a.validBefore].every((x) => /^\d{1,30}$/.test(String(x)))) bad('The payment needs a signed USDG TransferWithAuthorization.');
  const net = p.accepted?.network || p.network, id = `${a.from}:${a.nonce}`.toLowerCase(), now = Date.now() / 1000;
  if (net && net !== NETWORK && net !== 'robinhood') bad(`Pay on ${NETWORK}.`);

  let row = one('SELECT * FROM payments WHERE id=?', id);
  if (row?.ask) throw terms('payment_used', 'This payment already bought an answer. Sign a new one with a fresh nonce.', url);
  if (row && row.mandate !== mandate) throw terms('payment_used', 'This payment was sent for another mandate.', url);
  if (row?.status === 'paid') return { id, tx: row.tx };
  if (busy.has(id)) fail(503, 'payment_pending', 'This payment is being settled. Ask again with the same payment.');
  busy.add(id);
  try {
    if (!row) {
      if (a.to.toLowerCase() !== c.payTo.toLowerCase()) bad(`Pay to ${c.payTo}.`);
      if (BigInt(a.value) !== units(c)) bad(`The price is exactly ${c.price} USDG.`);
      if (Number(a.validAfter) > now || Number(a.validBefore) < now + 30 || Number(a.validBefore) > now + 3700) bad('The payment must be valid now and for one minute to one hour.');
      const ok = await verifyTypedData({ address: a.from, domain: { name: 'Global Dollar', version: '1', chainId: CHAIN_ID, verifyingContract: USDG.address }, types: TYPES, primaryType: 'TransferWithAuthorization', message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce }, signature }).catch(() => false);
      if (!ok) bad('The signature does not match the payer.');
      const [bal, used] = await Promise.all([rpc().readContract({ address: USDG.address, abi: ERC20, functionName: 'balanceOf', args: [a.from] }), rpc().readContract({ address: USDG.address, abi: AUTH, functionName: 'authorizationState', args: [a.from, a.nonce] })]).catch(() => fail(503, 'chain_unavailable', 'The chain could not be read. Nothing was charged; ask again.'));
      if (used) throw terms('payment_used', 'That nonce was already used on chain. Sign a new one.', url);
      if (bal < BigInt(a.value)) bad('The payer does not hold enough USDG.');
      run('INSERT INTO payments(id,payer,value,mandate,status,created) VALUES(?,?,?,?,?,?)', id, a.from.toLowerCase(), String(a.value), mandate, 'pending', Date.now());
    }
    const pending = () => fail(503, 'payment_pending', 'The payment has not been confirmed yet. Ask again with the same payment, not a new signature.');
    const w = want(c);
    let hash = row ? await find(a).catch(pending) : null, refused = null;
    if (!hash) {
      try {
        const r = await fetch(c.facilitator + '/settle', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${c.key}` }, body: JSON.stringify({ x402Version: 2, paymentPayload: { x402Version: 2, resource: { url }, accepted: w, payload: { signature, authorization: { ...a, value: String(a.value), validAfter: String(a.validAfter), validBefore: String(a.validBefore) } } }, paymentRequirements: w }), signal: AbortSignal.timeout(25000) });
        const j = await r.json().catch(() => ({}));
        if (j.success && /^0x[0-9a-f]{64}$/i.test(j.transaction)) hash = j.transaction; else refused = String(j.errorMessage || j.errorReason || j.error || `HTTP ${r.status}`).slice(0, 160);
      } catch { pending(); }
      if (!hash) hash = await find(a).catch(pending);
    }
    if (!hash) throw terms('payment_failed', `The payment was not transferred (${refused}). Send the same payment again before signing a new one.`, url);
    const receipt = await rpc().waitForTransactionReceipt({ hash, timeout: 15000 }).catch(pending);
    if (!landed(receipt.logs, a, c)) throw terms('payment_failed', 'The transaction moved no USDG to Assent.', url);
    run("UPDATE payments SET status='paid', tx=? WHERE id=?", hash, id);
    return { id, tx: hash };
  } finally { busy.delete(id); }
}
