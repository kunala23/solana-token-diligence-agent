// CoinGecko API v3 client.
//
// TWO MODES, chosen automatically from the environment:
//  - With COINGECKO_API_KEY set: Pro mode — calls
//    https://pro-api.coingecko.com/api/v3 with the key as x-cg-pro-api-key.
//    This unlocks the /onchain/* endpoints (pool/token/OHLCV data) and the
//    /coins/markets category filter, and raises rate limits (Analyst plan:
//    500 calls/min). The key comes from a local .env file (gitignored) —
//    never commit it.
//  - Without a key: public mode — calls https://api.coingecko.com/api/v3 with
//    no key. All /coins/* endpoints used here work key-less; the /onchain/*
//    endpoints return 401 without a key, so on-chain pool data falls back to
//    the free GeckoTerminal API (see geckoterminal.ts).
//
// If a Pro call is rejected with 401 (bad/expired key), the client retries
// once against the public host so a bad key degrades instead of breaking
// the memo — and logs a warning.

import { fetchJson } from "./http.js";
import { parseTokenAttributes, poolFromRow, type GtToken } from "./geckoterminal.js";
import type { PoolInfo } from "../types.js";

const PUBLIC_BASE = "https://api.coingecko.com/api/v3";
const PRO_BASE = "https://pro-api.coingecko.com/api/v3";

/** True when a CoinGecko Pro key is configured (Pro mode). */
export function isProEnabled(): boolean {
  return Boolean(process.env.COINGECKO_API_KEY);
}

function proHeaders(): Record<string, string> {
  const key = process.env.COINGECKO_API_KEY;
  return key ? { "x-cg-pro-api-key": key } : {};
}

interface CgResult {
  ok: boolean;
  status: number;
  data: unknown;
  error?: string;
}

/** GET a v3 path, Pro-first with one public fallback on 401. */
async function cgGet(path: string): Promise<CgResult> {
  if (isProEnabled()) {
    const r = await fetchJson(`${PRO_BASE}${path}`, { headers: proHeaders() });
    if (r.ok) return r;
    if (r.status === 401 || r.status === 403) {
      console.warn(`[coingecko] Pro request ${path} rejected (HTTP ${r.status}); falling back to public endpoints. Check COINGECKO_API_KEY.`);
      const pub = await fetchJson(`${PUBLIC_BASE}${path}`);
      return pub;
    }
    return r;
  }
  return fetchJson(`${PUBLIC_BASE}${path}`);
}

// ---------------------------------------------------------------------------
// Core coin endpoints (work in both modes)
// ---------------------------------------------------------------------------

export interface SearchCoin {
  id: string;
  name: string;
  symbol: string;
  market_cap_rank: number | null;
}

export async function searchCoins(query: string): Promise<SearchCoin[]> {
  const r = await cgGet(`/search?query=${encodeURIComponent(query)}`);
  if (!r.ok) throw new Error(`CoinGecko /search failed: ${r.error}`);
  const coins = (r.data as { coins?: SearchCoin[] }).coins ?? [];
  return coins;
}

export interface CoinDetail {
  id: string;
  name: string;
  symbol: string;
  descriptionEn: string | null;
  categories: string[];
  platforms: Record<string, string>;
  marketCapRank: number | null;
  homepage: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  change24hPct: number | null;
  change7dPct: number | null;
  change30dPct: number | null;
  athUsd: number | null;
  athChangePct: number | null;
}

export async function getCoin(id: string): Promise<CoinDetail | null> {
  const r = await cgGet(
    `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false&sparkline=false`,
  );
  if (!r.ok) {
    if (r.status === 404) return null;
    throw new Error(`CoinGecko /coins/${id} failed: ${r.error}`);
  }
  const d = r.data as Record<string, any>;
  const md = d.market_data ?? {};
  return {
    id: d.id,
    name: d.name,
    symbol: (d.symbol ?? "").toUpperCase(),
    descriptionEn: d.description?.en ? String(d.description.en).replace(/<[^>]+>/g, "").slice(0, 600) : null,
    categories: Array.isArray(d.categories) ? d.categories : [],
    platforms: (d.platforms ?? {}) as Record<string, string>,
    marketCapRank: d.market_cap_rank ?? null,
    homepage: Array.isArray(d.links?.homepage) ? d.links.homepage[0] ?? null : null,
    priceUsd: md.current_price?.usd ?? null,
    marketCapUsd: md.market_cap?.usd ?? null,
    fdvUsd: md.fully_diluted_valuation?.usd ?? null,
    volume24hUsd: md.total_volume?.usd ?? null,
    change24hPct: md.price_change_percentage_24h ?? null,
    change7dPct: md.price_change_percentage_7d ?? null,
    change30dPct: md.price_change_percentage_30d ?? null,
    athUsd: md.ath?.usd ?? null,
    athChangePct: md.ath_change_percentage?.usd ?? null,
  };
}

