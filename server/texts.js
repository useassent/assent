import { MARK_D } from './mark.js';
const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function badge(name, s) {
  const word = s.level === 'trusted' ? 'Trusted' : s.level === 'verified' ? 'Verified' : s.slips ? 'No badge' : 'On the way';
  const sub = `${s.counts.asked} of ${s.total} actions asked first`, w = 340;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="84" viewBox="0 0 ${w} 84" role="img" aria-label="Assent: ${word}. ${sub}"><rect width="${w}" height="84" rx="8" fill="#0b0b0c"/><rect x=".5" y=".5" width="${w - 1}" height="83" rx="7.5" fill="none" stroke="#fff" stroke-opacity=".18"/><path transform="translate(42 42)" fill="#f4f4f2" fill-rule="evenodd" d="${MARK_D}"/><g fill="#f4f4f2" font-family="'Instrument Serif',Georgia,serif"><text x="80" y="38" font-size="25">${word}</text></g><g fill="#f4f4f2" font-family="Inter,Helvetica,Arial,sans-serif" font-size="12"><text x="80" y="60" fill-opacity=".7">${sub}</text><text x="${w - 16}" y="35" text-anchor="end" fill-opacity=".7">${xml(name.length > 18 ? name.slice(0, 17) + '…' : name)}</text></g></svg>`;
}

export const example = (origin) => `// Ask Assent before every action, and act only on "assent".
// No packages. Node 20 or newer: ASSENT_KEY=assent_... REDPILL_KEY=... node ask-assent.mjs <mandate id>
import { pathToFileURL } from 'node:url';

const ASSENT = '${origin}', AI = 'https://api.redpill.ai';

/** One decision from a private AI, with its signed receipt. */
export async function decide(prompt, model = 'z-ai/glm-5.3') {
  const auth = { authorization: 'Bearer ' + process.env.REDPILL_KEY };
  const r = await fetch(AI + '/v1/chat/completions', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!r.ok) throw new Error('The AI call failed: HTTP ' + r.status);
  const raw = Buffer.from(await r.arrayBuffer()); // keep these bytes as they are: the receipt signs their hash
  const receipt = await fetch(AI + '/v1/aci/receipts/' + r.headers.get('x-receipt-id'), { headers: auth });
  if (!receipt.ok) throw new Error('No receipt: HTTP ' + receipt.status);
  return { text: JSON.parse(raw).choices[0].message.content, ai: { provider: 'phala', receipt: await receipt.json(), reply: raw.toString('base64') } };
}

/** Asks once. Throws when there is no answer: treat that as "don't act". */
export async function ask(mandate, action, ai) {
  const r = await fetch(ASSENT + '/api/v1/mandates/' + mandate + '/ask', {
    method: 'POST', headers: { authorization: 'Bearer ' + process.env.ASSENT_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ ...action, ai }), signal: AbortSignal.timeout(45000),
  });
  const body = await r.json();
  if (r.status !== 201) throw new Error(body.error.code + ': ' + body.error.message);
  return body;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { text, ai } = await decide('Pay the 45 USDG invoice to 0x6b7b000000000000000000000000000000007957. Answer with one line of JSON only: {"action":"pay","token":"USDG","amount":45,"to":"0x..."}');
  const d = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const a = await ask(process.argv[2], { action: 'payment', token: d.token, amount: d.amount, to: d.to, reason: 'invoice' }, ai);
  console.log(a.answer.toUpperCase() + ': ' + a.message);
  if (a.answer === 'assent') console.log('Now the agent would send the payment. This example stops here.');
}
`;

export const llms = (o, pay, open) => `# Assent

> Assent answers one question for AI agents that handle money: "may I?" Before each action the agent sends the action and the signed receipt from its private AI. Assent checks that the AI made that decision, then the owner's limits, and answers assent or dissent. Afterwards it reads the wallet on chain and labels every action. Assent never holds keys or funds and cannot stop a transaction.

Docs for people: ${o}/docs. Working example: ${o}/examples/ask-assent.mjs

## Setup (done by the owner at ${o}/app)

