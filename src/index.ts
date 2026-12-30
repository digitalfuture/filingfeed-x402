import { fetchSecFilings, fetchSecFinancials, searchFederalRegister } from "./feeds/sec.js";
import { handleMcpRequest } from "./mcp/handler.js";
import { getStore } from "./storage/d1.js";
import type { Env } from "./types.js";
import {
  buildAgentCard,
  buildLlmsTxt,
  buildX402DiscoveryJson,
  renderLandingHtml,
} from "./web/landing.js";
import {
  enforceX402Payment,
  sanitizeVerifyReason,
  type X402RouteSpec,
} from "./x402/middleware.js";
import { claimUsdcApiKey, extractApiKey, lookupApiKeyBalance } from "./keys/usdc-keys.js";
import { D1PolarBillingStore, isPolarApiKey, resolvePolarApiKey } from "./keys/polar-keys.js";

export const PAID_ROUTES: Record<string, X402RouteSpec> = {
  "/v1/sec/filings": {
    path: "/v1/sec/filings",
    method: "POST",
    priceMicroUsdc: 2000,
    description: "Fetch structured SEC EDGAR filings (10-K, 10-Q, 8-K, Form 4, S-1, 13F) by ticker or CIK",
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", example: "NVDA" },
        cik: { type: "string", example: "0001045810" },
        forms: { type: "array", items: { type: "string" }, example: ["10-K", "10-Q", "8-K"] },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 15 },
      },
    },
    outputExample: {
      ticker: "NVDA",
      cik: "0001045810",
      companyName: "NVIDIA CORP",
      filings: [{ form: "10-Q", filingDate: "2026-11-20", documentUrl: "https://www.sec.gov/Archives/..." }],
    },
  },
  "/v1/sec/financials": {
    path: "/v1/sec/financials",
    method: "POST",
    priceMicroUsdc: 3000,
    description: "Extract normalized US-GAAP XBRL financials (revenue, net income, assets, cash, EPS) from SEC EDGAR",
    inputSchema: {
      type: "object",
      properties: {
        ticker: { type: "string", example: "AAPL" },
        cik: { type: "string", example: "0000320193" },
        periods: { type: "integer", minimum: 1, maximum: 16, default: 6 },
      },
    },
    outputExample: {
      ticker: "AAPL",
      cik: "0000320193",
      companyName: "Apple Inc.",
      metrics: { revenue: [{ val: 391035000000, unit: "USD", form: "10-K", fy: 2024, fp: "FY" }] },
    },
  },
  "/v1/gov/regulations": {
    path: "/v1/gov/regulations",
    method: "POST",
    priceMicroUsdc: 2000,
    description: "Search US Federal Register rules, proposed rules, notices, and presidential documents",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        query: { type: "string", example: "stablecoin" },
        type: { type: "string", enum: ["RULE", "PRORULE", "NOTICE", "PRESDOCU"] },
        limit: { type: "integer", minimum: 1, maximum: 25, default: 10 },
      },
    },
    outputExample: {
      query: "stablecoin",
      totalCount: 42,
      documents: [{ documentNumber: "2026-12345", title: "...", type: "Notice", agencies: ["Treasury"] }],
    },
  },
};

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, PAYMENT-SIGNATURE, X-PAYMENT, Authorization, X-API-Key",
    "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-FilingFeed-Balance-MicroUsdc",
  };
}

