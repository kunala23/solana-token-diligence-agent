# Due-diligence memo: USDC (USDC)

_Fetched 2026-12-08T03:33:51.392Z · Input: `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` · Mint: [`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`](https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v)_

## Verdict — Looks established

USDC (USDC) shows no major red flags in the fetched data — reasonable liquidity, no live mint authority, and no extreme holder concentration.

## Price & liquidity

- Price: [$0.9998](https://www.coingecko.com/en/coins/usd-coin)
- 24h / 7d / 30d: [+0.0%](https://www.coingecko.com/en/coins/usd-coin) / [+0.0%](https://www.coingecko.com/en/coins/usd-coin) / [+0.0%](https://www.coingecko.com/en/coins/usd-coin)
- Market cap: [$69.32B](https://www.coingecko.com/en/coins/usd-coin) · 24h volume: [$19.31B](https://www.coingecko.com/en/coins/usd-coin) · FDV: [$69.33B](https://www.coingecko.com/en/coins/usd-coin)
- Top pool: [MONERO / USDC](https://www.geckoterminal.com/solana/pools/6XBYZTGMVRbn9F8jAhZUxy4k5PLmB2HTTxgMZXVZZvcn) — liquidity $871.49M, 24h volume $2.18M, 24h txns 472
- CoinGecko page: [USDC](https://www.coingecko.com/en/coins/usd-coin)

## Holder concentration

- Unavailable: Holder concentration could not be read: the public Solana RPC rate-limited getTokenLargestAccounts (Too many requests for a specific RPC call). No holder figures are shown rather than estimated ones.

## Security flags

- Mint authority: ⚠️ LIVE — `BJE5MMbqXjVwjAF7oxwPYXnTXDyspzZyt4vwenNw5ruG` — [Solscan](https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v)
- Freeze authority: ⚠️ present — `7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar` — [Solscan](https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v)
- Top pool liquidity: $871.49M  — [GeckoTerminal](https://www.geckoterminal.com/solana/pools/6XBYZTGMVRbn9F8jAhZUxy4k5PLmB2HTTxgMZXVZZvcn)

## Same-category comparables

_Category: Stablecoins (CoinGecko)_

- [Tether (USDT)](https://www.coingecko.com/en/coins/tether) — mcap $171.79B, 24h vol $63.99B, 24h +0.0%
- [USDS (USDS)](https://www.coingecko.com/en/coins/usds) — mcap $7.23B, 24h vol $633.21M, 24h -0.0%
- [Ethena USDe (USDE)](https://www.coingecko.com/en/coins/ethena-usde) — mcap $4.58B, 24h vol $67.70M, 24h +0.0%

## Risks

- Mint authority is live — expected for a centrally-issued stablecoin (the issuer mints/burns against reserves); it is not a rug flag here.
- Freeze authority is present — standard for a centrally-issued stablecoin (issuer can freeze illicit funds).
- Holder concentration unknown — the public Solana RPC rate-limited the largest-accounts query.

## Data notes

- Holder concentration could not be read: the public Solana RPC rate-limited getTokenLargestAccounts (Too many requests for a specific RPC call). No holder figures are shown rather than estimated ones.

---
_Data by [CoinGecko API](https://www.coingecko.com/en/api) · pools by [GeckoTerminal](https://www.geckoterminal.com) · on-chain facts by [Solana RPC](https://docs.solana.com/api/http) · Template memo (no LLM configured)._
_Sources used for this memo: CoinGecko API (public) · GeckoTerminal · Solana RPC_
_No LLM configured (LLM_API_URL / LLM_MODEL unset) — deterministic template memo used._

