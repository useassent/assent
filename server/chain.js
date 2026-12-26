import fs from 'node:fs';
import { createPublicClient, defineChain, fallback, http, parseAbi } from 'viem';

export const CHAIN_ID = 4663;
export const EXPLORER = 'https://robinhoodchain.blockscout.com';
export const USDG = { symbol: 'USDG', name: 'Global Dollar', address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', decimals: 6 };
export const REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';
export const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** Official stock tokens. Checked against the issuer's beacon when the list was made, 22 December 2026. */
export const STOCKS = JSON.parse(fs.readFileSync(new URL('./assets.json', import.meta.url), 'utf8')).filter((a) => a.symbol !== 'USDG');
export const ASSETS = [USDG, ...STOCKS];
export const bySymbol = new Map(ASSETS.map((a) => [a.symbol.toUpperCase(), a]));
export const byAddress = new Map(ASSETS.map((a) => [a.address.toLowerCase(), a]));

export const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)']);
const FEED = parseAbi(['function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)', 'function decimals() view returns (uint8)']);
const PASSPORT = parseAbi(['function getAgentWallet(uint256) view returns (address)']);

const rpcs = [process.env.RPC_URL, 'https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com'].filter(Boolean);
const chain = defineChain({ id: CHAIN_ID, name: 'Robinhood Chain', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: rpcs } }, contracts: { multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' } } });
// Requests made in the same instant travel as one batch, which keeps a public RPC happy.
let client = createPublicClient({ chain, transport: fallback(rpcs.map((u) => http(u, { batch: { batchSize: 40, wait: 10 }, timeout: 12000, retryCount: 2, retryDelay: 400 }))) });
export const rpc = () => client;
export const useClient = (c) => { client = c; }; // tests only

const priceCache = new Map();
/** USD price of a followed asset, or null when nothing recent is known. */
export async function price(asset) {
  if (asset.symbol === 'USDG') return 1;
  const hit = priceCache.get(asset.symbol);
  if (hit && hit.exp > Date.now()) return hit.v;
  let v = null;
  if (asset.feed) {
    try {
      const [r, d] = await Promise.all([client.readContract({ address: asset.feed, abi: FEED, functionName: 'latestRoundData' }), client.readContract({ address: asset.feed, abi: FEED, functionName: 'decimals' })]);
      // Stock feeds rest over weekends and holidays, so allow four days before calling a price old.
      if (r[1] > 0n && Date.now() / 1000 - Number(r[3]) < 4 * 86400) v = Number(r[1]) / 10 ** Number(d);
    } catch {}
  }
  if (v === null) {
    try {
      const j = await (await fetch(`https://li.quest/v1/token?chain=${CHAIN_ID}&token=${asset.address}`, { signal: AbortSignal.timeout(8000) })).json();
      if (Number(j.priceUSD) > 0) v = Number(j.priceUSD);
    } catch {}
  }
  priceCache.set(asset.symbol, { v, exp: Date.now() + (v === null ? 15000 : 60000) });
  return v;
}

/** What the wallet holds among the followed assets, valued in dollars. */
export async function holdings(wallet) {
  const got = await client.multicall({ allowFailure: false, contracts: ASSETS.map((a) => ({ address: a.address, abi: ERC20, functionName: 'balanceOf', args: [wallet] })) });
  const items = ASSETS.map((a, i) => ({ asset: a, amount: Number(got[i]) / 10 ** a.decimals })).filter((x) => x.amount > 0);
  await Promise.all(items.map(async (x) => { x.price = await price(x.asset); }));
  return { items, equity: items.reduce((n, x) => n + x.amount * (x.price || 0), 0), of: (s) => items.find((x) => x.asset.symbol === s)?.amount || 0 };
}

export const passportWallet = async (id) => {
  try { return (await client.readContract({ address: REGISTRY, abi: PASSPORT, functionName: 'getAgentWallet', args: [BigInt(id)] })).toLowerCase(); }
  catch (e) { if (/revert/i.test(e.shortMessage || e.message)) return null; throw e; }
};
