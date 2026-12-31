# FilingFeed — SEC EDGAR, XBRL Financials & US Federal Register x402 API + Remote MCP

[![FilingFeed — Serverdex Report Card](https://serverdex.io/server/io-github-digitalfuture-filingfeed-x402/report-badge.svg)](https://serverdex.io/server/io-github-digitalfuture-filingfeed-x402?utm_source=report-badge)

<!-- QUICK_PAY_START -->
## Quick Payment Options (Card or Crypto)

- **💳 Card / Apple Pay (No crypto wallet required):** Buy a prepaid credit pack (**$5 / $10 / $20**, never expires) via [**Polar.sh Checkout**](https://buy.polar.sh/polar_cl_FJa66QZyMpP1QpVxGxYcrYiz4Qd4GBmGywNSV1uySi6) and pass `X-API-Key: DF_LIVE_-...` across **all 9 DigitalFuture REST API & Remote MCP services**.
- **⚡ Dual-Rail `x402` USDC (Pay-Per-Call, Zero API Key):**
  - **Base Mainnet (`eip155:8453`):** `0x09E9519dC2b8492E5A272945e15d70199B8aF6B4`
  - **Solana Mainnet (`solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`):** `5Krb4iAfhSUapx3Bq6P21WDRLGgCkpGPfHMexaM1kqKy`
- **Apify Store (`$0.01`/query):** https://apify.com/digitalfuture/filingfeed-sec-edgar
- **Agensi Skill (`$7` / Bundle `$15`):** https://www.agensi.io/skills/sec-edgar-and-xbrl-financial-analyst
- **🚀 30-Second Quickstart (Claude Code, Cursor, LangGraph, OpenAI Agents):** https://github.com/digitalfuture/mcp-x402-quickstart
<!-- QUICK_PAY_END -->

[![digitalfuture/filingfeed-x402 MCP server](https://glama.ai/mcp/servers/digitalfuture/filingfeed-x402/badges/score.svg)](https://glama.ai/mcp/servers/digitalfuture/filingfeed-x402)
[![FilingFeed MCP on mcprush](https://mcprush.com/badge/filingfeed-sec-edgar-xbrl-us-regulations-api-mcp/score.svg)](https://mcprush.com/to/filingfeed-sec-edgar-xbrl-us-regulations-api-mcp?ref=badge)

Clean, token-efficient **SEC EDGAR** filings (`10-K`, `10-Q`, `8-K`, `Form 4`, `S-1`, `13F`), normalized **US-GAAP XBRL financials**, and **US Federal Register** regulatory search built for autonomous financial, trading, and compliance AI agents.

- **Live Endpoint:** https://filingfeed.pulauberapi.workers.dev
- **Remote MCP (Streamable HTTP):** `https://filingfeed.pulauberapi.workers.dev/mcp`
- **x402 v2 Discovery:** `https://filingfeed.pulauberapi.workers.dev/.well-known/x402.json`
- **A2A Agent Card:** `https://filingfeed.pulauberapi.workers.dev/.well-known/agent.json`
- **LLM Guide:** `https://filingfeed.pulauberapi.workers.dev/llms.txt`

## Why FilingFeed?

Raw SEC EDGAR HTML/XBRL payloads are huge (10–30 MB) and require custom `User-Agent` headers, CIK resolution, and messy GAAP tag normalization. FilingFeed sits on the edge and returns compact, ready-to-reason JSON with **zero API keys** — pay per call in **Base Mainnet USDC** via the open **x402 v2** protocol.

## Endpoints & Pricing (Base Mainnet USDC)

| Endpoint / MCP Tool | Price | Description |
| --- | --- | --- |
| `POST /demo/filings` | Free | Preview up to 3 latest SEC filings for any US ticker (`AAPL`, `NVDA`, `MSFT`, etc.) |
| `POST /v1/sec/filings` (`sec_filings`) | **$0.002** | Up to 50 structured SEC EDGAR filings with direct archive document URLs & form filters |
| `POST /v1/sec/financials` (`sec_financials`) | **$0.003** | Normalized US-GAAP XBRL time series: revenue, net income, operating income, assets, cash, diluted EPS |
| `POST /v1/gov/regulations` (`us_regulations`) | **$0.002** | Search US Federal Register rules, proposed rules, notices & executive orders |

## Quickstart (Remote MCP)

Add to any MCP client supporting Streamable HTTP:

```json
{
  "mcpServers": {
    "filingfeed": {
      "url": "https://filingfeed.pulauberapi.workers.dev/mcp"
    }
  }
}
```

## Quickstart (Free Demo via curl)

```bash
curl -s -X POST https://filingfeed.pulauberapi.workers.dev/demo/filings \
  -H "Content-Type: application/json" \
  -d '{"ticker":"NVDA","forms":["10-K","10-Q","8-K"]}'
```

## Part of the Autonomous Agent Economy Suite

- **AgentGuard + AgentPulse** — MCP Security, Prompt-Injection Sanitizer & x402 Ecosystem Radar: https://agentguard.pulauberapi.workers.dev
- **AgentProof** — Ed25519 Web Attestation, A2A JSON Notary & Signed URL Diff Oracle: https://agentproof.pulauberapi.workers.dev
- **ChainDecode** — EVM/Base Calldata, ABI & Pre-Flight Transaction Risk Auditor: https://chaindecode.pulauberapi.workers.dev
- **FilingFeed** — SEC EDGAR Filings, XBRL Financials & US Federal Register Feed: https://filingfeed.pulauberapi.workers.dev

## License

MIT