function jsonRes(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(), ...extra },
  });
}

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(corsHeaders())) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function handleRequest(
  request: Request,
  env: Env,
  fetchFn: typeof fetch = fetch
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  const url = new URL(request.url);
  const baseUrl = `${url.protocol}//${url.host}`;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const store = getStore(env.DB);

  if (request.method === "GET" && path === "/") {
    return new Response(renderLandingHtml(baseUrl, env), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", ...corsHeaders() },
    });
  }

  if (request.method === "GET" && path === "/.well-known/agent.json") {
    return jsonRes(buildAgentCard(baseUrl, env));
  }

  if (request.method === "GET" && path === "/favicon.ico") {
    const bytes = Uint8Array.from(atob("AAABAAEAEBAAAAEAIACKAAAAFgAAAIlQTkcNChoKAAAADUlIRFIAAAAQAAAAEAgGAAAAH/P/YQAAAFFJREFUeNpjUNZ1+k8JZgAR3PziZGHaG2Cx9wcYk2UATDM+Q3AagK4ZlyFYDcCmAZchGAagK3z04gMY4zKE+gZQ7AWqBCJVopEqCYm+eYESDAA40KQwEmzfKgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    return withCors(new Response(bytes, { status: 200, headers: { "Content-Type": "image/x-icon", "Cache-Control": "public, max-age=86400" } }));
  }

  if (request.method === "GET" && path === "/.well-known/x402.json") {
    return jsonRes(buildX402DiscoveryJson(baseUrl, Object.values(PAID_ROUTES), env));
  }

  if (request.method === "GET" && path === "/.well-known/paidbybots-claim.txt") {
    return withCors(
      new Response("paidbybots-claim: bcb95b1052bfd5722182f5ef7e7c0abd1ebfbfd164aaceeb3c86226c3b2e7232\n", {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    );
  }

  if (request.method === "GET" && path === "/.well-known/x402") {
    return jsonRes({
      version: 1,
      resources: Object.values(PAID_ROUTES).map((r) => `${baseUrl}${r.path}`),
    });
  }

  if (request.method === "GET" && path === "/openapi.json") {
    const paths: Record<string, Record<string, unknown>> = {};
    for (const r of Object.values(PAID_ROUTES)) {
      paths[r.path] = {
        [r.method.toLowerCase()]: {
          operationId: r.path.replace(/^\/+|\/+$/g, "").replace(/[^a-zA-Z0-9]+/g, "_"),
          summary: r.description.slice(0, 100),
          description: r.description,
          requestBody: {
            required: true,
            content: { "application/json": { schema: r.inputSchema } },
          },
          responses: {
            "200": {
              description: "Successful execution",
              content: { "application/json": { schema: { type: "object" }, example: r.outputExample } },
            },
            "402": { description: "Payment Required (x402 v2 Base Mainnet USDC)" },
          },
          "x-payment-info": {
            protocols: [{ x402: {} }],
            price: { mode: "fixed", currency: "USD", amount: (r.priceMicroUsdc / 1_000_000).toFixed(3) },
          },
        },
      };
    }
    return jsonRes({
      openapi: "3.1.0",
      info: {
        title: env.APP_NAME || "FilingFeed",
        version: env.APP_VERSION || "0.2.0",
        description: "Normalized SEC EDGAR filings, US-GAAP XBRL financials & US Federal Register search API.",
        contact: { name: "DigitalFuture", email: "contact@pulauberapi.workers.dev", url: "https://github.com/digitalfuture" },
      },
      servers: [{ url: baseUrl }],
      paths,
    });
  }

  if (request.method === "GET" && path === "/llms.txt") {
    return new Response(buildLlmsTxt(baseUrl, env), {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", ...corsHeaders() },
    });
  }

  if (request.method === "GET" && path === "/health") {
    const metrics = await store.getMetricsSummary();
    return jsonRes({
      ok: true,
      service: env.APP_NAME || "FilingFeed",
      version: env.APP_VERSION || "0.2.0",
      x402Enabled: env.X402_ENABLED !== "false",
      network: env.X402_NETWORK || "eip155:8453",
      metrics,
      timestamp: new Date().toISOString(),
    });
  }

  if (request.method === "POST" && path === "/v1/keys/claim") {
    let body: { txHash?: string; apiKey?: string };
    try {
      body = (await request.json()) as { txHash?: string; apiKey?: string };
    } catch {
      return jsonRes({ error: "Invalid JSON body" }, 400);
    }
    const claim = await claimUsdcApiKey(body, env, store, fetchFn);
    await store.recordMetric("/v1/keys/claim", claim.ok ? "free" : "error");
    return jsonRes(claim, claim.status);
  }

  if (request.method === "GET" && path === "/v1/keys/balance") {
    const apiKey = extractApiKey(request);
    if (!apiKey) {
      return jsonRes(
        { error: "Provide X-API-Key: ff_live_... or DF_LIVE_-... or Authorization: Bearer ff_live_..." },
        401
      );
    }
    let rec = null;
    if (isPolarApiKey(apiKey)) {
      const billingStore = env.BILLING_DB ? new D1PolarBillingStore(env.BILLING_DB) : store;
      const resolved = await resolvePolarApiKey(apiKey, billingStore, fetchFn);
      if (!resolved.ok || !resolved.record) {
        return jsonRes({ error: "API key not found or inactive.", reason: resolved.reason || "api_key_invalid" }, 404);
      }
      rec = resolved.record;
    } else {
      rec = await lookupApiKeyBalance(apiKey, store);
    }
    if (!rec) {
      return jsonRes({ error: "API key not found" }, 404);
    }
    await store.recordMetric("/v1/keys/balance", "free");
    return jsonRes({
      keyPrefix: rec.keyPrefix,
      balanceMicroUsdc: rec.balanceMicroUsdc,
      balanceUsd: Number((rec.balanceMicroUsdc / 1e6).toFixed(6)),
      totalDepositedMicroUsdc: rec.totalDepositedMicroUsdc,
      totalDepositedUsd: Number((rec.totalDepositedMicroUsdc / 1e6).toFixed(6)),
      totalSpentMicroUsdc: rec.totalSpentMicroUsdc,
      totalSpentUsd: Number((rec.totalSpentMicroUsdc / 1e6).toFixed(6)),
      callsCount: rec.callsCount,
      createdAt: rec.createdAt,
      lastUsedAt: rec.lastUsedAt,
    });
  }

  if (request.method === "POST" && path === "/mcp") {
    return withCors(await handleMcpRequest(request, env, store, PAID_ROUTES, fetchFn));
  }

  if (request.method === "POST" && path === "/demo/filings") {
    let body: { ticker?: string; cik?: string; forms?: string[] };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return jsonRes({ error: "Invalid JSON body" }, 400);
    }
    try {
      const result = await fetchSecFilings(
        { ticker: body.ticker || "AAPL", cik: body.cik, forms: body.forms, limit: 3 },
        env.SEC_USER_AGENT || undefined,
        fetchFn
      );
      await store.recordMetric("/demo/filings", "free");
      return jsonRes({
        demo: true,
        note: "Free preview limited to 3 filings. Use POST /v1/sec/filings ($0.002 USDC) for up to 50 filings or /v1/sec/financials for XBRL financials.",
        ...result,
      });
    } catch (err) {
      await store.recordMetric("/demo/filings", "error");
      return jsonRes({ error: err instanceof Error ? err.message : "Failed to fetch SEC filings" }, 400);
    }
  }

  const paidSpec = PAID_ROUTES[path];
  if (paidSpec && request.method === paidSpec.method) {
    const pay = await enforceX402Payment(request, paidSpec, env, fetchFn, { store });
    if (!pay.allowed && pay.response402) {
      if (pay.verifyRejected) {
        const reason = sanitizeVerifyReason(pay.verifyReason);
        await store.recordMetric(`${path}:verify_rejected:${reason}`, "error");
      } else {
        await store.recordMetric(path, "challenge_402");
      }
      return withCors(pay.response402);
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonRes({ error: "Invalid JSON body" }, 400);
    }

    try {
      const ua = env.SEC_USER_AGENT || undefined;
      let result: unknown;
      if (path === "/v1/sec/filings") {
        result = await fetchSecFilings(
          {
            ticker: typeof body.ticker === "string" ? body.ticker : undefined,
            cik: typeof body.cik === "string" ? body.cik : undefined,
            forms: Array.isArray(body.forms) ? body.forms.map(String) : undefined,
            limit: typeof body.limit === "number" ? body.limit : undefined,
          },
          ua,
          fetchFn
        );
      } else if (path === "/v1/sec/financials") {
        result = await fetchSecFinancials(
          {
            ticker: typeof body.ticker === "string" ? body.ticker : undefined,
            cik: typeof body.cik === "string" ? body.cik : undefined,
            periods: typeof body.periods === "number" ? body.periods : undefined,
          },
          ua,
          fetchFn
        );
      } else {
        result = await searchFederalRegister(
          {
            query: String(body.query || ""),
            type: typeof body.type === "string" ? body.type : undefined,
            limit: typeof body.limit === "number" ? body.limit : undefined,
          },
          fetchFn
        );
      }

      const extra: Record<string, string> = {};
      if (pay.paid && pay.settle) {
        const settled = await pay.settle();
        if (settled.paymentResponseHeader) {
          extra["PAYMENT-RESPONSE"] = settled.paymentResponseHeader;
        }
        if (settled.remainingBalanceMicroUsdc !== undefined) {
          extra["X-FilingFeed-Balance-MicroUsdc"] = String(settled.remainingBalanceMicroUsdc);
        }
        const metricRoute = pay.paymentMethod === "api_key" ? `${path}:key` : path;
        await store.recordMetric(metricRoute, "paid", settled.ok ? paidSpec.priceMicroUsdc : 0);
      } else {
        await store.recordMetric(path, "free");
      }

      return jsonRes(result, 200, extra);
    } catch (err) {
      await store.recordMetric(path, "error");
      return jsonRes({ error: err instanceof Error ? err.message : "Upstream feed error" }, 400);
    }
  }

  return jsonRes({ error: "Not found", discovery: `${baseUrl}/.well-known/x402.json` }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
