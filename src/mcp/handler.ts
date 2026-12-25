import { fetchSecFilings, fetchSecFinancials, searchFederalRegister } from "../feeds/sec.js";
import type { MetricsStore } from "../storage/d1.js";
import type { Env } from "../types.js";
import {
  enforceX402Payment,
  sanitizeVerifyReason,
  type X402RouteSpec,
} from "../x402/middleware.js";
import { claimUsdcApiKey } from "../keys/usdc-keys.js";
import { POLAR_CHECKOUT_URL } from "../keys/polar-keys.js";

const PROTOCOL_VERSION = "2025-03-26";

export const MCP_TOOLS = [
  {
    name: "filingfeed_info",
    title: "FilingFeed Info & Pricing",
    description:
      "Free discovery tool returning FilingFeed endpoints, Base USDC x402 / prepaid API key pricing, and supported SEC EDGAR + US Federal Register feeds.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "FilingFeed Info & Pricing", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "claim_usdc_api_key",
    title: "Claim Prepaid Base USDC API Key",
    description:
      "Free tool to claim or top up a self-serve prepaid API key from a Base Mainnet USDC transfer (>= $0.10 USDC). Lets Claude/Cursor/Codex call paid SEC EDGAR & regulation tools without an x402 wallet.",
    inputSchema: {
      type: "object",
      required: ["txHash"],
      properties: {
        txHash: {
          type: "string",
          description: "Base Mainnet transaction hash (0x...) of your USDC transfer to FilingFeed PAY_TO_ADDRESS",
        },
        apiKey: {
          type: "string",
          description: "Optional existing ff_live_... API key to top up",
        },
      },
    },
    annotations: { title: "Claim Prepaid Base USDC API Key", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  {
    name: "sec_filings",
    title: "Fetch SEC EDGAR Filings",
    description:
      "Fetch structured SEC EDGAR filings (10-K, 10-Q, 8-K, Form 4, S-1, 13F) with direct document URLs for any US public company ticker or CIK. Costs $0.002 USDC via x402 or X-API-Key.",
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "US stock ticker, e.g. AAPL, NVDA, MSFT, COIN" },
        cik: { type: "string", description: "Optional 10-digit SEC CIK (alternative to ticker)" },
        forms: {
          type: "array",
          items: { type: "string" },
          description: "Optional form filter, e.g. ['10-K', '10-Q', '8-K']",
        },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "Max filings to return (default 15)" },
      },
    },
    annotations: { title: "Fetch SEC EDGAR Filings", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "sec_financials",
    title: "Extract US-GAAP XBRL Financials",
    description:
      "Extract normalized US-GAAP XBRL financial metrics (revenue, netIncome, operatingIncome, assets, cashAndEquivalents, epsDiluted) directly from SEC EDGAR. Costs $0.003 USDC via x402.",
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "US stock ticker, e.g. AAPL, NVDA" },
        cik: { type: "string", description: "Optional SEC CIK" },
        periods: { type: "integer", minimum: 1, maximum: 16, description: "Number of recent 10-K/10-Q periods (default 6)" },
      },
    },
    annotations: { title: "Extract US-GAAP XBRL Financials", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "us_regulations",
    title: "Search US Federal Register",
    description:
      "Search recent US Federal Register rules, proposed rules, notices, and executive orders (SEC, FTC, Treasury, CFTC, etc.). Costs $0.002 USDC via x402.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search term, e.g. 'artificial intelligence', 'stablecoin', 'cybersecurity'" },
        type: { type: "string", enum: ["RULE", "PRORULE", "NOTICE", "PRESDOCU"], description: "Optional document type filter" },
        limit: { type: "integer", minimum: 1, maximum: 25, description: "Max documents to return (default 10)" },
      },
      required: ["query"],
    },
    annotations: { title: "Search US Federal Register", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
];

