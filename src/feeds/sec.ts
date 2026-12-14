import type {
  FederalRegisterResult,
  FinancialMetricPoint,
  SecFilingItem,
  SecFilingsResult,
  SecFinancialsResult,
} from "../types.js";

const DEFAULT_SEC_UA = "FilingFeed/0.1 (digitalfuture-agent-api; support@kontraktor.app)";

// Instant zero-latency lookup for top US equities before falling back to SEC full index
const FAST_TICKER_CIK: Record<string, string> = {
  AAPL: "0000320193",
  MSFT: "0000789019",
  NVDA: "0001045810",
  AMZN: "0001018724",
  GOOGL: "0001652044",
  GOOG: "0001652044",
  META: "0001326801",
  TSLA: "0001318605",
  COIN: "0001679788",
  AMD: "0000002488",
  NFLX: "0001065280",
  ORCL: "0001341439",
  PLTR: "0001321655",
  CRM: "0001108524",
  MSTR: "0001050446",
  JPM: "0000019617",
  V: "0001403161",
  MA: "0001141391",
  INTC: "0000050863",
  UBER: "0001543151",
  SNOW: "0001640147",
  NET: "0001477333",
};

let cachedTickerMap: Map<string, string> | null = null;

function padCik(raw: string | number): string {
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) throw new Error("Invalid CIK");
  return digits.padStart(10, "0");
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
  timeoutMs = 7000
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { headers, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveCik(
  input: { ticker?: string; cik?: string },
  userAgent: string,
  fetchFn: typeof fetch = fetch
): Promise<{ cik: string; ticker: string | null }> {
  if (input.cik && String(input.cik).trim()) {
    return { cik: padCik(input.cik), ticker: input.ticker ? input.ticker.toUpperCase().trim() : null };
  }
  const ticker = (input.ticker || "").toUpperCase().trim();
  if (!/^[A-Z0-9.-]{1,10}$/.test(ticker)) {
    throw new Error("Provide a valid US stock 'ticker' (e.g. AAPL, NVDA) or 'cik'");
  }
  if (FAST_TICKER_CIK[ticker]) {
    return { cik: FAST_TICKER_CIK[ticker], ticker };
  }

  if (!cachedTickerMap) {
    const raw = (await fetchJsonWithTimeout(
      "https://www.sec.gov/files/company_tickers.json",
      { "User-Agent": userAgent, Accept: "application/json" },
      fetchFn,
      8000
    )) as Record<string, { ticker?: string; cik_str?: number | string }>;
    const map = new Map<string, string>();
    for (const entry of Object.values(raw)) {
      if (entry.ticker && entry.cik_str !== undefined) {
        map.set(entry.ticker.toUpperCase(), padCik(entry.cik_str));
      }
    }
    cachedTickerMap = map;
  }

  const found = cachedTickerMap.get(ticker);
  if (!found) {
    throw new Error(`Ticker '${ticker}' not found in SEC EDGAR registry`);
  }
  return { cik: found, ticker };
}

export async function fetchSecFilings(
  input: { ticker?: string; cik?: string; forms?: string[]; limit?: number },
  userAgent = DEFAULT_SEC_UA,
  fetchFn: typeof fetch = fetch
): Promise<SecFilingsResult> {
  const { cik, ticker } = await resolveCik(input, userAgent, fetchFn);
  const limit = Math.min(Math.max(input.limit ?? 15, 1), 50);
  const allowedForms =
    Array.isArray(input.forms) && input.forms.length > 0
      ? new Set(input.forms.map((f) => f.toUpperCase().trim()))
      : null;

  const data = (await fetchJsonWithTimeout(
    `https://data.sec.gov/submissions/CIK${cik}.json`,
    { "User-Agent": userAgent, Accept: "application/json" },
    fetchFn
  )) as Record<string, unknown>;

  const recent = ((data.filings as Record<string, unknown> | undefined)?.recent ?? {}) as Record<
    string,
    string[]
  >;
  const forms = recent.form || [];
  const filingDates = recent.filingDate || [];
  const reportDates = recent.reportDate || [];
  const accessions = recent.accessionNumber || [];
  const primaryDocs = recent.primaryDocument || [];
  const primaryDescs = recent.primaryDocDescription || [];

  const cikNoZeros = String(Number(cik));
  const filings: SecFilingItem[] = [];

  for (let i = 0; i < forms.length && filings.length < limit; i += 1) {
    const form = String(forms[i] || "");
    if (allowedForms && !allowedForms.has(form.toUpperCase())) continue;
    const acc = String(accessions[i] || "");
    const accCompact = acc.replace(/-/g, "");
    const primaryDoc = String(primaryDocs[i] || "");
    filings.push({
      form,
      filingDate: String(filingDates[i] || ""),
      reportDate: reportDates[i] ? String(reportDates[i]) : null,
      accessionNumber: acc,
      primaryDocument: primaryDoc,
      documentUrl:
        accCompact && primaryDoc
          ? `https://www.sec.gov/Archives/edgar/data/${cikNoZeros}/${accCompact}/${primaryDoc}`
          : `https://www.sec.gov/edgar/browse/?CIK=${cik}`,
      description: String(primaryDescs[i] || form),
    });
  }

  return {
    ticker: ticker || (Array.isArray(data.tickers) ? String(data.tickers[0] || "") : null),
    cik,
    companyName: String(data.name || ""),
    sicDescription: data.sicDescription ? String(data.sicDescription) : null,
    exchanges: Array.isArray(data.exchanges) ? data.exchanges.map(String) : [],
    filings,
    fetchedAt: new Date().toISOString(),
  };
}

const METRIC_TAG_CANDIDATES: Record<string, { tags: string[]; unit: string }> = {
  revenue: {
    tags: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
    ],
    unit: "USD",
  },
  netIncome: { tags: ["NetIncomeLoss"], unit: "USD" },
  operatingIncome: { tags: ["OperatingIncomeLoss"], unit: "USD" },
  assets: { tags: ["Assets"], unit: "USD" },
  cashAndEquivalents: {
    tags: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
    unit: "USD",
  },
  epsDiluted: { tags: ["EarningsPerShareDiluted"], unit: "USD/shares" },
};