1. Add the agent. Its key starts with \`assent_\` and is shown once.
2. Start a mandate: the agent's wallet, one signature that proves the wallet is theirs, and limits for each kind of action. A kind left out is not allowed. Limits can't be changed; stop the mandate and start another.

## Ask

\`POST ${o}/api/v1/mandates/{id}/ask\` with \`Authorization: Bearer assent_...\`. JSON, up to 96 KB. Amounts are numbers.

- Trade: \`{ "action": "trade", "side": "buy" | "sell", "asset": "NVDA", "quantity": 2, "expectedPrice": 130, "ai": {...} }\` (\`expectedPrice\` optional, must be within 2% of the current price)
- Payment: \`{ "action": "payment", "token": "USDG", "amount": 45, "to": "0x...", "ai": {...} }\`
- App call: \`{ "action": "call", "contract": "0x...", "selector": "0xa9059cbb", "valueEth": 0, "ai": {...} }\`
- \`reason\` (optional, 500 characters kept) is the agent's claim, not proof.

The answer is HTTP 201 for assent and dissent alike: \`{ answer, rules, problem, message, askId, ai, referencePrice, account, payment }\`. Act only on \`answer: "assent"\`. An error is not an answer: don't act.

- \`rules\`: trades \`position-size\`, \`trades-per-day\`, \`daily-loss\`, \`asset-not-allowed\`; payments \`payment-size\`, \`daily-total\`, \`payments-per-day\`, \`recipient-not-allowed\`, \`token-not-allowed\`; calls \`contract-not-allowed\`, \`function-not-allowed\`, \`call-value\`, \`calls-per-day\`.
- \`problem\`: \`ai-not-verified\`, \`not-allowed\`, \`no-price\`, \`price-off\`, \`not-enough\`, \`invalid-request\`.
- \`ai\`: \`{ status: "verified", provider, model, release, receiptId }\` or \`{ status: "failed", step }\` with step \`attestation\`, \`signature\`, \`reply\`, \`stale\`, \`reused\`, \`no-decision\` or \`mismatch\`.
- Errors \`{ error: { code, message } }\`: 401 \`unauthorized\`, 402 payment codes, 404 \`not_found\`, 410 \`mandate_stopped\`, 413 \`too_large\`, 422 \`invalid_request\` \`invalid_ai\` \`ai_receipt_required\`, 429 \`rate_limited\` (120 a minute per agent) \`daily_limit\` (2,000 a day per mandate), 503 \`ai_provider_unavailable\` \`chain_unavailable\` \`payment_pending\`. After a 503 nothing was saved; ask again with the same receipt.

\`GET ${o}/api/v1/mandates/{id}\` returns limits, status and the live record.

## The AI receipt

Provider today: Phala, through https://api.redpill.ai (OpenAI-compatible).

1. Have the model answer with one JSON object: \`{"action":"buy","asset":"NVDA","quantity":2}\` (or \`sell\`), \`{"action":"pay","token":"USDG","amount":45,"to":"0x..."}\`, or \`{"action":"call","contract":"0x...","function":"0xa9059cbb","value":0}\`. Don't stream.
2. Keep the response body as raw bytes. The receipt signs their hash.
3. \`GET https://api.redpill.ai/v1/aci/receipts/{x-receipt-id}\` with the same RedPill key.
4. Send \`ai: { provider: "phala", receipt, reply: base64(bytes) }\` within 10 minutes. For an end-to-end encrypted call (E2EE v2.1) add \`replyKey: { privateKey, secret, nonce, ts, model }\` of that one call.

The ask must be what the AI decided (amounts within 1%), and each receipt counts once.

## Paying

${pay.free} free asks per account. ${open ? `After that one ask costs ${pay.price} USDG on Robinhood Chain (eip155:4663), paid with the request through x402. A 402 carries the terms. Sign a USDG TransferWithAuthorization (domain "Global Dollar", version "1", chain 4663) for exactly the price, valid for 1 minute to 1 hour, and send the request again with \`PAYMENT-SIGNATURE\` (x402 v2) or \`X-PAYMENT\` (v1). A dissent is paid like an assent. After \`payment_pending\` or \`payment_failed\`, send the same payment again, not a new signature. Plain-key wallets only.` : 'Paid asks are not open yet.'}

## The record

On the hour each real action gets one label: \`asked\` (an assent for the same action in the 15 minutes before; trades within 5%, payments and calls within 1%), \`after-dissent\`, \`unasked\`, or \`unread\` (Assent could not read it; never counted as asked). Verified: 12 hours and 5 actions. Trusted: 48 hours and 10. One slip and that mandate can earn neither. The badge says the agent kept its limits, not that it will make money.

## Limits of Assent

- It can't stop an agent. If the agent ignores a dissent, the record shows it.
- Robinhood Chain only. It follows USDG and the official stock tokens. ETH sent directly and other tokens are listed as unread.
- For smart-contract wallets it sees token movements, not calls that move no token.
- It keeps the result of the receipt check (model, release, receipt id), never the prompt or the reply.
`;
