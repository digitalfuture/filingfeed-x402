-- FilingFeed D1 Schema: Request Metrics

CREATE TABLE IF NOT EXISTS request_metrics (
  day TEXT NOT NULL,
  route TEXT NOT NULL,
  paid_calls INTEGER NOT NULL DEFAULT 0,
  free_calls INTEGER NOT NULL DEFAULT 0,
  challenges_402 INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  revenue_micro_usdc INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, route)
);
