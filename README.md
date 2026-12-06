# Solana LP Planner

**Will the fees beat the impermanent loss?** A planning tool for Solana liquidity
providers: pick a real Solana DEX pool, see its live volume, TVL and price history,
then simulate a position — projected fee income vs impermanent loss — with every
assumption shown next to the result.

Built for **Long Tail: Trading & Financial Markets with CoinGecko Data**
(CoinGecko API Hackathon on Solana, Superteam Earn). Track: **Trading &
Financial Markets**. This is a new project, built December 2026 for the hackathon.

> This tool plans positions. It does not trade, hold funds, or give financial advice.

## Screenshots

| Pool list & planner | Pool detail & risk flags |
|---|---|
| ![Pool list and LP planner](screenshots/1-pools-planner.png) | ![Pool detail with price chart and risk flags](screenshots/2-pool-detail.png) |

| Pool comparison | Wallet check |
|---|---|
| ![Compare up to 3 pools](screenshots/3-compare.png) | ![Read-only wallet check](screenshots/4-wallet.png) |

## How to run

No build step, no dependencies — Python 3 only (standard library).

```bash
python3 server.py
# open http://localhost:8000
```

Custom port:

```bash
PORT=8080 python3 server.py
```

Optional — a CoinGecko API key (raises rate limits and switches the onchain
source to the official CoinGecko endpoints). Without it the app still works
fully, using CoinGecko's keyless onchain data service:

```bash
cp .env.example .env   # then put your key in .env, or:
COINGECKO_API_KEY=CG-... python3 server.py
```

Never commit a real key. `.env` is git-ignored.

## What it does

1. **Find a Solana pool** — top pools for SOL, USDC, USDT, BONK, JUP, RAY, ORCA,
   WIF, or any token by name search (CoinGecko search → Solana mint) or by pasting
   a mint address. Live TVL, 24h volume, 24h change, pool age, and a screening
   fee APR (24h volume × DEX fee ÷ TVL × 365).
2. **Pool detail** — price chart (48h hourly / 30d daily candles with volume),
   TVL, FDV, trades, and explicit risk flags: pool age, FDV ÷ TVL, fading
   volume, 24h volatility.
3. **LP planner** — enter investment, holding days, fee %, and a price scenario
   (−50%…+100%). It shows projected fees, impermanent loss, net vs just holding,
   and break-even days, with the verdict **FEES COVER THE IL** or
   **FEES DON'T COVER THE IL**. Math: IL = 2·√r ÷ (1+r) − 1 for a 50/50
   constant-product pool; fees = 7-day average daily volume × fee% ÷ TVL.
   All assumptions are printed under the result.
4. **Compare** — tick up to 3 pools to compare fee APR and net-vs-HODL at
   +25% and −25% over 30 days on $1,000.
5. **Wallet check (read-only)** — paste a Solana address; the app shows SOL
   balance and whether the wallet already holds the selected pool's two tokens.
   Read-only Solana JSON-RPC. No wallet connection, no signature, no transaction.
6. **Decision log** — saved plans are stored in the browser only, so a decision
   can be reviewed later instead of re-made from memory.

## How CoinGecko API is used

CoinGecko data is the core of the product — every number on screen comes from it:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/tokens/{mint}/pools` | Top pools for a token (TVL, volume, price, FDV, age, DEX) |
| `GET /onchain/networks/solana/pools/{address}` | Pool detail (reserves, volume windows, transactions) |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/{day,hour}` | Price history + daily volume (drives the fee estimate) |
| `GET /onchain/networks/solana/pools` | Trending Solana pools (default view) |
| `GET /search` and `GET /coins/{id}` | Token search → Solana mint address |
| `GET /simple/price?ids=solana` | SOL price for the wallet check |

The backend (`server.py`) calls the official CoinGecko onchain endpoints
(`api.coingecko.com/api/v3/onchain/...`) when `COINGECKO_API_KEY` is set, and
otherwise calls CoinGecko's onchain data service
(`api.geckoterminal.com/api/v2/...`) — the same onchain data, no key needed —
so the app runs with zero setup. Responses are cached server-side (45–300s) to
stay inside the free-tier rate limits.

Market data by [CoinGecko](https://www.coingecko.com/).

## How Solana is used

- **All pool data is Solana onchain data** — every pool shown is a real
  Raydium / Orca / Meteora / PumpSwap pool on Solana mainnet, fetched through
  CoinGecko's onchain API with network `solana`.
- **Wallet check via Solana JSON-RPC** — `getBalance` and
  `getTokenAccountsByOwner` against public mainnet RPC, read-only. It shows a
  wallet's SOL and SPL token balances and flags whether it holds the selected
  pool's tokens. Nothing is signed and no wallet is ever connected.
- **Fee tiers are the real DEX fees** — Raydium 0.25%, Orca 0.30%, Meteora
  0.20%, PumpSwap 0.25%, pump.fun 1.00% (user-overridable, assumption shown).

## Project structure

```
server.py            # stdlib-only server: static files + CoinGecko/Solana proxy
static/index.html    # single-page UI
static/app.js        # pool search, charts, planner math, compare, wallet, log
static/style.css     # dark theme
.env.example         # optional CoinGecko API key (never commit a real one)
demo-script.md       # 3-minute demo video script
screenshots/         # README screenshots
```

## Known limits

- Fee tiers are DEX standards; a pool can use a different tier — the planner
  lets you override it, and the assumption is printed with the result.
- 7-day average volume comes from daily candles; very new pools have less history.
- IL math assumes a 50/50 constant-product pool; concentrated-liquidity (Orca
  Whirlpool / Meteora DLMM) positions behave differently out of range, and the
  planner says so in its assumptions.
- Free-tier rate limits: the server caches aggressively, but hammering refresh
  can still hit a 429 — wait a minute and retry.
