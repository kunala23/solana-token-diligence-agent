// Small fetch helper: timeout, retries with backoff on 429/5xx, JSON parsing.

export async function fetchJson(
  url: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number; retries?: number } = {},
): Promise<{ ok: boolean; status: number; data: unknown; error?: string }> {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const retries = opts.retries ?? 2;
  let lastError = "";
  let lastStatus = 0;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      const res = await fetch(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": "solana-token-diligence-agent/1.0 (hackathon)",
          ...(opts.headers ?? {}),
        },
        signal: ctrl.signal,
      });
      clearTimeout(t);
      lastStatus = res.status;
      const text = await res.text();
      let data: unknown = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        return { ok: false, status: res.status, data: null, error: "non-JSON response" };
      }
      if (res.ok) return { ok: true, status: res.status, data };
      // Retry on rate-limit / server errors.
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const retryAfter = Number(res.headers.get("retry-after") ?? 0);
        await sleep((retryAfter > 0 ? retryAfter : 2 + attempt * 3) * 1000);
        continue;
      }
      const msg =
        (data as { status?: { error_message?: string } })?.status?.error_message ??
        (data as { error?: string })?.error ??
        `HTTP ${res.status}`;
      return { ok: false, status: res.status, data, error: String(msg) };
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (attempt < retries) await sleep(1500 * (attempt + 1));
    }
  }
  return { ok: false, status: lastStatus, data: null, error: lastError || "fetch failed" };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "n/a";
  if (n === 0) return "$0";
  const abs = Math.abs(n);
  if (abs < 0.0001) return `$${n.toExponential(2)}`;
  if (abs < 1) return `$${n.toFixed(4)}`;
  if (abs < 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (abs < 1_000_000) return `$${(n / 1000).toFixed(1)}K`;
  if (abs < 1_000_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  return `$${(n / 1_000_000_000).toFixed(2)}B`;
}

export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "n/a";
  return `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
}

export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "n/a";
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