export async function fetchSecFinancials(
  input: { ticker?: string; cik?: string; periods?: number },
  userAgent = DEFAULT_SEC_UA,
  fetchFn: typeof fetch = fetch
): Promise<SecFinancialsResult> {
  const { cik, ticker } = await resolveCik(input, userAgent, fetchFn);
  const periods = Math.min(Math.max(input.periods ?? 6, 1), 16);

  const data = (await fetchJsonWithTimeout(
    `https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`,
    { "User-Agent": userAgent, Accept: "application/json" },
    fetchFn,
    9000
  )) as {
    entityName?: string;
    facts?: { "us-gaap"?: Record<string, { units?: Record<string, Array<Record<string, unknown>>> }> };
  };

  const gaap = data.facts?.["us-gaap"] || {};
  const metrics: Record<string, FinancialMetricPoint[]> = {};

  for (const [metricName, cfg] of Object.entries(METRIC_TAG_CANDIDATES)) {
    let points: FinancialMetricPoint[] = [];
    for (const tag of cfg.tags) {
      const tagObj = gaap[tag];
      const rawArr = tagObj?.units?.[cfg.unit];
      if (!Array.isArray(rawArr) || rawArr.length === 0) continue;

      const filtered = rawArr
        .filter((r) => r.form === "10-K" || r.form === "10-Q")
        .filter((r) => typeof r.val === "number" && typeof r.end === "string")
        .sort((a, b) => String(b.end).localeCompare(String(a.end)) || String(b.filed).localeCompare(String(a.filed)));

      const deduped: FinancialMetricPoint[] = [];
      const seenKeys = new Set<string>();
      for (const r of filtered) {
        const key = `${r.form}|${r.end}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        deduped.push({
          val: Number(r.val),
          unit: cfg.unit,
          form: String(r.form),
          fy: typeof r.fy === "number" ? r.fy : null,
          fp: typeof r.fp === "string" ? r.fp : null,
          end: String(r.end),
          filed: String(r.filed || ""),
        });
        if (deduped.length >= periods) break;
      }

      if (deduped.length > 0) {
        points = deduped;
        break;
      }
    }
    metrics[metricName] = points;
  }

  return {
    ticker,
    cik,
    companyName: String(data.entityName || ""),
    metrics,
    fetchedAt: new Date().toISOString(),
  };
}

export async function searchFederalRegister(
  input: { query: string; limit?: number; type?: string },
  fetchFn: typeof fetch = fetch
): Promise<FederalRegisterResult> {
  const query = (input.query || "").trim();
  if (query.length < 2) {
    throw new Error("Provide a search 'query' of at least 2 characters (e.g. 'artificial intelligence', 'stablecoin')");
  }
  const limit = Math.min(Math.max(input.limit ?? 10, 1), 25);
  const params = new URLSearchParams({
    "conditions[term]": query,
    per_page: String(limit),
    order: "newest",
  });
  if (input.type && ["RULE", "PRORULE", "NOTICE", "PRESDOCU"].includes(input.type.toUpperCase())) {
    params.set("conditions[type][]", input.type.toUpperCase());
  }

  const json = (await fetchJsonWithTimeout(
    `https://www.federalregister.gov/api/v1/documents.json?${params.toString()}`,
    { Accept: "application/json", "User-Agent": DEFAULT_SEC_UA },
    fetchFn
  )) as { count?: number; results?: Array<Record<string, unknown>> };

  const documents = (json.results || []).map((doc) => ({
    documentNumber: String(doc.document_number || ""),
    title: String(doc.title || ""),
    type: String(doc.type || ""),
    publicationDate: String(doc.publication_date || ""),
    agencies: Array.isArray(doc.agencies)
      ? (doc.agencies as Array<{ name?: string }>).map((a) => String(a.name || "")).filter(Boolean)
      : [],
    abstract: String(doc.abstract || "").slice(0, 420),
    htmlUrl: String(doc.html_url || ""),
    pdfUrl: doc.pdf_url ? String(doc.pdf_url) : null,
  }));

  return {
    query,
    totalCount: Number(json.count ?? documents.length),
    documents,
    fetchedAt: new Date().toISOString(),
  };
}
