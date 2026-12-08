// Memo engine: fetch facts from CoinGecko + GeckoTerminal + Solana RPC,
// compute a data-driven verdict + risks, optionally ask an LLM to draft the
// prose (facts-only), and render Markdown + HTML. No figure is ever invented:
// every number comes from a live API response or is shown as unavailable.

import {
  getCoin,
  getMarketChart,
  listCategories,
  getMarketsByCategory,
  coinPageUrl,
  isProEnabled,
  getOnchainToken,
  getOnchainTokenPools,
} from "./clients/coingecko.js";
import { getToken, getTokenPools, tokenPageUrl } from "./clients/geckoterminal.js";
import { getHolderFacts, getSecurityFacts, solscanTokenUrl } from "./clients/solana.js";
import { draftMemoProse } from "./clients/llm.js";
import { fmtNum, fmtPct, fmtUsd } from "./clients/http.js";
import { resolveInput } from "./resolve.js";
import type { Comparable, Figure, MemoData, PoolInfo, Source } from "./types.js";

const CG: Source = { label: "CoinGecko", url: "https://www.coingecko.com" };

function fig(text: string, source: Source): Figure {
  return { text, source };
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export async function buildMemo(input: string): Promise<MemoData> {
  const warnings: string[] = [];
  const resolved = await resolveInput(input);
  const mint = resolved.mint;
  const solscan = mint ? solscanTokenUrl(mint) : null;

  // ---- CoinGecko coin data -------------------------------------------------
  let coin = null as Awaited<ReturnType<typeof getCoin>>;
  if (resolved.coingeckoId) coin = await getCoin(resolved.coingeckoId);

  // If input was a raw mint address, try to match it to a CoinGecko coin via
  // the onchain token's coingecko_coin_id link (Pro onchain first, else GT).
  let gt = null as Awaited<ReturnType<typeof getToken>>;
  let gtFromPro = false;
  if (mint) {
    if (isProEnabled()) {
      gt = await getOnchainToken(mint);
      gtFromPro = gt !== null;
    }
    if (!gt) gt = await getToken(mint);
  }
  if (!coin && gt?.coingeckoCoinId) {
    try {
      coin = await getCoin(gt.coingeckoCoinId);
    } catch {
      warnings.push(`CoinGecko lookup for ${gt.coingeckoCoinId} failed; memo uses GeckoTerminal data only.`);
    }
  }

  const name = coin?.name ?? gt?.name ?? resolved.name ?? input;
  const symbol = coin?.symbol ?? gt?.symbol ?? resolved.symbol ?? "";
  const coingeckoId = coin?.id ?? resolved.coingeckoId ?? gt?.coingeckoCoinId ?? null;
  const coingeckoUrl = coingeckoId ? coinPageUrl(coingeckoId) : null;

  const cgSource: Source = coingeckoUrl ? { label: "CoinGecko", url: coingeckoUrl } : CG;

  // ---- Price history -------------------------------------------------------
  let priceHistory: { date: string; price: number }[] = [];
  if (coingeckoId) {
    try {
      priceHistory = await getMarketChart(coingeckoId, 30);
    } catch {
      warnings.push("CoinGecko 30-day price history unavailable.");
    }
  }

  // ---- On-chain token + pools ---------------------------------------------
  // Prefer CoinGecko Pro /onchain/* when a key is configured; otherwise use
  // the free GeckoTerminal API (same response shape). If Pro returns nothing,
  // fall back to GeckoTerminal rather than failing.
  const dataSources: string[] = [isProEnabled() ? "CoinGecko API (Pro)" : "CoinGecko API (public)"];
  let pools: PoolInfo[] = [];
  if (mint) {
    let proPools: PoolInfo[] = [];
    if (isProEnabled()) proPools = await getOnchainTokenPools(mint, 5);
    if (proPools.length > 0 || gtFromPro) dataSources.push("CoinGecko Onchain (Pro)");
    pools = proPools.length > 0 ? proPools : await getTokenPools(mint, 5);
    if (pools.length > 0 && proPools.length === 0) dataSources.push("GeckoTerminal");
    if (pools.length === 0) warnings.push("No pools found for this mint (CoinGecko Onchain + GeckoTerminal).");
    dataSources.push("Solana RPC");
  }
  // Top pool = highest 24h volume (most-traded pool is the meaningful one;
  // sorting by reserve can surface a huge stablecoin-side pool instead).
  const topPool = pools.length > 0 ? [...pools].sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0))[0] : null;

  // If CoinGecko has no price but GeckoTerminal does, use the pool price.
  const priceUsd = coin?.priceUsd ?? gt?.priceUsd ?? topPool?.priceUsd ?? null;

  // ---- Solana on-chain facts ----------------------------------------------
  let holders = null;
  let security = null;
  if (mint && solscan) {
    holders = await getHolderFacts(mint, solscan);
    if (!holders.available && holders.note) warnings.push(holders.note);
    try {
      security = await getSecurityFacts(mint, solscan);
    } catch {
      warnings.push("Solana mint-authority check failed.");
    }
    if (!security) warnings.push("Solana mint account could not be read; mint/freeze authority unknown.");
  }

  // ---- Comparables: same CoinGecko category -------------------------------
  const comparables: Comparable[] = [];
  let comparableCategory: string | null = null;
  if (coin && coin.categories.length > 0) {
    const cats = await listCategories();
    const nameToId = new Map(cats.map((c) => [c.name.toLowerCase(), c.category_id]));
    // Prefer specific categories (skip generic ecosystem buckets first pass).
    const orderedCats = [...coin.categories].sort((a, b) => {
      const generic = (s: string) => /ecosystem/i.test(s);
      return Number(generic(a)) - Number(generic(b));
    });
    for (const catName of orderedCats) {
      const catId = nameToId.get(catName.toLowerCase());
      if (!catId) continue;
      const rows = await getMarketsByCategory(catId, 6);
      const others = rows.filter((r) => r.id !== coin.id).slice(0, 3);
      if (others.length > 0) {
        comparableCategory = catName;
        for (const r of others) {
          comparables.push({
            id: r.id,
            symbol: r.symbol,
            name: r.name,
            marketCapUsd: r.marketCapUsd,
            volume24hUsd: r.volume24hUsd,
            priceUsd: r.priceUsd,
            priceChange24hPct: r.priceChange24hPct,
            source: { label: "CoinGecko", url: coinPageUrl(r.id) },
          });
        }
        break;
      }
    }
    if (comparables.length === 0) warnings.push("No same-category comparables found on CoinGecko.");
  }

  // ---- Verdict + risks (deterministic rules over fetched facts) -----------
  const { verdictLabel, verdictText, risks } = computeVerdict({
    name,
    symbol,
    priceUsd,
    marketCapUsd: coin?.marketCapUsd ?? gt?.marketCapUsd ?? null,
    volume24hUsd: coin?.volume24hUsd ?? gt?.volume24hUsd ?? null,
    change24h: coin?.change24hPct ?? null,
    change30d: coin?.change30dPct ?? null,
    topPool,
    holders,
    security,
    isSolana: mint !== null,
    categories: coin?.categories ?? [],
  });

  const gtSource: Source | null = gt ? { label: "GeckoTerminal", url: tokenPageUrl(gt.address) } : null;
  // Attribute each figure to the API it actually came from (CoinGecko first,
  // GeckoTerminal when CoinGecko has no value for the token).
  const mcapVal = coin?.marketCapUsd ?? gt?.marketCapUsd ?? null;
  const mcapSrc = coin?.marketCapUsd != null ? cgSource : (gtSource ?? CG);
  const volVal = coin?.volume24hUsd ?? gt?.volume24hUsd ?? null;
  const volSrc = coin?.volume24hUsd != null ? cgSource : (gtSource ?? CG);
  const fdvVal = coin?.fdvUsd ?? gt?.fdvUsd ?? null;
  const fdvSrc = coin?.fdvUsd != null ? cgSource : (gtSource ?? CG);

  const memo: MemoData = {
    input,
    resolvedMint: mint,
    isSolana: mint !== null,
    notSolanaNote: resolved.notSolanaNote,
    name,
    symbol,
    coingeckoId,
    coingeckoUrl,
    description: coin?.descriptionEn ?? null,
    priceUsd: priceUsd !== null ? fig(fmtUsd(priceUsd), priceSource(priceUsd, coin, gt, topPool)) : null,
    change24h: coin?.change24hPct != null ? fig(fmtPct(coin.change24hPct), cgSource) : null,
    change7d: coin?.change7dPct != null ? fig(fmtPct(coin.change7dPct), cgSource) : null,
    change30d: coin?.change30dPct != null ? fig(fmtPct(coin.change30dPct), cgSource) : null,
    marketCapUsd: mcapVal != null ? fig(fmtUsd(mcapVal), mcapSrc) : null,
    volume24hUsd: volVal != null ? fig(fmtUsd(volVal), volSrc) : null,
    fdvUsd: fdvVal != null ? fig(fmtUsd(fdvVal), fdvSrc) : null,
    categories: coin?.categories ?? [],
    topPool,
    pools,
    priceHistory30d: priceHistory,
    holders,
    security,
    comparables,
    comparableCategory,
    verdictLabel,
    verdictText,
    risks,
    prose: null,
    llmUsed: false,
    llmNote: null,
    dataSources,
    fetchedAt: new Date().toISOString(),
    warnings,
  };

  // ---- Optional LLM prose (facts-only; figures in the memo stay JSON-sourced)
  const factsJson = JSON.stringify(
    {
      token: { name, symbol, mint, coingeckoId, isSolana: mint !== null },
      priceUsd,
      change24hPct: coin?.change24hPct ?? null,
      change7dPct: coin?.change7dPct ?? null,
      change30dPct: coin?.change30dPct ?? null,
      marketCapUsd: coin?.marketCapUsd ?? gt?.marketCapUsd ?? null,
      volume24hUsd: coin?.volume24hUsd ?? gt?.volume24hUsd ?? null,
      topPool: topPool
        ? { name: topPool.name, dex: topPool.dex, liquidityUsd: topPool.liquidityUsd, volume24hUsd: topPool.volume24hUsd }
        : null,
      holders: holders?.available
        ? { top10SharePct: holders.top10SharePct, largestHolderPct: holders.largestHolderPct }
        : "unavailable",
      security: security
        ? { mintAuthorityRevoked: security.mintAuthorityRevoked, freezeAuthorityPresent: security.freezeAuthorityPresent }
        : "unavailable",
      comparables: comparables.map((c) => ({ symbol: c.symbol, marketCapUsd: c.marketCapUsd })),
      verdict: verdictLabel,
      risks,
    },
    null,
    2,
  );
  const { prose, note } = await draftMemoProse(factsJson);
  memo.prose = prose;
  memo.llmUsed = prose !== null;
  memo.llmNote = note;

  return memo;
}

