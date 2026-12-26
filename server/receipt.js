// The first question: did the agent's own private AI make this decision?
// The gateway's enclave is checked against Intel's root, then the receipt against the enclave's key, then the reply against the receipt.
import { checkResponseBodyHash, findEvent, verifyReceipt, verifyService } from '@phala/aci-verifier';
import { openResponse } from '@phala/aci-verifier/e2ee';
import { getSetting, setSetting, one, audit } from './db.js';
import { fail } from './util.js';

export const GATEWAY = 'https://api.redpill.ai';
export const PROVIDERS = ['phala'];
const MAX_AGE = 600;

// The release that was live when Assent was first set up. Anything newer waits for an admin to accept it.
const FIRST = [{ hash: '13af36ec0cfa0862bed46d765e7a0a9e2a77e18e91f084922677b250cb146641', note: 'Live on 22 December 2026, accepted at setup', ts: 1797948000000 }];
export const releases = () => getSetting('releases', FIRST);

const NEED = ['id-1', 'id-2', 'id-3', 'id-4'];
let probe = async () => {
  const t = await verifyService(GATEWAY, { timeoutMs: 20000 });
  const bad = NEED.filter((id) => t.lines.find((l) => l.id === id)?.status !== 'pass');
  return { ok: !bad.length, bad, release: t.composeHash || null, digest: t.verification.workloadKeysetDigest, keyset: t.verification.keyset };
};
export const useProbe = (f) => { probe = f; known = null; }; // tests only

let known = null, busy = null;
/** The enclave as last proven. Proven again every ten minutes, or sooner when a receipt names another keyset. */
export async function enclave(fresh = false) {
  const age = known ? Date.now() - known.at : Infinity;
  if (known && age < (fresh ? 20000 : 600000)) return known;
  busy ||= probe().then((k) => {
    known = { ...k, at: Date.now() };
    if (k.release && !releases().some((r) => r.hash === k.release) && getSetting('seen_release') !== k.release) { setSetting('seen_release', k.release); audit('rilis gateway baru terlihat', k.release); }
    return known;
  }).finally(() => { busy = null; });
  try { return await busy; } catch { fail(503, 'ai_provider_unavailable', 'The AI provider\'s attestation could not be read. Nothing was saved; ask again with the same receipt.'); }
}
export const enclaveState = () => known && { at: known.at, ok: known.ok, release: known.release, accepted: releases().some((r) => r.hash === known.release) };

const hex = (s) => Uint8Array.from(Buffer.from(String(s).replace(/^0x/, ''), 'hex'));
/** Opens one end-to-end encrypted reply with that call's one-time key. */
async function unseal(raw, k) {
  const { subtle } = globalThis.crypto;
  const pkcs8 = Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), hex(k.privateKey)]);
  const priv = await subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, true, ['deriveBits']);
  const jwk = await subtle.exportKey('jwk', priv);
  const secret = hex(k.secret);
  const ikm = await subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const macKey = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('aci.e2ee.v2.1.response-mac') }, ikm, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['verify']);
  const ctx = { model: k.model, nonce: k.nonce, ts: k.ts, secret, clientPrivateKey: priv, clientPublicKeyHex: Buffer.from(jwk.x, 'base64url').toString('hex'), macKey, stream: false };
  return (await openResponse(new Response(raw, { headers: { 'content-type': 'application/json' } }), 'chat', ctx)).text();
}

/** The first complete JSON object in the text that has an "action". */
export function decision(text) {
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i + 1)) {
    let depth = 0, str = false;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (str) { if (c === '\\') j++; else if (c === '"') str = false; continue; }
      if (c === '"') str = true; else if (c === '{') depth++; else if (c === '}' && !--depth) {
        try { const o = JSON.parse(text.slice(i, j + 1)); if (o && typeof o.action === 'string') return o; } catch {}
        break;
      }
    }
  }
  return null;
}

const near = (a, b, pct) => typeof a === 'number' && Number.isFinite(a) && (a === b || Math.abs(a - b) <= Math.abs(b) * pct);
const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
export function matches(d, a) {
  if (a.kind === 'trade') return d.action === a.side && same(d.asset, a.asset) && near(d.quantity, a.quantity, 0.01);
  if (a.kind === 'payment') return d.action === 'pay' && same(d.token, a.token) && same(d.to, a.to) && near(d.amount, a.amount, 0.01);
  if (d.action !== 'call' || !same(d.contract, a.contract)) return false;
  return same(d.function, a.selector) && near(d.value ?? 0, a.valueEth, 0.01);
}

/** Returns { status: 'verified', ... } or { status: 'failed', step }. Throws only when the provider could not be read. */
export async function checkReceipt(ai, action, now = Date.now()) {
  const no = (step) => ({ status: 'failed', step });
  const { receipt } = ai;
  let e = await enclave();
  if (receipt.workload_keyset_digest !== e.digest) e = await enclave(true);
  if (!e.ok || !releases().some((r) => r.hash === e.release) || receipt.workload_keyset_digest !== e.digest) return no('attestation');

  let v;
  try { v = await verifyReceipt(receipt, e.keyset, e.digest); } catch { return no('signature'); }
  if (!v.ok) return no('signature');
  const p = v.payload;
  if (typeof p.receipt_id !== 'string' || !Array.isArray(p.event_log)) return no('signature');
  // The gateway must have proven the machine that ran the model, not only itself.
  const up = findEvent(p, 'upstream.verified');
  if (!up || up.result !== 'verified' || up.required !== true || p.endpoint !== '/v1/chat/completions') return no('attestation');

  const raw = Buffer.from(ai.reply, 'base64');
  if (!(await checkResponseBodyHash(p, new Uint8Array(raw)))) return no('reply');
  const age = now / 1000 - p.served_at;
  if (!(age <= MAX_AGE && age > -120)) return no('stale');
  if (one('SELECT 1 FROM receipts WHERE id=?', p.receipt_id)) return no('reused');

  let text;
  try {
    const body = JSON.parse(ai.replyKey ? await unseal(raw, ai.replyKey) : raw.toString('utf8'));
    text = body.choices?.[0]?.message?.content;
  } catch { return no('reply'); }
  if (Array.isArray(text)) text = text.map((x) => x?.text || '').join('');
  const d = typeof text === 'string' ? decision(text) : null;
  if (!d) return no('no-decision');
  if (!matches(d, action)) return no('mismatch');
  return { status: 'verified', provider: 'phala', model: p.model || null, release: e.release, receiptId: p.receipt_id };
}
