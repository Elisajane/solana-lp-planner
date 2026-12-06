#!/usr/bin/env python3
"""
Solana LP Planner — backend for the Long Tail: CoinGecko API Hackathon on Solana.

What it does
------------
A tiny dependency-free (Python standard library only) server that:

1. Serves the single-page LP Planner frontend (static/).
2. Proxies CoinGecko onchain data for Solana pools:
   - If COINGECKO_API_KEY is set, it uses the official CoinGecko onchain
     endpoints (api.coingecko.com/api/v3/onchain/...) with the key.
   - Otherwise it uses CoinGecko's onchain data service, GeckoTerminal
     (api.geckoterminal.com/api/v2/...), which needs no key. Same data,
     same JSON:API shape — the app runs with zero setup.
3. Proxies read-only Solana JSON-RPC (getBalance, token accounts) so the
   wallet check works without any browser wallet or signing.

Run
---
    python3 server.py            # serves http://localhost:8000
    PORT=8080 python3 server.py  # custom port

Optional:
    COINGECKO_API_KEY=CG-... python3 server.py   # CoinGecko demo/pro key
    # (never commit a real key; see .env.example)

No keys are ever required to run the app.
"""

import json
import os
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse

PORT = int(os.environ.get("PORT", "8000"))
CG_KEY = os.environ.get("COINGECKO_API_KEY", "").strip()
CG_BASE = os.environ.get("COINGECKO_API_BASE", "https://api.coingecko.com/api/v3").rstrip("/")
GT_BASE = "https://api.geckoterminal.com/api/v2"
SOL_RPCS = [
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
]
TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"

# ---------------------------------------------------------------------------
# tiny cache (upstream APIs are rate limited: ~30 calls/min free tier)
# ---------------------------------------------------------------------------
_CACHE = {}


def cached(key, ttl_seconds, fn):
    now = time.time()
    hit = _CACHE.get(key)
    if hit and now - hit[0] < ttl_seconds:
        return hit[1]
    value = fn()
    _CACHE[key] = (now, value)
    return value


# ---------------------------------------------------------------------------
# upstream helpers
# ---------------------------------------------------------------------------
def http_get_json(url, headers=None, timeout=25):
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "Solana-LP-Planner/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def http_post_json(url, payload, timeout=25):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={"Content-Type": "application/json", "User-Agent": "Solana-LP-Planner/1.0"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_onchain(path):
    """Fetch a CoinGecko onchain resource.

    path looks like "/networks/solana/pools/<address>" (no leading /onchain).
    With a key we use api.coingecko.com/api/v3/onchain/...; without one we
    use api.geckoterminal.com/api/v2/... (CoinGecko's onchain data service,
    same data, no key needed).
    """
    if CG_KEY:
        try:
            return http_get_json(
                CG_BASE + "/onchain" + path, headers={"x-cg-demo-api-key": CG_KEY}
            )
        except Exception:
            pass  # fall through to the keyless source
    return http_get_json(GT_BASE + path)


def fetch_coingecko(path):
    """Fetch a public (non-onchain) CoinGecko endpoint, key optional."""
    headers = {}
    if CG_KEY:
        headers["x-cg-demo-api-key"] = CG_KEY
    return http_get_json(CG_BASE + path, headers=headers)


