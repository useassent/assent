# Assent

**No move without Assent.** Before an AI agent moves money it asks. Assent checks that its private AI made the decision, holds it to the owner's limits, and answers assent or dissent. Afterwards it reads the wallet on Robinhood Chain and records whether each action was asked first.

```
npm install
npm run build
npm start            # http://localhost:5600, admin at /admin
```

The first start prints a generated admin password once, unless `ADMIN_PASSWORD` is set. Data lives in `data/`. Settings are environment variables, see `.env.example`; a `.env` file is not read by itself (`node --env-file=.env ...`).

| | |
|---|---|
| `npm test` | rules, receipts, chain reading, API. Uses a simulated chain and gateway |
| `npm run test:pages` | the real pages in Chrome: wallet sign-in, mandate, share, admin. `SHOTS=folder` saves pictures |
| `npm run test:live` | real chain, real prices, real Phala attestation. Read-only |
| `node test/shot.mjs out 1440x900 / "0,#how+0.5"` | pictures down the scroll, against `O=http://localhost:5600` |
| `node test/soak.mjs` | 50 s of scrolling in a visible Chrome, counts tab crashes. `test/fps.mjs` reports frame times |
| `node scripts/images.mjs` | remakes the share image and icon |

## Where things are
- `server/limits.js` the rules. The landing page example runs the same file.
- `server/receipt.js` AI receipts, `server/watch.js` chain reading and labels, `server/pay.js` x402.
- `web/src/scene.js` the 3D: one set of plates, four shots. `web/admin` the admin panel (Indonesian).

## Keep in mind
- **Phala releases.** Assent accepts only the gateway releases listed under Admin, Rilis AI. When Phala updates, every ask is a dissent until the new one is accepted there. The first entry is the release that was live on 22 December 2026; its code was not reviewed.
- **Paid asks are closed** until a payout address and a Priors merchant key are saved under Admin, Pembayaran.
- **Keep it running.** The public node keeps about ten minutes of state. Time the server is down shows as "Not read" in the records and costs those mandates their badge.
- Not tried yet with the real thing: a receipt from a paid RedPill call, an end-to-end encrypted reply, a settled x402 payment.
