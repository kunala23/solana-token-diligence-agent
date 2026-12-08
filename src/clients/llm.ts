// LLM client — OpenAI-compatible chat completions, driven ONLY by env vars:
//   LLM_API_URL   (e.g. https://api.example.com/v1/chat/completions)
//   LLM_API_KEY   (optional, depending on the endpoint)
//   LLM_MODEL     (model name)
// Any OpenAI-compatible endpoint works, including free DeepSeek-compatible ones.
// The LLM receives ONLY structured JSON of already-fetched facts plus the
// instruction to draft memo prose. It never invents figures: the prompt
// forbids new numbers, and the rendered memo always shows the fetched figures
// from the JSON, not from the LLM text. If no LLM is configured or the call
// fails, the caller falls back to a deterministic template memo.

export interface LlmConfig {
  url: string;
  key: string | null;
  model: string;
}

export function getLlmConfig(): LlmConfig | null {
  const url = process.env.LLM_API_URL;
  const model = process.env.LLM_MODEL;
  if (!url || !model) return null;
  return { url, key: process.env.LLM_API_KEY ?? null, model };
}

/** Ask the LLM to draft the memo's prose sections from fetched facts only. */
export async function draftMemoProse(factsJson: string): Promise<{ prose: string | null; note: string | null }> {
  const cfg = getLlmConfig();
  if (!cfg) return { prose: null, note: "No LLM configured (LLM_API_URL / LLM_MODEL unset) — deterministic template memo used." };

  const system = [
    "You are a crypto due-diligence analyst writing a short memo.",
    "You will receive ONLY a JSON object of facts that were fetched live from CoinGecko, GeckoTerminal and Solana RPC.",
    "Rules: (1) Use ONLY the figures present in that JSON — never invent, estimate or round into a new number. (2) If a field is null or marked unavailable, say it is unavailable; do not fill the gap. (3) Write 3 short paragraphs: Verdict, What the data shows, Key risks. (4) Plain language, no hype, no investment advice, no price predictions. (5) Keep it under 250 words.",
  ].join(" ");

  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 60000);
    const res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.key ? { Authorization: `Bearer ${cfg.key}` } : {}),
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: `Fetched facts (JSON):\n${factsJson}\n\nWrite the memo prose now.` },
        ],
      }),
      signal: ctrl.signal,
    });
    clearTimeout(t);
    if (!res.ok) {
      return { prose: null, note: `LLM call failed (HTTP ${res.status}) — deterministic template memo used.` };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const prose = data.choices?.[0]?.message?.content?.trim() ?? null;
    if (!prose) return { prose: null, note: "LLM returned no text — deterministic template memo used." };
    return { prose, note: `Memo prose drafted by ${cfg.model} from fetched facts only.` };
  } catch (e) {
    return { prose: null, note: `LLM call failed (${e instanceof Error ? e.message : String(e)}) — deterministic template memo used.` };
  }
}
