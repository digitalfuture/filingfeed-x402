import type { Env } from "../types.js";
import type { X402RouteSpec } from "../x402/middleware.js";

export function buildAgentCard(baseUrl: string, env: Env) {
  return {
    name: "FilingFeed",
    description:
      "Structured SEC EDGAR filings (10-K, 10-Q, 8-K, Form 4), normalized US-GAAP XBRL financials, and US Federal Register regulatory updates for autonomous financial & legal AI agents. Pay-per-call via x402 Base USDC.",
    url: baseUrl,
    version: env.APP_VERSION || "0.2.0",
    capabilities: { streaming: false, pushNotifications: false },
    defaultInputModes: ["application/json"],
    defaultOutputModes: ["application/json"],
    endpoints: {
      mcp: `${baseUrl}/mcp`,
      x402: `${baseUrl}/.well-known/x402.json`,
      claimApiKey: `${baseUrl}/v1/keys/claim`,
      keyBalance: `${baseUrl}/v1/keys/balance`,
      health: `${baseUrl}/health`,
    },
    skills: [
      {
        id: "sec-filings",
        name: "SEC EDGAR Filings Feed",
        description: "Latest structured 10-K, 10-Q, 8-K, Form 4, S-1, 13F filings with direct document URLs ($0.002 USDC).",
        tags: ["sec", "edgar", "filings", "10-k", "8-k", "finance", "x402"],
      },
      {
        id: "sec-financials",
        name: "Normalized XBRL US-GAAP Financials",
        description: "Clean revenue, net income, operating income, assets, cash, and diluted EPS time series ($0.003 USDC).",
        tags: ["xbrl", "financials", "us-gaap", "earnings", "equity-research", "x402"],
      },
      {
        id: "us-regulations",
        name: "US Federal Register Regulations Search",
        description: "Real-time search over US federal rules, proposed rules, notices, and executive orders ($0.002 USDC).",
        tags: ["regulations", "federal-register", "compliance", "legal", "policy", "x402"],
      },
    ],
  };
}

export function buildX402DiscoveryJson(baseUrl: string, specs: X402RouteSpec[], env: Env) {
  const network = env.X402_NETWORK || "eip155:8453";
  const asset = env.X402_ASSET || "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
  const payTo = env.PAY_TO_ADDRESS || "";
  return {
    x402Version: 2,
    service: "FilingFeed",
    description: "Structured SEC EDGAR filings, XBRL financials & US Federal Register feed for AI agents",
    network,
    asset,
    payTo,
    facilitator: env.X402_FACILITATOR_URL || "https://facilitator.payai.network",
    mcpEndpoint: `${baseUrl}/mcp`,
    resources: specs.map((s) => ({
      url: `${baseUrl}${s.path}`,
      method: s.method,
      priceUsd: `$${(s.priceMicroUsdc / 1_000_000).toFixed(4)}`,
      priceMicroUsdc: String(s.priceMicroUsdc),
      description: s.description,
      inputSchema: s.inputSchema,
      outputExample: s.outputExample,
    })),
  };
}

export function buildLlmsTxt(baseUrl: string, env: Env = {}): string {
  return `# FilingFeed — SEC EDGAR & US Federal Register x402 API + Remote MCP

> Clean, token-efficient financial and regulatory JSON feeds for autonomous AI agents. Pay-per-call via x402 v1/v2 (Base Mainnet USDC) or self-serve prepaid Base USDC API keys.

## Discovery
- x402 Manifest: ${baseUrl}/.well-known/x402.json
- A2A Agent Card: ${baseUrl}/.well-known/agent.json
- Remote MCP (Streamable HTTP): ${baseUrl}/mcp
- Health & Metrics: ${baseUrl}/health

## Paid Endpoints (x402 v1/v2 or X-API-Key / Base USDC)
- POST ${baseUrl}/v1/sec/filings — $0.002 USDC — Recent 10-K, 10-Q, 8-K, Form 4, S-1, 13F filings for any US stock ticker or CIK.
- POST ${baseUrl}/v1/sec/financials — $0.003 USDC — Normalized XBRL US-GAAP metrics (revenue, netIncome, operatingIncome, assets, cashAndEquivalents, epsDiluted).
- POST ${baseUrl}/v1/gov/regulations — $0.002 USDC — Search US Federal Register rules, proposed rules, notices, and presidential documents.

## Self-Serve Base USDC Prepaid API Keys (No x402 Wallet Required)
- Send >= $0.10 USDC on Base Mainnet to ${env.PAY_TO_ADDRESS || "PAY_TO_ADDRESS"}
- POST ${baseUrl}/v1/keys/claim with {"txHash":"0x..."} (or MCP tool claim_usdc_api_key) to receive an instant ff_live_... key
- Pass X-API-Key: ff_live_... (or Authorization: Bearer ff_live_...) on any paid REST or MCP call
- GET ${baseUrl}/v1/keys/balance to check remaining micro-USDC balance

## Free Demo
- POST ${baseUrl}/demo/filings — Free preview returning up to 3 latest SEC filings for any ticker (e.g. {"ticker":"AAPL"}).
`;
}