def solana_rpc(method, params):
    """Read-only Solana RPC with a public fallback endpoint."""
    payload = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params}
    last_error = None
    for rpc in SOL_RPCS:
        try:
            out = http_post_json(rpc, payload, timeout=20)
            if "result" in out:
                return out["result"]
            last_error = out.get("error", out)
        except Exception as exc:  # noqa: BLE001 - try the next RPC
            last_error = str(exc)
    raise RuntimeError(f"Solana RPC failed: {last_error}")


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------
STATIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
MIME = {".html": "text/html", ".js": "text/javascript", ".css": "text/css",
        ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # keep the console quiet
        pass

    # -- helpers ------------------------------------------------------------
    def _send_json(self, obj, status=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_error(self, status, message):
        self._send_json({"error": message}, status=status)

    def _send_file(self, path):
        ext = os.path.splitext(path)[1].lower()
        try:
            with open(path, "rb") as fh:
                body = fh.read()
        except FileNotFoundError:
            return self._send_error(404, "not found")
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # -- routes -------------------------------------------------------------
    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        try:
            if path == "/":
                return self._send_file(os.path.join(STATIC_DIR, "index.html"))
            if path.startswith("/static/"):
                name = path[len("/static/"):]
                if ".." in name or "/" in name:
                    return self._send_error(400, "bad file name")
                return self._send_file(os.path.join(STATIC_DIR, name))

            if path == "/api/health":
                return self._send_json({
                    "ok": True,
                    "coingecko_key_configured": bool(CG_KEY),
                    "onchain_source": "coingecko-api" if CG_KEY else "geckoterminal (CoinGecko onchain data, no key)",
                })

            if path == "/api/trending":
                data = cached("trending", 60, lambda: fetch_onchain(
                    "/networks/solana/pools?page=1&include=base_token,quote_token,dex"))
                return self._send_json(data)

            if path.startswith("/api/token/") and path.endswith("/pools"):
                mint = path[len("/api/token/"):-len("/pools")].strip("/")
                data = cached(f"token-pools:{mint}", 60, lambda: fetch_onchain(
                    f"/networks/solana/tokens/{quote(mint)}/pools?page=1&include=base_token,quote_token,dex"))
                return self._send_json(data)

            if path.startswith("/api/token/"):
                mint = path[len("/api/token/"):].strip("/")
                data = cached(f"token:{mint}", 300, lambda: fetch_onchain(
                    f"/networks/solana/tokens/{quote(mint)}"))
                return self._send_json(data)

            if path.startswith("/api/pool/") and path.endswith("/ohlcv"):
                addr = path[len("/api/pool/"):-len("/ohlcv")].strip("/")
                timeframe = query.get("timeframe", ["day"])[0]
                limit = query.get("limit", ["30"])[0]
                data = cached(f"ohlcv:{addr}:{timeframe}:{limit}", 120, lambda: fetch_onchain(
                    f"/networks/solana/pools/{quote(addr)}/ohlcv/{timeframe}"
                    f"?aggregate=1&limit={limit}&currency=usd"))
                return self._send_json(data)

            if path.startswith("/api/pool/"):
                addr = path[len("/api/pool/"):].strip("/")
                data = cached(f"pool:{addr}", 45, lambda: fetch_onchain(
                    f"/networks/solana/pools/{quote(addr)}?include=base_token,quote_token,dex"))
                return self._send_json(data)

            if path == "/api/search":
                q = query.get("q", [""])[0].strip()
                if not q:
                    return self._send_error(400, "missing q")
                data = cached(f"search:{q.lower()}", 300,
                             lambda: fetch_coingecko(f"/search?query={quote(q)}"))
                return self._send_json(data)

            if path.startswith("/api/coin/"):
                coin_id = path[len("/api/coin/"):].strip("/")
                data = cached(f"coin:{coin_id}", 300, lambda: fetch_coingecko(
                    f"/coins/{quote(coin_id)}?localization=false&tickers=false"
                    "&community_data=false&developer_data=false"))
                return self._send_json(data)

            if path == "/api/sol-price":
                data = cached("sol-price", 60, lambda: fetch_coingecko(
                    "/simple/price?ids=solana&vs_currencies=usd"))
                return self._send_json(data)

            if path.startswith("/api/wallet/"):
                addr = path[len("/api/wallet/"):].strip("/")
                if len(addr) < 32 or len(addr) > 44:
                    return self._send_error(400, "not a Solana address")
                balance_lamports = solana_rpc("getBalance", [addr])["value"]
                accounts = solana_rpc("getTokenAccountsByOwner", [
                    addr,
                    {"programId": TOKEN_PROGRAM},
                    {"encoding": "jsonParsed"},
                ])["value"]
                tokens = []
                for acc in accounts:
                    info = acc["account"]["data"]["parsed"]["info"]
                    amt = info["tokenAmount"]
                    if float(amt["uiAmount"] or 0) > 0:
                        tokens.append({
                            "mint": info["mint"],
                            "amount": float(amt["uiAmount"]),
                            "decimals": amt["decimals"],
                        })
                sol_price = cached("sol-price", 60, lambda: fetch_coingecko(
                    "/simple/price?ids=solana&vs_currencies=usd"))
                sol_usd = sol_price.get("solana", {}).get("usd")
                return self._send_json({
                    "address": addr,
                    "sol": balance_lamports / 1_000_000_000,
                    "sol_usd_price": sol_usd,
                    "tokens": tokens,
                })

            return self._send_error(404, "unknown route")
        except urllib.error.HTTPError as exc:
            try:
                detail = exc.read().decode("utf-8")[:300]
            except Exception:
                detail = ""
            return self._send_error(exc.code, f"upstream error {exc.code}: {detail}")
        except Exception as exc:  # noqa: BLE001 - report as JSON, keep server up
            return self._send_error(500, str(exc)[:300])


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"Solana LP Planner running at http://localhost:{PORT}")
    print(f"Onchain source: {'CoinGecko API (key set)' if CG_KEY else 'GeckoTerminal — CoinGecko onchain data, no key'}")
    print("Press Ctrl+C to stop.")
    server.serve_forever()