function priceSource(
  _price: number,
  coin: Awaited<ReturnType<typeof getCoin>>,
  gt: Awaited<ReturnType<typeof getToken>>,
  topPool: PoolInfo | null,
): Source {
  if (coin?.priceUsd != null && coin.id) return { label: "CoinGecko", url: coinPageUrl(coin.id) };
  if (gt && topPool) return topPool.source;
  if (gt) return { label: "GeckoTerminal", url: tokenPageUrl(gt.address) };
  return CG;
}

interface VerdictInput {
  name: string;
  symbol: string;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  change24h: number | null;
  change30d: number | null;
  topPool: PoolInfo | null;
  holders: MemoData["holders"];
  security: MemoData["security"];
  isSolana: boolean;
  categories: string[];
}

function computeVerdict(v: VerdictInput): { verdictLabel: string; verdictText: string; risks: string[] } {
  const risks: string[] = [];
  let score = 0; // positive = healthier
  const liq = v.topPool?.liquidityUsd ?? null;

  if (!v.isSolana) {
    risks.push("Not a Solana token — Solana holder and mint-authority checks do not apply.");
  }
  if (liq !== null) {
    if (liq < 10_000) {
      risks.push(`Top pool liquidity is very thin (${fmtUsd(liq)}) — even small sells can move the price sharply and exits may fail.`);
      score -= 3;
    } else if (liq < 100_000) {
      risks.push(`Top pool liquidity is thin (${fmtUsd(liq)}) — slippage on larger trades is likely.`);
      score -= 1;
    } else {
      score += 1;
    }
  } else if (v.isSolana) {
    risks.push("No liquid pool found on GeckoTerminal — price may be stale or the token may be untradeable on DEXs.");
    score -= 2;
  }
  const isStable = v.categories.some((c) => /stablecoin/i.test(c));
  if (v.security) {
    if (v.security.mintAuthorityRevoked === false) {
      if (isStable) {
        risks.push("Mint authority is live — expected for a centrally-issued stablecoin (the issuer mints/burns against reserves); it is not a rug flag here.");
      } else {
        risks.push("Mint authority is still live — the creator can mint new tokens and dilute holders at any time.");
        score -= 2;
      }
    } else if (v.security.mintAuthorityRevoked === true) {
      score += 1;
    }
    if (v.security.freezeAuthorityPresent) {
      if (isStable) {
        risks.push("Freeze authority is present — standard for a centrally-issued stablecoin (issuer can freeze illicit funds).");
      } else {
        risks.push("Freeze authority is still live — token accounts can be frozen by the authority holder.");
        score -= 1;
      }
    }
  } else if (v.isSolana) {
    risks.push("Mint/freeze authority could not be verified from Solana RPC — treat authority status as unknown.");
    score -= 1;
  }
  if (v.holders?.available) {
    if ((v.holders.top10SharePct ?? 0) > 50) {
      risks.push(`Top 10 holders control ${v.holders.top10SharePct?.toFixed(1)}% of supply — a coordinated sell could crash the price.`);
      score -= 2;
    } else if ((v.holders.top10SharePct ?? 0) > 30) {
      risks.push(`Top 10 holders control ${v.holders.top10SharePct?.toFixed(1)}% of supply — moderately concentrated.`);
      score -= 1;
    } else {
      score += 1;
    }
    if ((v.holders.largestHolderPct ?? 0) > 20) {
      risks.push(`Largest single holder owns ${v.holders.largestHolderPct?.toFixed(1)}% of supply.`);
      score -= 1;
    }
  } else if (v.isSolana) {
    risks.push("Holder concentration unknown — the public Solana RPC rate-limited the largest-accounts query.");
  }
  if (v.change30d !== null && v.change30d < -50) {
    risks.push(`Price is down ${fmtPct(v.change30d)} over 30 days — strong downtrend.`);
    score -= 1;
  }
  if (v.marketCapUsd !== null && v.volume24hUsd !== null && v.marketCapUsd > 0) {
    const ratio = v.volume24hUsd / v.marketCapUsd;
    if (ratio < 0.01) risks.push("24h volume is under 1% of market cap — low trading interest / possible illiquidity.");
  }
  if (v.categories.some((c) => /meme/i.test(c))) {
    risks.push("Categorised as a meme token — price is driven mostly by attention, not fundamentals.");
  }
  if (risks.length === 0) risks.push("No red flags in the fetched data — standard risks (volatility, smart-contract risk) still apply.");

  let verdictLabel: string;
  let verdictText: string;
  if (!v.isSolana) {
    verdictLabel = "Not a Solana token";
    verdictText = `${v.name} (${v.symbol}) is listed on CoinGecko but has no Solana mint, so only CoinGecko market data is covered here.`;
  } else if (score <= -3) {
    verdictLabel = "High risk";
    verdictText = `${v.name} (${v.symbol}) shows multiple red flags in the fetched data — thin liquidity and/or live mint authority and/or concentrated holders. Treat as high risk.`;
  } else if (score < 0) {
    verdictLabel = "Caution";
    verdictText = `${v.name} (${v.symbol}) has some risk factors worth checking before any decision — see the risks below.`;
  } else {
    verdictLabel = "Looks established";
    verdictText = `${v.name} (${v.symbol}) shows no major red flags in the fetched data — reasonable liquidity, no live mint authority, and no extreme holder concentration.`;
  }
  return { verdictLabel, verdictText, risks };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function mdFig(f: Figure | null): string {
  if (!f) return "n/a";
  return `[${f.text}](${f.source.url})`;
}

export function renderMarkdown(m: MemoData): string {
  const L: string[] = [];
  L.push(`# Due-diligence memo: ${m.name} (${m.symbol})`);
  L.push("");
  L.push(`_Fetched ${m.fetchedAt} · Input: \`${m.input}\`${m.resolvedMint ? ` · Mint: [\`${m.resolvedMint}\`](${solscanTokenUrl(m.resolvedMint)})` : ""}_`);
  L.push("");
  if (m.notSolanaNote) {
    L.push(`> ⚠️ ${m.notSolanaNote}`);
    L.push("");
  }
  L.push(`## Verdict — ${m.verdictLabel}`);
  L.push("");
  L.push(m.verdictText);
  L.push("");
  if (m.prose) {
    L.push(m.prose);
    L.push("");
  }
  L.push("## Price & liquidity");
  L.push("");
  L.push(`- Price: ${mdFig(m.priceUsd)}`);
  L.push(`- 24h / 7d / 30d: ${mdFig(m.change24h)} / ${mdFig(m.change7d)} / ${mdFig(m.change30d)}`);
  L.push(`- Market cap: ${mdFig(m.marketCapUsd)} · 24h volume: ${mdFig(m.volume24hUsd)} · FDV: ${mdFig(m.fdvUsd)}`);
  if (m.topPool) {
    const p = m.topPool;
    L.push(`- Top pool: [${p.name}${p.dex ? ` (${p.dex})` : ""}](${p.source.url}) — liquidity ${fmtUsd(p.liquidityUsd)}, 24h volume ${fmtUsd(p.volume24hUsd)}, 24h txns ${fmtNum(p.txns24h)}`);
  } else {
    L.push(`- Top pool: n/a (no GeckoTerminal pool found)`);
  }
  if (m.coingeckoUrl) L.push(`- CoinGecko page: [${m.name}](${m.coingeckoUrl})`);
  L.push("");
  L.push("## Holder concentration");
  L.push("");
  if (m.holders?.available) {
    L.push(`- Total supply: ${fmtNum(m.holders.supplyUi)} (decimals: ${m.holders.decimals ?? "n/a"}) — [Solscan](${m.holders.source.url})`);
    L.push(`- Top 10 holders: ${m.holders.top10SharePct?.toFixed(1) ?? "n/a"}% of supply — [Solscan](${m.holders.source.url})`);
    L.push(`- Largest holder: ${m.holders.largestHolderPct?.toFixed(1) ?? "n/a"}% — \`${m.holders.largestHolderAddress ?? "n/a"}\` — [Solscan](${m.holders.source.url})`);
    for (const h of m.holders.topHolders.slice(0, 5)) {
      L.push(`  - \`${h.address.slice(0, 8)}…${h.address.slice(-4)}\`: ${h.pct.toFixed(2)}%`);
    }
  } else if (m.holders?.note) {
    L.push(`- Unavailable: ${m.holders.note}`);
  } else {
    L.push(`- Not checked (not a Solana token).`);
  }
  L.push("");
  L.push("## Security flags");
  L.push("");
  if (m.security) {
    L.push(`- Mint authority: ${m.security.mintAuthorityRevoked ? "✅ revoked (cannot mint more)" : `⚠️ LIVE — \`${m.security.mintAuthority}\``} — [Solscan](${m.security.source.url})`);
    L.push(`- Freeze authority: ${m.security.freezeAuthorityPresent ? `⚠️ present — \`${m.security.freezeAuthority}\`` : "✅ none"} — [Solscan](${m.security.source.url})`);
  } else {
    L.push(`- Mint/freeze authority: unknown (Solana mint account could not be read).`);
  }
  if (m.topPool) {
    L.push(`- Top pool liquidity: ${fmtUsd(m.topPool.liquidityUsd)} ${m.topPool.liquidityUsd !== null && m.topPool.liquidityUsd < 10_000 ? "(thin — high slippage risk)" : ""} — [GeckoTerminal](${m.topPool.source.url})`);
  }
  L.push("");
  L.push("## Same-category comparables");
  L.push("");
  if (m.comparables.length > 0) {
    L.push(`_Category: ${m.comparableCategory ?? "n/a"} (CoinGecko)_`);
    L.push("");
    for (const c of m.comparables) {
      L.push(`- [${c.name} (${c.symbol})](${c.source.url}) — mcap ${fmtUsd(c.marketCapUsd)}, 24h vol ${fmtUsd(c.volume24hUsd)}, 24h ${fmtPct(c.priceChange24hPct)}`);
    }
  } else {
    L.push("- None found.");
  }
  L.push("");
  L.push("## Risks");
  L.push("");
  for (const r of m.risks) L.push(`- ${r}`);
  L.push("");
  if (m.warnings.length > 0) {
    L.push("## Data notes");
    L.push("");
    for (const w of m.warnings) L.push(`- ${w}`);
    L.push("");
  }
  L.push("---");
  L.push(`_Data by [CoinGecko API](https://www.coingecko.com/en/api) · pools by [GeckoTerminal](https://www.geckoterminal.com) · on-chain facts by [Solana RPC](https://docs.solana.com/api/http) · ${m.llmUsed ? "Memo prose drafted by LLM from fetched facts only." : "Template memo (no LLM configured)."}_`);
  L.push(`_Sources used for this memo: ${m.dataSources.join(" · ")}_`);
  if (m.llmNote) L.push(`_${m.llmNote}_`);
  L.push("");
  return L.join("\n");
}

export function renderHtml(m: MemoData): string {
  // Markdown → minimal HTML (enough for the web UI; the page renders this).
  const md = renderMarkdown(m);
  const html = md
    .split("\n")
    .map((line) => {
      if (line.startsWith("# ")) return `<h1>${esc(line.slice(2))}</h1>`;
      if (line.startsWith("## ")) return `<h2>${esc(line.slice(3))}</h2>`;
      if (line.startsWith("- ") || line.startsWith("  - ")) {
        return `<li>${inlineMd(line.replace(/^(\s*)- /, ""))}</li>`;
      }
      if (line.startsWith("> ")) return `<blockquote>${inlineMd(line.slice(2))}</blockquote>`;
      if (line.trim() === "---") return "<hr>";
      if (line.trim() === "") return "";
      if (line.startsWith("_") && line.endsWith("_")) return `<p class="muted">${inlineMd(line.slice(1, -1))}</p>`;
      return `<p>${inlineMd(line)}</p>`;
    })
    .join("\n");
  // Wrap consecutive <li> in <ul>
  return html.replace(/(<li>.*?<\/li>\n?)+/g, (g) => `<ul>${g}</ul>`);
}

function inlineMd(s: string): string {
  let out = esc(s);
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return out;
}