/** 30-day daily price history: [{ date, price }]. */
export async function getMarketChart(id: string, days = 30): Promise<{ date: string; price: number }[]> {
  const r = await cgGet(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`);
  if (!r.ok) return [];
  const prices = (r.data as { prices?: [number, number][] }).prices ?? [];
  return prices.map(([ts, price]) => ({
    date: new Date(ts).toISOString().slice(0, 10),
    price,
  }));
}

export interface Category {
  category_id: string;
  name: string;
}

export async function listCategories(): Promise<Category[]> {
  const r = await cgGet(`/coins/categories/list`);
  if (!r.ok) return [];
  return (r.data as Category[]) ?? [];
}

export interface MarketRow {
  id: string;
  symbol: string;
  name: string;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
}

/**
 * Top coins in a category by market cap. The category filter works on Pro;
 * on the public API some category ids 404 — then [] is returned and the
 * memo says no comparables were found.
 */
export async function getMarketsByCategory(categoryId: string, perPage = 5): Promise<MarketRow[]> {
  const r = await cgGet(
    `/coins/markets?vs_currency=usd&category=${encodeURIComponent(categoryId)}&order=market_cap_desc&per_page=${perPage}&page=1&sparkline=false&price_change_percentage=24h`,
  );
  if (!r.ok) return [];
  const rows = (r.data as any[]) ?? [];
  if (!Array.isArray(rows)) return [];
  return rows.map((x) => ({
    id: x.id,
    symbol: (x.symbol ?? "").toUpperCase(),
    name: x.name,
    marketCapUsd: x.market_cap ?? null,
    volume24hUsd: x.total_volume ?? null,
    priceUsd: x.current_price ?? null,
    priceChange24hPct: x.price_change_percentage_24h ?? null,
  }));
}

export function coinPageUrl(id: string): string {
  return `https://www.coingecko.com/en/coins/${encodeURIComponent(id)}`;
}

// ---------------------------------------------------------------------------
// Onchain endpoints — PRO ONLY (401 without a key).
// Response shape matches GeckoTerminal v2, so the same parsers are reused.
// Returns null when Pro is not enabled or the call fails, so the caller can
// fall back to GeckoTerminal.
// ---------------------------------------------------------------------------

export function onchainPoolUrl(poolAddress: string): string {
  return `https://www.coingecko.com/en/onchain/solana/pools/${poolAddress}`;
}

function withOnchainSource(p: PoolInfo): PoolInfo {
  return { ...p, source: { label: "CoinGecko Onchain", url: onchainPoolUrl(p.address) } };
}

export async function getOnchainToken(address: string): Promise<GtToken | null> {
  if (!isProEnabled()) return null;
  const r = await cgGet(`/onchain/networks/solana/tokens/${address}`);
  if (!r.ok) return null;
  const a = (r.data as { data?: { attributes?: Record<string, any> } }).data?.attributes;
  if (!a) return null;
  return parseTokenAttributes(a);
}

export async function getOnchainTokenPools(address: string, limit = 5): Promise<PoolInfo[]> {
  if (!isProEnabled()) return [];
  const r = await cgGet(`/onchain/networks/solana/tokens/${address}/pools?page=1`);
  if (!r.ok) return [];
  const rows = (r.data as { data?: { id: string; attributes: Record<string, any> }[] }).data ?? [];
  return rows.slice(0, limit).map((row) => withOnchainSource(poolFromRow(row)));
}

export async function getOnchainPool(address: string): Promise<PoolInfo | null> {
  if (!isProEnabled()) return null;
  const r = await cgGet(`/onchain/networks/solana/pools/${address}`);
  if (!r.ok) return null;
  const row = (r.data as { data?: { id: string; attributes: Record<string, any> } }).data;
  if (!row) return null;
  return withOnchainSource(poolFromRow(row));
}

export async function getOnchainPoolOhlcv(
  poolAddress: string,
  timeframe: "day" | "hour" = "day",
  limit = 30,
): Promise<{ date: string; open: number; high: number; low: number; close: number; volumeUsd: number }[]> {
  if (!isProEnabled()) return [];
  const r = await cgGet(`/onchain/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}?aggregate=1&limit=${limit}`);
  if (!r.ok) return [];
  const list = (r.data as { data?: { attributes?: { ohlcv_list?: [number, number, number, number, number, number][] } } }).data
    ?.attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  return list.map(([ts, o, h, l, c, v]) => ({
    date: new Date(ts * 1000).toISOString().slice(0, 10),
    open: o,
    high: h,
    low: l,
    close: c,
    volumeUsd: v,
  }));
}

export interface OnchainPoolSummary {
  poolAddress: string;
  name: string;
  liquidityUsd: number | null;
  baseTokenAddress: string | null;
}

export async function getOnchainNewPools(limit = 10): Promise<OnchainPoolSummary[]> {
  if (!isProEnabled()) return [];
  const r = await cgGet(`/onchain/networks/solana/new_pools?page=1`);
  if (!r.ok) return [];
  const rows = (r.data as { data?: { id: string; attributes: Record<string, any>; relationships?: any }[] }).data ?? [];
  return rows.slice(0, limit).map((row) => ({
    poolAddress: String(row.id).replace(/^solana_/, ""),
    name: row.attributes?.name ?? "",
    liquidityUsd: row.attributes?.reserve_in_usd ? Number(row.attributes.reserve_in_usd) : null,
    baseTokenAddress: row.relationships?.base_token?.data?.id
      ? String(row.relationships.base_token.data.id).replace(/^solana_/, "")
      : null,
  }));
}

export async function searchOnchainPools(query: string, limit = 5): Promise<PoolInfo[]> {
  if (!isProEnabled()) return [];
  const r = await cgGet(`/onchain/search/pools?query=${encodeURIComponent(query)}`);
  if (!r.ok) return [];
  const rows = (r.data as { data?: { id: string; attributes: Record<string, any> }[] }).data ?? [];
  return rows.slice(0, limit).map((row) => withOnchainSource(poolFromRow(row)));
}