function jsonRpcResult(id: unknown, result: unknown, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

function jsonRpcError(id: unknown, code: number, message: string, status = 200): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function handleMcpRequest(
  request: Request,
  env: Env,
  store: MetricsStore,
  specs: Record<string, X402RouteSpec>,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  let body: { jsonrpc?: string; id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON", 400);
  }

  const id = body.id ?? null;
  const method = body.method || "";

  if (method === "initialize") {
    await store.recordMetric("/mcp#initialize", "free");
    return jsonRpcResult(id, {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: false } },
      serverInfo: {
        name: env.APP_NAME || "FilingFeed",
        version: env.APP_VERSION || "0.1.0",
      },
    });
  }

  if (method === "notifications/initialized" || method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "tools/list") {
    await store.recordMetric("/mcp#tools/list", "free");
    return jsonRpcResult(id, { tools: MCP_TOOLS });
  }

  if (method === "tools/call") {
    const params = body.params || {};
    const toolName = String(params.name || "");
    const args = (params.arguments || {}) as Record<string, unknown>;

    if (toolName === "filingfeed_info") {
      await store.recordMetric("/mcp#filingfeed_info", "free");
      const info = {
        service: "FilingFeed",
        version: env.APP_VERSION || "0.2.0",
        description: "Structured SEC EDGAR filings, XBRL financials & US Federal Register feed for AI agents",
        payment: {
          protocol: "x402 v1/v2 or prepaid Base USDC API key",
          network: env.X402_NETWORK || "eip155:8453",
          asset: "USDC (Base Mainnet)",
          payTo: env.PAY_TO_ADDRESS || "",
          cardPaymentUrl: POLAR_CHECKOUT_URL,
                storefronts: {
                  "agensiSkill": {
                    "name": "SEC EDGAR and XBRL Financial Analyst",
                    "priceUsd": 7,
                    "url": "https://www.agensi.io/skills/sec-edgar-and-xbrl-financial-analyst"
                  },
                  "agensiBundle": {
                    "name": "Complete AI Agent Security & SEC Data Bundle",
                    "priceUsd": 15,
                    "savingsPct": 29,
                    "url": "https://www.agensi.io/bundles/complete-ai-agent-security-sec-data-bundle"
                  },
                  "apifyActor": {
                    "name": "FilingFeed SEC EDGAR & XBRL",
                    "pricePerEventUsd": 0.01,
                    "url": "https://apify.com/digitalfuture/filingfeed-sec-edgar"
                  },
                  "creatorStorefront": "https://www.agensi.io/creators/digitalfuture"
                },
                paymentMethods: [
                  "x402 v2 / v1 (Base USDC eip155:8453 & Solana USDC solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp) via PAYMENT-SIGNATURE / X-PAYMENT or MCP params._meta['x402/payment']",
                  "Prepaid Base USDC API Key (X-API-Key: ff_live_... via claim_usdc_api_key)",
                  `Card / Apple Pay Prepaid Key (X-API-Key: DF_LIVE_-... via ${POLAR_CHECKOUT_URL} — works across all 8 DigitalFuture services)`,
                ],
                prepaidApiKeys: {
            minDepositUsd: 0.1,
            claimTool: "claim_usdc_api_key",
            claimEndpoint: "POST /v1/keys/claim",
            header: "X-API-Key: ff_live_...",
          },
        },
        pricing: {
          sec_filings: "$0.002 USDC (POST /v1/sec/filings)",
          sec_financials: "$0.003 USDC (POST /v1/sec/financials)",
          us_regulations: "$0.002 USDC (POST /v1/gov/regulations)",
        },
      };
      return jsonRpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(info, null, 2) }],
      });
    }

    if (toolName === "claim_usdc_api_key") {
      const claim = await claimUsdcApiKey(
        {
          txHash: typeof args.txHash === "string" ? args.txHash : undefined,
          apiKey: typeof args.apiKey === "string" ? args.apiKey : undefined,
        },
        env,
        store,
        fetchFn
      );
      await store.recordMetric("/mcp#claim_usdc_api_key", claim.ok ? "free" : "error");
      return jsonRpcResult(id, {
        isError: !claim.ok,
        content: [{ type: "text", text: JSON.stringify(claim, null, 2) }],
      });
    }

    const specMap: Record<string, X402RouteSpec> = {
      sec_filings: specs["/v1/sec/filings"],
      sec_financials: specs["/v1/sec/financials"],
      us_regulations: specs["/v1/gov/regulations"],
    };
    const spec = specMap[toolName];
    if (!spec) {
      return jsonRpcError(id, -32601, `Unknown tool: ${toolName}`);
    }

    const rpcMeta =
      params._meta && typeof params._meta === "object"
        ? (params._meta as Record<string, unknown>)
        : undefined;
    const pay = await enforceX402Payment(request, spec, env, fetchFn, { store, rpcMeta });
    if (!pay.allowed && pay.response402) {
      if (pay.verifyRejected) {
        const reason = sanitizeVerifyReason(pay.verifyReason);
        await store.recordMetric(`/mcp#${toolName}:verify_rejected:${reason}`, "error");
      } else {
        await store.recordMetric(`/mcp#${toolName}`, "challenge_402");
      }
      return pay.response402;
    }

    try {
      const ua = env.SEC_USER_AGENT || undefined;
      let data: unknown;
      if (toolName === "sec_filings") {
        data = await fetchSecFilings(
          {
            ticker: typeof args.ticker === "string" ? args.ticker : undefined,
            cik: typeof args.cik === "string" ? args.cik : undefined,
            forms: Array.isArray(args.forms) ? args.forms.map(String) : undefined,
            limit: typeof args.limit === "number" ? args.limit : undefined,
          },
          ua,
          fetchFn
        );
      } else if (toolName === "sec_financials") {
        data = await fetchSecFinancials(
          {
            ticker: typeof args.ticker === "string" ? args.ticker : undefined,
            cik: typeof args.cik === "string" ? args.cik : undefined,
            periods: typeof args.periods === "number" ? args.periods : undefined,
          },
          ua,
          fetchFn
        );
      } else {
        data = await searchFederalRegister(
          {
            query: String(args.query || ""),
            type: typeof args.type === "string" ? args.type : undefined,
            limit: typeof args.limit === "number" ? args.limit : undefined,
          },
          fetchFn
        );
      }

      const extraHeaders: Record<string, string> = {};
      if (pay.paid && pay.settle) {
        const settled = await pay.settle();
        if (settled.paymentResponseHeader) {
          extraHeaders["PAYMENT-RESPONSE"] = settled.paymentResponseHeader;
        }
        if (settled.remainingBalanceMicroUsdc !== undefined) {
          extraHeaders["X-FilingFeed-Balance-MicroUsdc"] = String(settled.remainingBalanceMicroUsdc);
        }
        const metricRoute = pay.paymentMethod === "api_key" ? `/mcp#${toolName}:key` : `/mcp#${toolName}`;
        await store.recordMetric(metricRoute, "paid", settled.ok ? spec.priceMicroUsdc : 0);
      } else {
        await store.recordMetric(`/mcp#${toolName}`, "free");
      }

      return jsonRpcResult(
        id,
        { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] },
        extraHeaders
      );
    } catch (err) {
      await store.recordMetric(`/mcp#${toolName}`, "error");
      const msg = err instanceof Error ? err.message : "Tool execution failed";
      return jsonRpcResult(id, {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({ error: msg }) }],
      });
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}
