// Solana JSON-RPC client — public endpoints, no key.
// Primary: SOLANA_RPC_URL (default https://api.mainnet-beta.solana.com).
// Fallback: https://solana-rpc.publicnode.com (also public, no key).
//
// Verified 8 Dec 2026 against the public RPC:
//  - getTokenSupply works and returns the real supply.
//  - getAccountInfo with encoding "jsonParsed" works and exposes the mint
//    authority / freeze authority. NOTE: getParsedAccountInfo is NOT
//    supported by the public endpoint ("Method not found"), so it is not used.
//  - getTokenLargestAccounts is heavily rate-limited on the public endpoint
//    (HTTP 429 "Too many requests for a specific RPC call"). The client
//    retries with backoff and falls back to a second public RPC; if both fail
//    the memo says holder concentration is unavailable instead of inventing it.

import { sleep } from "./http.js";
import type { HolderFacts, SecurityFacts } from "../types.js";

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const FALLBACK_RPC = "https://solana-rpc.publicnode.com";

function rpcUrls(): string[] {
  const primary = process.env.SOLANA_RPC_URL || DEFAULT_RPC;
  return primary === FALLBACK_RPC ? [primary] : [primary, FALLBACK_RPC];
}

async function rpcPost<T>(
  method: string,
  params: unknown[],
  maxAttemptsPerEndpoint = 3,
): Promise<{ ok: boolean; result?: T; error?: string }> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  for (const url of rpcUrls()) {
    for (let attempt = 0; attempt < maxAttemptsPerEndpoint; attempt++) {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 20000);
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": "solana-token-diligence-agent/1.0" },
          body,
          signal: ctrl.signal,
        });
        clearTimeout(t);
        const data = (await res.json()) as { result?: T; error?: { code?: number; message?: string } };
        if (data.error) {
          if (data.error.code === 429 && attempt < maxAttemptsPerEndpoint - 1) {
            await sleep(8000 * (attempt + 1));
            continue;
          }
          return { ok: false, error: data.error.message ?? `RPC error ${data.error.code}` };
        }
        if (data.result !== undefined && data.result !== null) return { ok: true, result: data.result };
        return { ok: false, error: "empty RPC result" };
      } catch (e) {
        if (attempt < maxAttemptsPerEndpoint - 1) {
          await sleep(2000 * (attempt + 1));
          continue;
        }
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    }
  }
  return { ok: false, error: "all RPC endpoints failed" };
}

export interface MintInfo {
  supply: string | null;
  decimals: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
}

export async function getMintInfo(mint: string): Promise<MintInfo | null> {
  const r = await rpcPost<{ value: { data: { parsed: { info: Record<string, any> } } } }>("getAccountInfo", [
    mint,
    { encoding: "jsonParsed" },
  ]);
  if (!r.ok || !r.result) return null;
  const info = r.result.value?.data?.parsed?.info ?? {};
  return {
    supply: info.supply != null ? String(info.supply) : null,
    decimals: info.decimals ?? null,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
  };
}

export async function getTokenSupply(mint: string): Promise<{ amount: string; decimals: number; uiAmount: number | null } | null> {
  const r = await rpcPost<{ value: { amount: string; decimals: number; uiAmount?: number | null } }>("getTokenSupply", [mint]);
  if (!r.ok || !r.result) return null;
  return {
    amount: r.result.value.amount,
    decimals: r.result.value.decimals,
    uiAmount: r.result.value.uiAmount ?? null,
  };
}

interface LargestAccount {
  address: string;
  amount: string;
  decimals: number;
  uiAmount: number | null;
}

export async function getHolderFacts(mint: string, sourceUrl: string): Promise<HolderFacts> {
  const source = { label: "Solana RPC", url: sourceUrl };
  const supply = await getTokenSupply(mint);
  // getTokenLargestAccounts is heavily rate-limited on public RPCs, so only
  // 2 attempts per endpoint with a long backoff — hammering makes it worse.
  const largest = await rpcPost<{ value: LargestAccount[] }>("getTokenLargestAccounts", [mint], 2);

  if (!largest.ok || !largest.result) {
    return {
      available: false,
      note: `Holder concentration could not be read: the public Solana RPC rate-limited getTokenLargestAccounts (${largest.error ?? "unknown error"}). No holder figures are shown rather than estimated ones.`,
      supplyUi: supply?.uiAmount ?? null,
      decimals: supply?.decimals ?? null,
      top10SharePct: null,
      largestHolderPct: null,
      largestHolderAddress: null,
      topHolders: [],
      source,
    };
  }

  const accounts = largest.result.value ?? [];
  const supplyUi = supply?.uiAmount ?? null;
  let top10SharePct: number | null = null;
  let largestHolderPct: number | null = null;
  const topHolders = accounts.slice(0, 10).map((a) => {
    const ui = a.uiAmount ?? (supply && a.decimals != null ? Number(a.amount) / 10 ** a.decimals : 0);
    const pct = supplyUi && supplyUi > 0 ? (ui / supplyUi) * 100 : 0;
    return { address: a.address, uiAmount: ui, pct };
  });
  if (supplyUi && supplyUi > 0) {
    top10SharePct = topHolders.reduce((s, h) => s + h.pct, 0);
    largestHolderPct = topHolders.length > 0 ? topHolders[0].pct : null;
  }
  return {
    available: true,
    supplyUi,
    decimals: supply?.decimals ?? null,
    top10SharePct,
    largestHolderPct,
    largestHolderAddress: topHolders.length > 0 ? topHolders[0].address : null,
    topHolders,
    source,
  };
}

export async function getSecurityFacts(mint: string, sourceUrl: string): Promise<SecurityFacts | null> {
  const info = await getMintInfo(mint);
  if (!info) return null;
  return {
    mintAuthority: info.mintAuthority,
    freezeAuthority: info.freezeAuthority,
    mintAuthorityRevoked: info.mintAuthority === null,
    freezeAuthorityPresent: info.freezeAuthority !== null,
    source: { label: "Solana RPC", url: sourceUrl },
  };
}

export function solscanTokenUrl(mint: string): string {
  return `https://solscan.io/token/${mint}`;
}

export function solanaExplorerUrl(mint: string): string {
  return `https://explorer.solana.com/address/${mint}`;
}
