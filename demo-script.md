# Demo video script — Solana LP Planner (max 3:00)

Record the app running at http://localhost:8000 (run `python3 server.py` first).
Screen-record with voiceover in English. No face cam needed. Keep the mouse
slow and the numbers readable. Total: ~2:45.

## 0:00–0:15 — Hook (15s)
- Show the header: "Solana LP Planner — will the fees beat the impermanent loss?"
- Say: "Liquidity providers on Solana guess. This tool does the math with live
  CoinGecko data — fee income versus impermanent loss, before you deposit anything."

## 0:15–0:50 — Find a real pool (35s)
- Click the **SOL** chip. The pool table loads: live TVL, 24h volume, 24h change,
  pool age, screening fee APR.
- Say: "These are real Solana pools — Raydium, Orca, Meteora — live from
  CoinGecko's onchain API. No mock data."
- Click one pool row (a SOL/USDC pool with decent TVL).

## 0:50–1:20 — Pool detail + risk flags (30s)
- The price chart draws (switch 48h → 30d once).
- Point at the stats: TVL, 7-day average volume, FDV, trades.
- Point at the risk flags (e.g. pool age, FDV ÷ TVL, fading volume).
- Say: "Every number is live. The flags call out the risks the listing asks for —
  the numbers have to be right, and the risk has to be visible."

## 1:20–2:15 — The planner (55s)
- Investment $1,000, 30 days, fee % already filled from the DEX standard.
- Move the price scenario slider to **+25%** → read the result: projected fees,
  impermanent loss, net vs holding, break-even days, verdict badge.
- Move the slider to **−25%** → the verdict flips (or doesn't) — say: "Same pool,
  different scenario, different answer. That's the point."
- Point at the assumptions box: "Every assumption is printed — 7-day average
  volume, fee %, TVL held constant. Nothing hidden."
- Click **Save to decision log**.

## 2:15–2:35 — Compare + wallet (20s)
- Tick two more pools in the table → the compare table appears: fee APR and
  net-vs-HODL at +25% / −25% over 30 days on $1,000.
- Paste a wallet address in the wallet check → SOL balance appears, plus whether
  it holds the pool's two tokens.
- Say: "Read-only. No wallet connection, no signature, no transaction."

## 2:35–2:45 — Close (10s)
- Scroll to the decision log showing the saved plan.
- Say: "Solana LP Planner — live CoinGecko data, real Solana pools, and an
  answer before you deposit. Repo link is in the description."

## Recording checklist
- [ ] `python3 server.py` running, app open at http://localhost:8000
- [ ] Browser zoom 100%, window ~1280×800, dark theme visible
- [ ] Pick a pool with TVL over $100K and 24h volume over $50K for clean numbers
- [ ] Speak slowly; pause 1 second after each click so the UI can load
- [ ] Export ≤ 3:00, upload to YouTube/Loom/X as unlisted-or-public (anyone with the link)
- [ ] While recording, take the 4 screenshots for the README:
  `screenshots/1-pools-planner.png`, `2-pool-detail.png`, `3-compare.png`, `4-wallet.png`
