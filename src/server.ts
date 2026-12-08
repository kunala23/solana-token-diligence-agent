// Web server: Express serves the static UI and a JSON memo API.
// No frontend build step — public/index.html + public/app.js are plain files.

import { loadEnv } from "./env.js";
loadEnv();

import express from "express";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildMemo, renderHtml } from "./memo.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT ?? 3000);

app.use(express.static(join(__dirname, "..", "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get("/api/memo", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  if (!q) {
    res.status(400).json({ error: "Missing ?q= parameter. Pass a ticker (BONK) or a Solana mint address." });
    return;
  }
  try {
    const memo = await buildMemo(q);
    res.json({ ...memo, html: renderHtml(memo) });
  } catch (e) {
    res.status(404).json({ error: e instanceof Error ? e.message : String(e) });
  }
});

const server = app.listen(PORT, () => {
  console.log(`Solana Token Diligence Agent running at http://localhost:${PORT}`);
  console.log(`Try: http://localhost:${PORT}/api/memo?q=BONK`);
});
server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Run with a different port, e.g. PORT=3100 npm start`);
    process.exit(1);
  }
  throw err;
});
