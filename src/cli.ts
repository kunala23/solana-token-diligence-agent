// CLI: npm run memo -- <ticker-or-address>
// Prints the memo as Markdown to stdout. Exit code 1 on resolution/fetch failure.

import { loadEnv } from "./env.js";
loadEnv();

import { buildMemo, renderMarkdown } from "./memo.js";

const input = process.argv.slice(2).join(" ").trim();
if (!input) {
  console.error("Usage: npm run memo -- <ticker-or-address>");
  console.error("Examples:");
  console.error("  npm run memo -- BONK");
  console.error("  npm run memo -- EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v   # USDC mint");
  process.exit(2);
}

try {
  const memo = await buildMemo(input);
  process.stdout.write(renderMarkdown(memo));
  process.stdout.write("\n");
} catch (e) {
  console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
