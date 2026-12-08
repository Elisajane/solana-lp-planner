/* Solana LP Planner — frontend logic.
   All market data comes from the backend (/api/*), which proxies CoinGecko
   onchain data for Solana. No keys in the browser, nothing is signed. */

const $ = (id) => document.getElementById(id);

const POPULAR = [
  ["SOL", "So11111111111111111111111111111111111111112"],
  ["USDC", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"],
  ["USDT", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"],
  ["BONK", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263"],
  ["JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN"],
  ["RAY", "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R"],
  ["ORCA", "orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE"],
  ["WIF", "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm"],
];

// DEX standard fee tiers (percent of trade volume). The planner lets the user
// override this per pool — the assumption is always shown next to the result.
const FEE_BY_DEX = {
  raydium: 0.25, orca: 0.30, meteora: 0.20,
  pumpswap: 0.25, "pump.fun": 1.00, solfi: 0.25,
};

const state = {
  pools: [],          // pool summaries currently listed
  selected: null,     // selected pool detail object
  ohlcvDay: [],       // daily candles for the selected pool
  ohlcvHour: [],      // hourly candles for the selected pool
  chartMode: "hour",
  compare: new Map(), // address -> pool summary
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
async function get(path) {
  const res = await fetch(path);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
  return data;
}
function setStatus(msg) { $("status").textContent = msg || ""; }
const fmtUSD = (n) => {
  if (n == null || isNaN(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  if (a >= 1) return "$" + n.toFixed(2);
  return "$" + n.toFixed(4);
};
const fmtPct = (n, digits = 1) => (n == null || isNaN(n) ? "—" : (n >= 0 ? "+" : "") + n.toFixed(digits) + "%");
const fmtPrice = (n) => {
  if (n == null || isNaN(n)) return "—";
  if (n >= 1) return "$" + n.toFixed(4);
  if (n >= 0.01) return "$" + n.toFixed(6);
  return "$" + n.toExponential(2);
};
const ageDays = (iso) => {
  if (!iso) return null;
  return Math.max(0, (Date.now() - new Date(iso).getTime()) / 86400000);
};
const ageLabel = (iso) => {
  const d = ageDays(iso);
  if (d == null) return "—";
  if (d < 1) return Math.round(d * 24) + "h";
  if (d < 365) return Math.round(d) + "d";
  return (d / 365).toFixed(1) + "y";
};
function dexName(pool, included) {
  const rel = pool.relationships && pool.relationships.dex && pool.relationships.dex.data;
  if (!rel) return "—";
  const hit = (included || []).find((x) => x.type === "dex" && x.id === rel.id);
  return hit ? (hit.attributes.name || rel.id) : rel.id;
}
function tokenOf(pool, included, which) {
  const rel = pool.relationships && pool.relationships[which + "_token"] &&
    pool.relationships[which + "_token"].data;
  if (!rel) return null;
  const hit = (included || []).find((x) => x.type === "token" && x.id === rel.id);
  return hit ? hit.attributes : { address: rel.id, symbol: "?", name: "?" };
}
function poolSummary(pool, included) {
  const a = pool.attributes;
  const dexId = (pool.relationships && pool.relationships.dex && pool.relationships.dex.data || {}).id || "";
  const base = tokenOf(pool, included, "base");
  const quote = tokenOf(pool, included, "quote");
  const vol24 = parseFloat(a.volume_usd && a.volume_usd.h24 || 0);
  const tvl = parseFloat(a.reserve_in_usd || 0);
  const feePct = FEE_BY_DEX[dexId] != null ? FEE_BY_DEX[dexId] : 0.30;
  return {
    id: pool.id, address: a.address, name: a.name,
    dexId, dex: dexName(pool, included),
    price: parseFloat(a.base_token_price_usd || 0),
    tvl, vol24, fdv: parseFloat(a.fdv_usd || 0),
    ch24: parseFloat(a.price_change_percentage && a.price_change_percentage.h24 || 0),
    createdAt: a.pool_created_at,
    feePct, apr24: tvl > 0 ? (vol24 * feePct / 100 / tvl) * 365 * 100 : 0,
    baseMint: base && base.address, quoteMint: quote && quote.address,
    baseSymbol: base && base.symbol, quoteSymbol: quote && quote.symbol,
    txns24: a.transactions && a.transactions.h24 ? (a.transactions.h24.buys + a.transactions.h24.sells) : null,
  };
}

// ---------------------------------------------------------------------------
// 1. pool list
// ---------------------------------------------------------------------------
function renderPoolTable() {
  const table = $("poolTable");
  const body = $("poolBody");
  if (!state.pools.length) { table.style.display = "none"; return; }
  table.style.display = "";
  body.innerHTML = "";
  for (const p of state.pools) {
    const tr = document.createElement("tr");
    tr.className = "poolrow" + (state.selected && state.selected.address === p.address ? " selected" : "");
    const checked = state.compare.has(p.address) ? "checked" : "";
    tr.innerHTML =
      `<td><strong>${p.name}</strong><br><span class="small muted">${p.address.slice(0, 8)}…${p.address.slice(-4)}</span></td>` +
      `<td>${p.dex}</td>` +
      `<td>${fmtPrice(p.price)}</td>` +
      `<td>${fmtUSD(p.tvl)}</td>` +
      `<td>${fmtUSD(p.vol24)}</td>` +
      `<td class="${p.ch24 >= 0 ? "pos" : "neg"}">${fmtPct(p.ch24)}</td>` +
      `<td>${ageLabel(p.createdAt)}</td>` +
      `<td>${p.apr24 ? p.apr24.toFixed(0) + "%" : "—"}</td>` +
      `<td><input type="checkbox" data-cmp="${p.address}" ${checked} title="Compare"></td>`;
    tr.addEventListener("click", (ev) => {
      if (ev.target.matches("input[type=checkbox]")) return;
      selectPool(p);
    });
    tr.querySelector("input[type=checkbox]").addEventListener("change", (ev) => {
      if (ev.target.checked) {
        if (state.compare.size >= 3) { ev.target.checked = false; setStatus("Compare holds up to 3 pools."); return; }
        state.compare.set(p.address, p);
      } else state.compare.delete(p.address);
      renderCompare();
    });
    body.appendChild(tr);
  }
  renderCompare();
}

async function loadPoolsForToken(mint, label) {
  setStatus("Loading pools for " + (label || mint) + "…");
  try {
    const data = await get("/api/token/" + encodeURIComponent(mint) + "/pools");
    state.pools = (data.data || []).map((p) => poolSummary(p, data.included));
    state.pools.sort((a, b) => b.tvl - a.tvl);
    renderPoolTable();
    setStatus(state.pools.length ? "" : "No pools found for this token.");
  } catch (e) { setStatus("Could not load pools: " + e.message); }
}

async function searchToken(q) {
  setStatus("Searching…");
  try {
    const data = await get("/api/search?q=" + encodeURIComponent(q));
    const coins = (data.coins || []).slice(0, 8);
    const box = $("searchResults");
    if (!coins.length) { box.innerHTML = "<p class='small muted'>No token found.</p>"; setStatus(""); return; }
    box.innerHTML = coins.map((c, i) =>
      `<button class="chip" data-coin="${c.id}" style="margin:4px 4px 0 0">${c.name} (${c.symbol})${c.market_cap_rank ? " #" + c.market_cap_rank : ""}</button>`).join("");
    box.querySelectorAll("[data-coin]").forEach((btn) => btn.addEventListener("click", async () => {
      setStatus("Resolving " + btn.dataset.coin + " on Solana…");
      try {
        const coin = await get("/api/coin/" + encodeURIComponent(btn.dataset.coin));
        const mint = coin.platforms && coin.platforms.solana;
        if (!mint) { setStatus(coin.name + " has no Solana mint address on CoinGecko."); return; }
        loadPoolsForToken(mint, coin.name);
      } catch (e) { setStatus("Could not resolve token: " + e.message); }
    }));
    setStatus("");
  } catch (e) { setStatus("Search failed: " + e.message); }
}

// ---------------------------------------------------------------------------
// 2. pool detail + chart
// ---------------------------------------------------------------------------
async function selectPool(p) {
  state.selected = p;
  $("detailSection").style.display = "";
  $("plannerSection").style.display = "";
  $("poolName").textContent = p.name + " · " + p.dex + " · " + p.address;
  $("feeInput").value = p.feePct;
  renderPoolTable();
  drawChart();
  try {
    const [day, hour] = await Promise.all([
      get("/api/pool/" + encodeURIComponent(p.address) + "/ohlcv?timeframe=day&limit=30"),
      get("/api/pool/" + encodeURIComponent(p.address) + "/ohlcv?timeframe=hour&limit=48"),
    ]);
    state.ohlcvDay = (day.data && day.data.attributes && day.data.attributes.ohlcv_list) || [];
    state.ohlcvHour = (hour.data && hour.data.attributes && hour.data.attributes.ohlcv_list) || [];
    drawChart();
    renderPoolStats();
    calculate();
  } catch (e) {
    $("chartNote").textContent = "Price history unavailable right now (" + e.message + "). Planner still works from 24h figures.";
    renderPoolStats();
    calculate();
  }
}

function renderPoolStats() {
  const p = state.selected;
  if (!p) return;
  const avg7 = avgDailyVolume();
  const stats = [
    ["Price", fmtPrice(p.price), p.baseSymbol + " in USD"],
    ["TVL", fmtUSD(p.tvl), "reserve in USD"],
    ["Vol 24h", fmtUSD(p.vol24), "all trades, 24h"],
    ["Avg vol / day", fmtUSD(avg7), "7-day average from daily candles"],
    ["FDV", fmtUSD(p.fdv), p.tvl > 0 ? "FDV ÷ TVL = " + (p.fdv / p.tvl).toFixed(1) + "×" : ""],
    ["24h change", fmtPct(p.ch24), "base token price"],
    ["Trades 24h", p.txns24 != null ? p.txns24.toLocaleString() : "—", "buys + sells"],
    ["Pool age", ageLabel(p.createdAt), p.createdAt ? new Date(p.createdAt).toLocaleDateString() : ""],
  ];
  $("poolStats").innerHTML = stats.map(([k, v, s]) =>
    `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("");
  const flags = [];
  const age = ageDays(p.createdAt);
  if (age != null && age < 7) flags.push(["warn", `Pool is only ${ageLabel(p.createdAt)} old — new pools can disappear, migrate, or rug.`]);
  if (p.tvl > 0 && p.fdv / p.tvl > 5) flags.push(["warn", `FDV is ${(p.fdv / p.tvl).toFixed(1)}× TVL — thin liquidity against a large valuation.`]);
  if (avg7 > 0 && p.vol24 < 0.5 * avg7) flags.push(["warn", "24h volume is under half the 7-day average — volume is fading."]);
  if (Math.abs(p.ch24) > 20) flags.push(["warn", `Price moved ${fmtPct(p.ch24)} in 24h — high volatility, IL swings both ways.`]);
  if (!flags.length) flags.push(["", "No red flags from these checks. That is not a safety guarantee — always check the token itself."]);
  $("riskFlags").innerHTML = flags.map(([c, t]) => `<li class="${c}">${t}</li>`).join("");
}

function avgDailyVolume() {
  if (!state.ohlcvDay.length) return 0;
  const last7 = state.ohlcvDay.slice(-7);
  return last7.reduce((s, c) => s + (c[5] || 0), 0) / last7.length;
}

function drawChart() {
  const canvas = $("chart");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0f1524"; ctx.fillRect(0, 0, W, H);
  const data = state.chartMode === "hour" ? state.ohlcvHour : state.ohlcvDay;
  $("chartNote").textContent = state.chartMode === "hour"
    ? "Hourly closes, last 48h · bars = hourly volume"
    : "Daily closes, last 30d · bars = daily volume";
  if (!data.length) {
    ctx.fillStyle = "#93a1bd"; ctx.font = "14px sans-serif";
    ctx.fillText(state.selected ? "Loading price history…" : "Select a pool to see its price history.", 20, 40);
    return;
  }
  const closes = data.map((c) => c[4]);
  const vols = data.map((c) => c[5] || 0);
  const min = Math.min(...closes), max = Math.max(...closes);
  const vmax = Math.max(...vols, 1);
  const pad = 12, top = 14, chartH = H * 0.68;
  const x = (i) => pad + (i / (data.length - 1)) * (W - pad * 2);
  const y = (v) => top + (1 - (v - min) / ((max - min) || 1)) * chartH;
  // volume bars
  ctx.fillStyle = "rgba(141,198,63,0.25)";
  data.forEach((c, i) => {
    const bh = (c[5] / vmax) * (H - chartH - top - 8);
    ctx.fillRect(x(i) - 2, H - 8 - bh, 4, bh);
  });
  // price line
  ctx.strokeStyle = "#8dc63f"; ctx.lineWidth = 2; ctx.beginPath();
  data.forEach((c, i) => { i === 0 ? ctx.moveTo(x(i), y(c[4])) : ctx.lineTo(x(i), y(c[4])); });
  ctx.stroke();
  ctx.fillStyle = "#93a1bd"; ctx.font = "12px sans-serif";
  ctx.fillText(fmtPrice(max), 8, top + 10);
  ctx.fillText(fmtPrice(min), 8, top + chartH);
  const first = new Date(data[0][0] * 1000).toLocaleDateString();
  const last = new Date(data[data.length - 1][0] * 1000).toLocaleDateString();
  ctx.fillText(first + " → " + last, 8, H - 12);
}

// ---------------------------------------------------------------------------
// 3. LP planner math
// ---------------------------------------------------------------------------
function ilPctForMove(movePct) {
  // constant-product 50/50 pool; r = new price / old price
  const r = 1 + movePct / 100;
  if (r <= 0) return -1;
  return 2 * Math.sqrt(r) / (1 + r) - 1; // <= 0
}
function netVsHodl(pool, investment, days, feePct, movePct, avgVol) {
  const dailyYield = pool.tvl > 0 && avgVol > 0 ? (avgVol * feePct / 100) / pool.tvl : 0;
  const fees = investment * dailyYield * days;
  const r = 1 + movePct / 100;
  const hodl = investment * (0.5 + 0.5 * r);
  const ilLoss = hodl * ilPctForMove(movePct);
  return { fees, ilLoss, net: fees + ilLoss, dailyYield, hodl };
}
function calculate() {
  const p = state.selected;
  const box = $("planResult");
  if (!p) { box.innerHTML = ""; return; }
  const inv = parseFloat($("invInput").value) || 0;
  const days = parseFloat($("daysInput").value) || 0;
  const feePct = parseFloat($("feeInput").value) || 0;
  const move = parseFloat($("scenarioInput").value) || 0;
  $("scenarioLabel").textContent = (move >= 0 ? "+" : "") + move + "%";
  const avgVol = avgDailyVolume() || p.vol24;
  const r = netVsHodl(p, inv, days, feePct, move, avgVol);
  const feeApr = r.dailyYield * 365 * 100;
  const breakEven = r.dailyYield > 0 && r.ilLoss < 0
    ? (-r.ilLoss) / (inv * r.dailyYield) : null;
  const good = r.net >= 0;
  box.innerHTML =
    `<div class="grid">
      <div class="stat"><div class="k">Projected fees</div><div class="v pos">${fmtUSD(r.fees)}</div><div class="s">fee APR ${feeApr.toFixed(0)}% · ${days}d</div></div>
      <div class="stat"><div class="k">Impermanent loss</div><div class="v neg">${fmtUSD(r.ilLoss)}</div><div class="s">${fmtPct(ilPctForMove(move) * 100)} at ${fmtPct(move)} move</div></div>
      <div class="stat"><div class="k">Net vs just holding</div><div class="v ${good ? "pos" : "neg"}">${fmtUSD(r.net)}</div><div class="s">fees + IL, vs holding both tokens</div></div>
      <div class="stat"><div class="k">Break-even</div><div class="v">${breakEven == null ? "—" : breakEven.toFixed(1) + " days"}</div><div class="s">days of fees to cover this IL</div></div>
    </div>
    <div class="verdict ${good ? "good" : "bad"}">${good ? "✓ FEES COVER THE IL" : "✗ FEES DON'T COVER THE IL"}</div>
    <div class="assump"><strong>Assumptions (shown, not hidden):</strong> 50/50 constant-product pool;
    avg daily volume ${fmtUSD(avgVol)} (${state.ohlcvDay.length ? "7-day average from daily candles" : "24h volume, no history loaded"});
    fee ${feePct}% of volume; TVL ${fmtUSD(p.tvl)}; volume and TVL held constant;
    no compounding, no gas, no price impact on entry/exit; quote token treated as stable.
    Change the inputs and the verdict updates — the math is the point, not a promise.</div>`;
  state.lastCalc = { inv, days, feePct, move, fees: r.fees, ilLoss: r.ilLoss, net: r.net, good };
}

// ---------------------------------------------------------------------------
// 4. compare
// ---------------------------------------------------------------------------
function renderCompare() {
  const section = $("compareSection");
  const table = $("compareTable");
  if (state.compare.size < 2) {
    section.style.display = state.compare.size ? "" : "none";
    table.innerHTML = state.compare.size
      ? "<tr><td class='muted'>Tick one more pool to compare.</td></tr>" : "";
    return;
  }
  section.style.display = "";
  const pools = [...state.compare.values()];
  const rows = [
    ["Pool", pools.map((p) => `<strong>${p.name}</strong><br><span class="small muted">${p.dex}</span>`)],
    ["TVL", pools.map((p) => fmtUSD(p.tvl))],
    ["Vol 24h", pools.map((p) => fmtUSD(p.vol24))],
    ["Fee APR (24h)", pools.map((p) => (p.apr24 ? p.apr24.toFixed(0) + "%" : "—"))],
    ["Net vs HODL · +25% · 30d · $1,000", pools.map((p) => {
      const n = netVsHodl(p, 1000, 30, p.feePct, 25, p.vol24);
      return `<span class="${n.net >= 0 ? "pos" : "neg"}">${fmtUSD(n.net)}</span>`;
    })],
    ["Net vs HODL · −25% · 30d · $1,000", pools.map((p) => {
      const n = netVsHodl(p, 1000, 30, p.feePct, -25, p.vol24);
      return `<span class="${n.net >= 0 ? "pos" : "neg"}">${fmtUSD(n.net)}</span>`;
    })],
    ["Age", pools.map((p) => ageLabel(p.createdAt))],
  ];
  table.innerHTML = "<tbody>" + rows.map(([k, vs]) =>
    `<tr><td><strong>${k}</strong></td>${vs.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("") + "</tbody>";
}

// ---------------------------------------------------------------------------
// 5. wallet check (read-only)
// ---------------------------------------------------------------------------
async function checkWallet() {
  const addr = $("walletInput").value.trim();
  const box = $("walletResult");
  if (addr.length < 32 || addr.length > 44) { box.innerHTML = "<p class='neg'>That doesn't look like a Solana address (32–44 characters).</p>"; return; }
  box.innerHTML = "<p class='muted'>Checking onchain (read-only)…</p>";
  try {
    const w = await get("/api/wallet/" + encodeURIComponent(addr));
    const p = state.selected;
    let lines = `<p><strong>SOL:</strong> ${w.sol.toFixed(4)}` +
      (w.sol_usd_price ? ` (≈ ${fmtUSD(w.sol * w.sol_usd_price)})` : "") + "</p>";
    if (p) {
      const has = (mint) => w.tokens.find((t) => t.mint === mint);
      const b = has(p.baseMint), q = has(p.quoteMint);
      lines += `<p>Selected pool <strong>${p.name}</strong>: ` +
        `${p.baseSymbol || "base"} ${b ? `<span class="pos">${b.amount.toLocaleString()} held</span>` : "<span class='neg'>not held</span>"} · ` +
        `${p.quoteSymbol || "quote"} ${q ? `<span class="pos">${q.amount.toLocaleString()} held</span>` : "<span class='neg'>not held</span>"}</p>`;
    }
    if (w.tokens.length) {
      lines += `<p class="small muted">Other SPL tokens in this wallet (${w.tokens.length}): ` +
        w.tokens.slice(0, 10).map((t) => `${t.mint.slice(0, 6)}… (${t.amount.toLocaleString()})`).join(", ") + "</p>";
    } else {
      lines += "<p class='small muted'>No SPL token accounts with a balance.</p>";
    }
    box.innerHTML = lines;
  } catch (e) {
    box.innerHTML = "<p class='neg'>Wallet lookup failed: " + e.message + "</p>";
  }
}

// ---------------------------------------------------------------------------
// 6. decision log (localStorage only)
// ---------------------------------------------------------------------------
function loadLog() {
  try { return JSON.parse(localStorage.getItem("lp-decisions") || "[]"); }
  catch { return []; }
}
function renderLog() {
  const log = loadLog();
  $("decisionLog").innerHTML = log.length ? log.slice().reverse().map((d) =>
    `<div class="logitem"><span class="t">${new Date(d.ts).toLocaleString()}</span><br>
    <strong>${d.pool}</strong> — $${d.inv} for ${d.days}d at ${d.feePct}% fee, ${d.move >= 0 ? "+" : ""}${d.move}% move →
    fees ${fmtUSD(d.fees)}, IL ${fmtUSD(d.ilLoss)}, net <span class="${d.net >= 0 ? "pos" : "neg"}">${fmtUSD(d.net)}</span>
    (${d.good ? "fees cover IL" : "fees don't cover IL"})</div>`).join("")
    : "<p class='muted'>Nothing saved yet. Run the planner, then save the plan.</p>";
}
function saveDecision() {
  if (!state.selected || !state.lastCalc) return;
  const log = loadLog();
  log.push({ ts: Date.now(), pool: state.selected.name + " (" + state.selected.dex + ")", ...state.lastCalc });
  localStorage.setItem("lp-decisions", JSON.stringify(log));
  renderLog();
  setStatus("Saved to the decision log.");
}

// ---------------------------------------------------------------------------
// wire up + init
// ---------------------------------------------------------------------------
$("popular").innerHTML = POPULAR.map(([sym, mint]) =>
  `<button class="chip" data-mint="${mint}">${sym}</button>`).join("");
$("popular").querySelectorAll("[data-mint]").forEach((btn) => btn.addEventListener("click", () => {
  document.querySelectorAll("#popular .chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  loadPoolsForToken(btn.dataset.mint, btn.textContent);
}));
$("mintBtn").addEventListener("click", () => {
  const m = $("mintInput").value.trim();
  if (m) loadPoolsForToken(m);
});
$("searchBtn").addEventListener("click", () => {
  const q = $("searchInput").value.trim();
  if (q) searchToken(q);
});
$("searchInput").addEventListener("keydown", (e) => { if (e.key === "Enter") $("searchBtn").click(); });
$("chartHourly").addEventListener("click", () => { state.chartMode = "hour"; drawChart(); });
$("chartDaily").addEventListener("click", () => { state.chartMode = "day"; drawChart(); });
$("calcBtn").addEventListener("click", calculate);
$("scenarioInput").addEventListener("input", calculate);
$("saveBtn").addEventListener("click", saveDecision);
$("walletBtn").addEventListener("click", checkWallet);
$("clearLogBtn").addEventListener("click", () => { localStorage.removeItem("lp-decisions"); renderLog(); });
renderLog();
loadPoolsForToken(POPULAR[0][1], "SOL"); // default view: SOL pools
