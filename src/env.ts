// Minimal .env loader (no dependency): KEY=VALUE lines, ignores comments.
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function loadEnv(): void {
  const dir = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [join(dir, "..", ".env"), join(dir, ".env")]) {
    if (!existsSync(candidate)) continue;
    for (const line of readFileSync(candidate, "utf8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const eq = t.indexOf("=");
      if (eq === -1) continue;
      const key = t.slice(0, eq).trim();
      const val = t.slice(eq + 1).trim();
      if (key && process.env[key] === undefined) process.env[key] = val;
    }
    break;
  }
}