export function renderLandingHtml(baseUrl: string, env: Env): string {
  const payTo = env.PAY_TO_ADDRESS || "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>FilingFeed — SEC EDGAR & US Federal Register API for AI Agents</title>
  <style>
    :root { --bg:#090d14; --card:#111827; --border:#1f2937; --text:#e5e7eb; --muted:#9ca3af; --accent:#38bdf8; --green:#34d399; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.55; }
    .wrap { max-width:940px; margin:0 auto; padding:42px 20px 64px; }
    h1 { font-size:2.1rem; margin:0 0 10px; letter-spacing:-0.02em; }
    .sub { color:var(--muted); max-width:720px; margin:0 0 26px; font-size:1.03rem; }
    .badges { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:28px; }
    .badge { font-size:12px; padding:4px 10px; border-radius:999px; background:#0f172a; border:1px solid var(--border); color:var(--accent); }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:14px; margin-bottom:28px; }
    .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:18px; }
    .card h3 { margin:0 0 6px; font-size:1rem; }
    .price { color:var(--green); font-weight:600; font-size:0.9rem; margin-bottom:8px; }
    .muted { color:var(--muted); font-size:0.9rem; }
    .demo { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:24px; }
    .row { display:flex; gap:10px; flex-wrap:wrap; margin-top:10px; }
    input { background:#0b1220; border:1px solid var(--border); color:var(--text); padding:10px 12px; border-radius:8px; font-size:0.95rem; width:180px; }
    button { background:var(--accent); color:#041018; border:0; padding:10px 16px; border-radius:8px; font-weight:600; cursor:pointer; }
    pre { background:#060a10; border:1px solid var(--border); border-radius:8px; padding:14px; overflow:auto; max-height:360px; font-size:12.5px; color:#cbd5e1; }
    a { color:var(--accent); text-decoration:none; }
    code { color:#93c5fd; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>FilingFeed</h1>
    <p class="sub">Token-efficient <strong>SEC EDGAR</strong> filings, normalized <strong>XBRL US-GAAP financials</strong>, and <strong>US Federal Register</strong> regulatory search for autonomous AI agents. Zero API keys — pay-per-call via <code>x402 v2</code> on Base Mainnet (USDC) or connect directly via Remote MCP.</p>

    <div style="margin: 20px 0; padding: 18px 20px; border: 1px solid #334155; border-radius: 12px; background: rgba(15, 23, 42, 0.85); color: #e2e8f0;">
      <div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:14px;">
        <div style="max-width:560px;">
          <div style="font-size:16px; font-weight:700; color:#f8fafc; margin-bottom:4px;">Buy Prepaid API Credits by Card ($5 / $10 / $20)</div>
          <div style="font-size:13px; color:#94a3b8; line-height:1.45;">No crypto wallet needed. Pay with Visa, Mastercard, or Apple Pay via Polar.sh and get an instant <code style="color:#7dd3fc;">X-API-Key: DF_LIVE_-...</code> key valid across all 8 DigitalFuture API &amp; Remote MCP services (1,000–20,000 calls, never expires).</div>
        </div>
        <a href="https://buy.polar.sh/polar_cl_FJa66QZyMpP1QpVxGxYcrYiz4Qd4GBmGywNSV1uySi6" target="_blank" rel="noopener" style="display:inline-block; padding:10px 18px; border-radius:8px; background:#38bdf8; color:#0f172a; font-weight:700; font-size:14px; text-decoration:none; white-space:nowrap;">Buy Credits by Card →</a>
      </div>
    </div>
    <div class="badges">
      <span class="badge">x402 v2 • Base USDC</span>
      <span class="badge">Remote MCP: /mcp</span>
      <span class="badge">Zero API Keys</span>
      <span class="badge">Official SEC EDGAR + Federal Register</span>
    </div>

    <div class="grid">
      <div class="card">
        <h3>POST /v1/sec/filings</h3>
        <div class="price">$0.002 USDC / call</div>
        <div class="muted">Structured 10-K, 10-Q, 8-K, Form 4, S-1 & 13F filings with direct archive URLs for any US ticker or CIK.</div>
      </div>
      <div class="card">
        <h3>POST /v1/sec/financials</h3>
        <div class="price">$0.003 USDC / call</div>
        <div class="muted">Normalized XBRL US-GAAP time series: revenue, net income, operating income, assets, cash & diluted EPS.</div>
      </div>
      <div class="card">
        <h3>POST /v1/gov/regulations</h3>
        <div class="price">$0.002 USDC / call</div>
        <div class="muted">Live search across US Federal Register rules, proposed rules, notices & executive orders.</div>
      </div>
    </div>

    <div class="demo">
      <h3 style="margin:0 0 6px;">Free Live Demo — Latest 3 SEC Filings</h3>
      <div class="muted">Try any US stock ticker (e.g. AAPL, NVDA, MSFT, TSLA, COIN). Calls <code>POST /demo/filings</code> live against SEC EDGAR.</div>
      <div class="row">
        <input id="ticker" value="AAPL" placeholder="Ticker (AAPL)" />
        <button id="btn">Fetch Filings</button>
      </div>
      <pre id="out">Click "Fetch Filings" to query live SEC EDGAR data...</pre>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <h3>No x402 Wallet? Self-Serve Base USDC API Keys (Claude / Cursor / REST)</h3>
      <pre># 1. Send &gt;= $0.10 USDC on Base Mainnet to: ${payTo}
# 2. Claim instant API key (on-chain verified in ~2s, zero KYC):
curl -X POST ${baseUrl}/v1/keys/claim -H "Content-Type: application/json" -d '{"txHash":"0xYOUR_BASE_TX_HASH"}'
# 3. Pass X-API-Key: ff_live_... on any /v1/* or /mcp call ($0.002-$0.003 deducted per call)</pre>
    </div>

    <div class="card">
      <h3>Machine Discovery & Links</h3>
      <p class="muted" style="margin:6px 0;">
        <a href="${baseUrl}/.well-known/x402.json">/.well-known/x402.json</a> •
        <a href="${baseUrl}/.well-known/agent.json">/.well-known/agent.json</a> •
        <a href="${baseUrl}/llms.txt">/llms.txt</a> •
        <a href="${baseUrl}/health">/health</a> •
        <a href="https://github.com/digitalfuture/filingfeed-x402">GitHub</a> •
        <a href="https://glama.ai/mcp/connectors/io.github.digitalfuture/filingfeed-x402">Glama MCP Connector</a> •
        <a href="https://serverdex.io/server/io-github-digitalfuture-filingfeed-x402?utm_source=badge">Serverdex</a>
      </p>
      <p style="margin:10px 0 0;"><a href="https://glama.ai/mcp/connectors/io.github.digitalfuture/filingfeed-x402"><img src="https://glama.ai/mcp/connectors/io.github.digitalfuture/filingfeed-x402/badges/score.svg" alt="FilingFeed MCP connector on Glama" loading="lazy" /></a></p>
      <p class="muted" style="margin:6px 0 0;">Settlement address (Base Mainnet USDC): <code>${payTo}</code></p>
    </div>
  </div>
  <script>
    const btn = document.getElementById('btn');
    const out = document.getElementById('out');
    const input = document.getElementById('ticker');
    async function run() {
      const ticker = (input.value || 'AAPL').trim().toUpperCase();
      out.textContent = 'Querying SEC EDGAR for ' + ticker + '...';
      try {
        const r = await fetch('/demo/filings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticker })
        });
        out.textContent = JSON.stringify(await r.json(), null, 2);
      } catch (e) {
        out.textContent = 'Error: ' + e.message;
      }
    }
    btn.addEventListener('click', run);
  </script>
</body>
</html>`;
}
