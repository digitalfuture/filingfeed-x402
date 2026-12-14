import type { D1DatabaseLike } from "../types.js";

export interface MetricsStore {
  recordMetric(
    route: string,
    kind: "paid" | "free" | "challenge_402" | "error",
    revenueMicroUsdc?: number
  ): Promise<void>;
  getMetricsSummary(): Promise<Array<Record<string, unknown>>>;
}

export class MemoryMetricsStore implements MetricsStore {
  private metrics = new Map<
    string,
    { day: string; route: string; paid_calls: number; free_calls: number; challenges_402: number; errors: number; revenue_micro_usdc: number }
  >();

  async recordMetric(route: string, kind: "paid" | "free" | "challenge_402" | "error", revenueMicroUsdc = 0) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `${day}|${route}`;
    const m = this.metrics.get(key) ?? { day, route, paid_calls: 0, free_calls: 0, challenges_402: 0, errors: 0, revenue_micro_usdc: 0 };
    if (kind === "paid") m.paid_calls += 1;
    if (kind === "free") m.free_calls += 1;
    if (kind === "challenge_402") m.challenges_402 += 1;
    if (kind === "error") m.errors += 1;
    m.revenue_micro_usdc += revenueMicroUsdc;
    this.metrics.set(key, m);
  }

  async getMetricsSummary() {
    return Array.from(this.metrics.values());
  }
}

export class D1MetricsStore implements MetricsStore {
  constructor(private readonly db: D1DatabaseLike) {}

  async recordMetric(route: string, kind: "paid" | "free" | "challenge_402" | "error", revenueMicroUsdc = 0) {
    const day = new Date().toISOString().slice(0, 10);
    await this.db
      .prepare(
        `INSERT INTO request_metrics (day, route, paid_calls, free_calls, challenges_402, errors, revenue_micro_usdc)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(day, route) DO UPDATE SET
           paid_calls = request_metrics.paid_calls + excluded.paid_calls,
           free_calls = request_metrics.free_calls + excluded.free_calls,
           challenges_402 = request_metrics.challenges_402 + excluded.challenges_402,
           errors = request_metrics.errors + excluded.errors,
           revenue_micro_usdc = request_metrics.revenue_micro_usdc + excluded.revenue_micro_usdc`
      )
      .bind(day, route, kind === "paid" ? 1 : 0, kind === "free" ? 1 : 0, kind === "challenge_402" ? 1 : 0, kind === "error" ? 1 : 0, revenueMicroUsdc)
      .run();
  }

  async getMetricsSummary() {
    const res = await this.db
      .prepare("SELECT * FROM request_metrics ORDER BY day DESC, route ASC LIMIT 60")
      .all<Record<string, unknown>>();
    return res.results;
  }
}

const fallback = new MemoryMetricsStore();
export function getStore(db?: D1DatabaseLike): MetricsStore {
  return db ? new D1MetricsStore(db) : fallback;
}
