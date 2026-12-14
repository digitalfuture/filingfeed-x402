import assert from "node:assert/strict";
import test from "node:test";
import { handleRequest } from "../src/index.js";
import type { Env } from "../src/types.js";

const mockEnv: Env = {
  APP_NAME: "FilingFeed",
  APP_VERSION: "0.1.0",
  PAY_TO_ADDRESS: "0x09E9519dC2b8492E5A272945e15d70199B8aF6B4",
  X402_FACILITATOR_URL: "https://facilitator.mock",
  X402_ENABLED: "true",
};

function createMockFetch(): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("data.sec.gov/submissions/CIK0000320193.json")) {
      return new Response(
        JSON.stringify({
          name: "Apple Inc.",
          sicDescription: "ELECTRONIC COMPUTERS",
          tickers: ["AAPL"],
          exchanges: ["Nasdaq"],
          filings: {
            recent: {
              form: ["10-K", "8-K", "4"],
              filingDate: ["2026-11-01", "2026-10-20", "2026-10-15"],
              reportDate: ["2026-09-27", "2026-10-20", ""],
              accessionNumber: ["0000320193-26-000101", "0000320193-26-000099", "0000320193-26-000095"],
              primaryDocument: ["aapl-20260927.htm", "aapl-8k.htm", "form4.xml"],
              primaryDocDescription: ["10-K", "8-K", "FORM 4"],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json")) {
      return new Response(
        JSON.stringify({
          entityName: "Apple Inc.",
          facts: {
            "us-gaap": {
              RevenueFromContractWithCustomerExcludingAssessedTax: {
                units: {
                  USD: [
                    { val: 410000000000, form: "10-K", fy: 2026, fp: "FY", end: "2026-09-27", filed: "2026-11-01" },
                    { val: 391035000000, form: "10-K", fy: 2025, fp: "FY", end: "2025-09-27", filed: "2025-11-01" },
                  ],
                },
              },
              NetIncomeLoss: {
                units: {
                  USD: [{ val: 102000000000, form: "10-K", fy: 2026, fp: "FY", end: "2026-09-27", filed: "2026-11-01" }],
                },
              },
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.includes("federalregister.gov/api/v1/documents.json")) {
      return new Response(
        JSON.stringify({
          count: 1,
          results: [
            {
              document_number: "2026-22101",
              title: "Digital Asset Stablecoin Custody Guidance",
              type: "Notice",
              publication_date: "2026-12-10",
              agencies: [{ name: "Department of the Treasury" }],
              abstract: "Guidance on reserve custody for payment stablecoins.",
              html_url: "https://www.federalregister.gov/d/2026-22101",
              pdf_url: "https://www.federalregister.gov/d/2026-22101.pdf",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (url.endsWith("/verify")) {
      return new Response(JSON.stringify({ isValid: true }), { status: 200 });
    }
    if (url.endsWith("/settle")) {
      return new Response(JSON.stringify({ success: true, transaction: "0xabc123" }), { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  }) as typeof fetch;
}

test("Free demo /demo/filings returns structured SEC filings", async () => {
  const req = new Request("https://filingfeed.example/demo/filings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: "AAPL", forms: ["10-K", "8-K"] }),
  });
  const res = await handleRequest(req, mockEnv, createMockFetch());
  assert.equal(res.status, 200);
  const json = (await res.json()) as { demo: boolean; companyName: string; filings: Array<{ form: string }> };
  assert.equal(json.demo, true);
  assert.equal(json.companyName, "Apple Inc.");
  assert.equal(json.filings.length, 2);
  assert.equal(json.filings[0].form, "10-K");
});

test("Paid /v1/sec/financials enforces x402 402 challenge then succeeds when paid", async () => {
  const mockFetch = createMockFetch();
  const unpaidReq = new Request("https://filingfeed.example/v1/sec/financials", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticker: "AAPL" }),
  });
  const res402 = await handleRequest(unpaidReq, mockEnv, mockFetch);
  assert.equal(res402.status, 402);
  assert.ok(res402.headers.get("PAYMENT-REQUIRED"));

  const sig = btoa(JSON.stringify({ x402Version: 2, payload: { sig: "mock" } }));
  const paidReq = new Request("https://filingfeed.example/v1/sec/financials", {
    method: "POST",
    headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sig },
    body: JSON.stringify({ ticker: "AAPL" }),
  });
  const resPaid = await handleRequest(paidReq, mockEnv, mockFetch);
  assert.equal(resPaid.status, 200);
  assert.ok(resPaid.headers.get("PAYMENT-RESPONSE"));
  const body = (await resPaid.json()) as { metrics: { revenue: Array<{ val: number }> } };
  assert.equal(body.metrics.revenue[0].val, 410000000000);
});

test("Paid /v1/gov/regulations returns US Federal Register results when paid", async () => {
  const sig = btoa(JSON.stringify({ x402Version: 2, payload: { sig: "mock" } }));
  const req = new Request("https://filingfeed.example/v1/gov/regulations", {
    method: "POST",
    headers: { "Content-Type": "application/json", "PAYMENT-SIGNATURE": sig },
    body: JSON.stringify({ query: "stablecoin" }),
  });
  const res = await handleRequest(req, mockEnv, createMockFetch());
  assert.equal(res.status, 200);
  const body = (await res.json()) as { totalCount: number; documents: Array<{ documentNumber: string }> };
  assert.equal(body.totalCount, 1);
  assert.equal(body.documents[0].documentNumber, "2026-22101");
});

test("MCP tools/list exposes all 4 FilingFeed tools and discovery manifests work", async () => {
  const req = new Request("https://filingfeed.example/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  const res = await handleRequest(req, mockEnv, createMockFetch());
  assert.equal(res.status, 200);
  const json = (await res.json()) as { result: { tools: Array<{ name: string }> } };
  const names = json.result.tools.map((t) => t.name);
  assert.deepEqual(names, ["filingfeed_info", "sec_filings", "sec_financials", "us_regulations"]);

  const x402Res = await handleRequest(
    new Request("https://filingfeed.example/.well-known/x402.json"),
    mockEnv,
    createMockFetch()
  );
  assert.equal(x402Res.status, 200);
  const x402Json = (await x402Res.json()) as { resources: unknown[] };
  assert.equal(x402Json.resources.length, 3);
});
