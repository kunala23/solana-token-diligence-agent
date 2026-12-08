const form = document.getElementById("form");
const input = document.getElementById("q");
const go = document.getElementById("go");
const statusEl = document.getElementById("status");
const memoEl = document.getElementById("memo");
const rawEl = document.getElementById("raw");
const rawJson = document.getElementById("rawjson");

function showStatus(msg, kind) {
  statusEl.className = kind || "";
  statusEl.textContent = msg;
  statusEl.classList.remove("hidden");
}

async function run(q) {
  memoEl.classList.add("hidden");
  rawEl.classList.add("hidden");
  go.disabled = true;
  go.textContent = "Working…";
  showStatus(`Fetching CoinGecko + GeckoTerminal + Solana RPC data for “${q}”…`, "loading");
  try {
    const res = await fetch(`/api/memo?q=${encodeURIComponent(q)}`);
    const data = await res.json();
    if (!res.ok) {
      showStatus(`❌ ${data.error || "Lookup failed."}`, "error");
      return;
    }
    statusEl.classList.add("hidden");
    memoEl.innerHTML = data.html || "<p>Memo could not be rendered.</p>";
    memoEl.classList.remove("hidden");
    const { html, ...rest } = data;
    rawJson.textContent = JSON.stringify(rest, null, 2);
    rawEl.classList.remove("hidden");
  } catch (e) {
    showStatus(`❌ Network error: ${e.message}`, "error");
  } finally {
    go.disabled = false;
    go.textContent = "Run diligence";
  }
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (q) run(q);
});

document.querySelectorAll(".examples button").forEach((b) => {
  b.addEventListener("click", () => {
    input.value = b.dataset.q;
    run(b.dataset.q);
  });
});

// Deep-link: ?q=BONK runs immediately.
const params = new URLSearchParams(location.search);
if (params.get("q")) {
  input.value = params.get("q");
  run(params.get("q"));
}
