// Input resolution: mint address vs ticker.
// A Solana mint address is base58, 32–44 chars. Anything else is treated as
// a ticker/name and resolved through CoinGecko /search.
//
// Resolution rule (deliberately conservative — a surprising resolution is
// worse than a non-Solana one):
//   1. Exact CoinGecko id match wins ("bitcoin" -> bitcoin, not a token whose
//      symbol happens to be BITCOIN).
//   2. Otherwise exact symbol matches, best market-cap rank first.
//   3. Otherwise CoinGecko's own search order.
// The winning coin is used as-is: if it lists a Solana mint
// (platforms.solana) the full on-chain checks run; if not, the memo is
// CoinGecko-only and says so. We do NOT hunt down the list for a different
// Solana coin with the same ticker — that produced absurd resolutions
// (e.g. "bitcoin" -> HarryPotterObamaSonic10Inu) during testing.

import { searchCoins, getCoin } from "./clients/coingecko.js";

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function looksLikeMint(input: string): boolean {
  return BASE58.test(input.trim());
}

export interface Resolved {
  mint: string | null;
  coingeckoId: string | null;
  name: string | null;
  symbol: string | null;
  notSolanaNote: string | null;
}

/** Resolve user input to a Solana mint and/or a CoinGecko coin id. */
export async function resolveInput(input: string): Promise<Resolved> {
  const q = input.trim();
  if (looksLikeMint(q)) {
    return { mint: q, coingeckoId: null, name: null, symbol: null, notSolanaNote: null };
  }

  const results = await searchCoins(q);
  if (results.length === 0) {
    throw new Error(`No token found for "${q}" on CoinGecko search. Try a ticker (e.g. BONK) or a Solana mint address.`);
  }

  const byRank = (r: (typeof results)[number]) => r.market_cap_rank ?? 999999;
  const exactId = results.find((r) => r.id.toLowerCase() === q.toLowerCase());
  const exactSymbol = results
    .filter((r) => r.symbol.toLowerCase() === q.toLowerCase())
    .sort((a, b) => byRank(a) - byRank(b));
  const rest = results.filter((r) => r !== exactId && !exactSymbol.includes(r));
  const ordered = [...(exactId ? [exactId] : []), ...exactSymbol, ...rest];
  const best = ordered[0];

  const coin = await getCoin(best.id);
  const solMint = coin?.platforms?.solana;
  if (solMint) {
    return { mint: solMint, coingeckoId: coin.id, name: coin.name, symbol: coin.symbol, notSolanaNote: null };
  }

  // No Solana mint: CoinGecko-only memo, clearly labelled.
  return {
    mint: null,
    coingeckoId: best.id,
    name: coin?.name ?? best.name,
    symbol: coin?.symbol ?? best.symbol,
    notSolanaNote: `"${q}" resolved to ${coin?.name ?? best.name} (${best.id}) on CoinGecko, but it has no Solana mint listed — this is not a Solana token, so Solana on-chain checks (holders, mint/freeze authority) were skipped.`,
  };
}
