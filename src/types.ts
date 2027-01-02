export interface D1RunResultLike {
  success: boolean;
  meta?: { changes?: number };
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<{ results: T[] }>;
  run(): Promise<D1RunResultLike>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface Env {
  DB?: D1DatabaseLike;
  BILLING_DB?: D1DatabaseLike;
  APP_NAME?: string;
  APP_VERSION?: string;
  SEC_USER_AGENT?: string;
  X402_NETWORK?: string;
  X402_ASSET?: string;
  X402_FACILITATOR_URL?: string;
  X402_FACILITATOR_AUTH?: string;
  CDP_API_KEY_ID?: string;
  CDP_API_KEY_SECRET?: string;
  PAY_TO_ADDRESS?: string;
  SOLANA_PAY_TO_ADDRESS?: string;
  SOLANA_FEE_PAYER?: string;
  X402_ENABLED?: string;
  BASE_RPC_URL?: string;
}

export interface SecFilingItem {
  form: string;
  filingDate: string;
  reportDate: string | null;
  accessionNumber: string;
  primaryDocument: string;
  documentUrl: string;
  description: string;
}

export interface SecFilingsResult {
  ticker: string | null;
  cik: string;
  companyName: string;
  sicDescription: string | null;
  exchanges: string[];
  filings: SecFilingItem[];
  fetchedAt: string;
}

export interface FinancialMetricPoint {
  val: number;
  unit: string;
  form: string;
  fy: number | null;
  fp: string | null;
  end: string;
  filed: string;
}

export interface SecFinancialsResult {
  ticker: string | null;
  cik: string;
  companyName: string;
  metrics: Record<string, FinancialMetricPoint[]>;
  fetchedAt: string;
}

export interface RegulationDocItem {
  documentNumber: string;
  title: string;
  type: string;
  publicationDate: string;
  agencies: string[];
  abstract: string;
  htmlUrl: string;
  pdfUrl: string | null;
}

export interface FederalRegisterResult {
  query: string;
  totalCount: number;
  documents: RegulationDocItem[];
  fetchedAt: string;
}
