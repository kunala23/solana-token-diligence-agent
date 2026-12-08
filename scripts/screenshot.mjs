// Screenshot helper (dev-only): captures the web UI with real memos.
// Usage: node scripts/screenshot.mjs [baseUrl]
// Requires the server running (npm run dev / npm start).
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const base = process.argv[2] ?? "http://localhost:3100";
const outDir = new URL("../docs/screenshots/", import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`,
  args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

async function shot(query, file) {
  await page.goto(`${base}/${query ? `?q=${encodeURIComponent(query)}` : ""}`, { waitUntil: "networkidle" });
  if (query) {
    await page.waitForSelector("#memo:not(.hidden)", { timeout: 90000 });
    await page.waitForTimeout(800);
  } else {
    await page.waitForTimeout(1000);
  }
  await page.screenshot({ path: `${outDir}${file}`, fullPage: true });
  console.log("saved", file);
}

await shot(null, "ui-home.png");
await shot("BONK", "memo-bonk.png");
await shot("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "memo-usdc.png");
await shot("GqbCauojSjXgcNCJgLXC2GZ47tt1XqwnD9D9LWyWpump", "memo-satinu.png");
await browser.close();
console.log("done");
