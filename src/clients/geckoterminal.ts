// GeckoTerminal free API v2 client — NO API KEY, no signup.
// This is the on-chain data source. CoinGecko's own /onchain/* endpoints are
// key-gated (401 without a key), so GeckoTerminal (same company, free tier)
// supplies pools, prices, liquidity, volume and OHLCV for Solana tokens.

import { fetchJson } from "./http.js";
import type { PoolInfo } from "../types.js";

const BASE = "https://api.geckoterminal.com/api/v2";

export interface GtToken {
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  totalReserveUsd: number | null;
  coingeckoCoinId: string | null;
  totalSupply: string | null;
}

export function parseTokenAttributes(a: Record<string, any>): GtToken {
  return {
    address: a.address,
    name: a.name,
    symbol: a.symbol,
    decimals: a.decimals ?? null,
    priceUsd: a.price_usd ? Number(a.price_usd) : null,
    fdvUsd: a.fdv_usd ? Number(a.fdv_usd) : null,
    marketCapUsd: a.market_cap_usd ? Number(a.market_cap_usd) : null,
    volume24hUsd: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
    totalReserveUsd: a.total_reserve_in_usd ? Number(a.total_reserve_in_usd) : null,
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    totalSupply: a.total_supply ?? null,
  };
}

export async function getToken(address: string): Promise<GtToken | null> {
  const r = await fetchJson(`${BASE}/networks/solana/tokens/${address}`);
  if (!r.ok) return null;
  const a = (r.data as { data?: { attributes?: Record<string, any> } }).data?.attributes;
  if (!a) return null;
  return parseTokenAttributes(a);
}

export function poolFromRow(row: { id: string; attributes: Record<string, any> }): PoolInfo {
  const a = row.attributes;
  const address = String(row.id).replace(/^solana_/, "");
  return {
    address,
    name: a.name ?? "",
    dex: a.dex_id ?? "",
    liquidityUsd: a.reserve_in_usd ? Number(a.reserve_in_usd) : null,
    volume24hUsd: a.volume_usd?.h24 ? Number(a.volume_usd.h24) : null,
    priceUsd: a.base_token_price_usd ? Number(a.base_token_price_usd) : null,
    priceChange24hPct: a.price_change_percentage?.h24 ? Number(a.price_change_percentage.h24) : null,
    txns24h: a.transactions?.h24?.buys != null ? Number(a.transactions.h24.buys) + Number(a.transactions.h24.sells ?? 0) : null,
    fdvUsd: a.fdv_usd ? Number(a.fdv_usd) : null,
    source: { label: "GeckoTerminal", url: `https://www.geckoterminal.com/solana/pools/${address}` },
  };
}

export async function getTokenPools(address: string, limit = 5): Promise<PoolInfo[]> {
  const r = await fetchJson(`${BASE}/networks/solana/tokens/${address}/pools?page=1`);
  if (!r.ok) return [];
  const rows = (r.data as { data?: { id: string; attributes: Record<string, any> }[] }).data ?? [];
  return rows.slice(0, limit).map(poolFromRow);
}

export async function getPool(address: string): Promise<PoolInfo | null> {
  const r = await fetchJson(`${BASE}/networks/solana/pools/${address}`);
  if (!r.ok) return null;
  const row = (r.data as { data?: { id: string; attributes: Record<string, any> } }).data;
  if (!row) return null;
  return poolFromRow(row);
}

export async function getPoolOhlcv(
  poolAddress: string,
  timeframe: "day" | "hour" = "day",
  limit = 30,
): Promise<{ date: string; open: number; high: number; low: number; close: number; volumeUsd: number }[]> {
  const r = await fetchJson(
    `${BASE}/networks/solana/pools/${poolAddress}/ohlcv/${timeframe}?aggregate=1&limit=${limit}`,
  );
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

export interface TrendingPool {
  poolAddress: string;
  name: string;
  liquidityUsd: number | null;
  baseTokenAddress: string | null;
}

export async function getTrendingPools(limit = 10): Promise<TrendingPool[]> {
  const r = await fetchJson(`${BASE}/networks/solana/trending_pools`);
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

export async function getNewPools(limit = 10): Promise<TrendingPool[]> {
  const r = await fetchJson(`${BASE}/networks/solana/new_pools?page=1`);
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

export function tokenPageUrl(address: string): string {
  return `https://www.geckoterminal.com/solana/tokens/${address}`;
}
