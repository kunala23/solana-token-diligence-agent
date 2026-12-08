// Shared types for the memo engine. Every figure carries its source so the
// rendered memo can link each number to the data behind it.

export interface Source {
  label: string;
  url: string;
}

export interface Figure {
  /** Human-readable value, e.g. "$0.00000193" or "12.4%". */
  text: string;
  source: Source;
}

export interface PoolInfo {
  address: string;
  name: string;
  dex: string; // "" when GeckoTerminal does not report it (v2 pool attributes omit dex_id)
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  txns24h: number | null;
  fdvUsd: number | null;
  source: Source;
}

export interface Comparable {
  id: string;
  symbol: string;
  name: string;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  source: Source;
}

export interface HolderFacts {
  available: boolean;
  note?: string;
  supplyUi: number | null;
  decimals: number | null;
  top10SharePct: number | null;
  largestHolderPct: number | null;
  largestHolderAddress: string | null;
  topHolders: { address: string; uiAmount: number; pct: number }[];
  source: Source;
}

export interface SecurityFacts {
  mintAuthority: string | null; // null = revoked / none
  freezeAuthority: string | null; // null = none
  mintAuthorityRevoked: boolean | null; // null = unknown
  freezeAuthorityPresent: boolean | null;
  source: Source;
}

export interface MemoData {
  input: string;
  resolvedMint: string | null;
  isSolana: boolean;
  notSolanaNote: string | null;
  name: string;
  symbol: string;
  coingeckoId: string | null;
  coingeckoUrl: string | null;
  description: string | null;

  priceUsd: Figure | null;
  change24h: Figure | null;
  change7d: Figure | null;
  change30d: Figure | null;
  marketCapUsd: Figure | null;
  volume24hUsd: Figure | null;
  fdvUsd: Figure | null;
  categories: string[];

  topPool: PoolInfo | null;
  pools: PoolInfo[];
  priceHistory30d: { date: string; price: number }[];

  holders: HolderFacts | null;
  security: SecurityFacts | null;

  comparables: Comparable[];
  comparableCategory: string | null;

  verdictLabel: string;
  verdictText: string;
  risks: string[];
  prose: string | null; // LLM-drafted memo body, null when template fallback is used
  llmUsed: boolean;
  llmNote: string | null;
  /** Which live sources actually supplied data for this memo. */
  dataSources: string[];
  fetchedAt: string;
  warnings: string[];
}
