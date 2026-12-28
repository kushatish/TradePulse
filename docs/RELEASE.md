# Guest trading and operations

Use **Try demo** on the home page. A guest starts with ₹100,000 in virtual cash and five NOVA shares when the simulation is seeded. Guests have a 250-share limit per symbol, including open buys. Quote and candle data come from fictional trades. The five-tick backtest charges the selected fee on both legs. Paper wallet settlement itself is fee-free.

## Data flow

```mermaid
flowchart TD
  UI[React trade ticket] --> API[Order API]
  API --> PG[(PostgreSQL)]
  API --> Queue[BullMQ]
  Queue --> W[Matching worker]
  PG -->|Durable retry| W
  W -->|Atomic fills| PG
  W --> Redis[Quote pub/sub]
  Redis --> SSE[Shared SSE streams]
  SSE --> UI
```

```mermaid
erDiagram
  Users ||--|| DematAccounts : funds
  Users ||--o{ holdings : owns
  Users ||--o{ watchlist : follows
  Users ||--o{ Orders : submits
  Orders ||--o{ book_events : changes
  Orders ||--o{ Transactions : fills
  Users ||--o{ journal : posts
  Users ||--o{ valuations : samples
```

## Release 003

Run migrations before serving traffic. Migration 003 preserves the opening position rows in positions_cutover and backfills the normalized watchlist. Legacy holdings input is consumed on write. The worker maintains a price-level cache per symbol, replays deltas after snapshots and rebuilds on cancellation or external fills. Stop books take the conservative rebuild path. A per-symbol PostgreSQL lock serializes workers.

Set DEMO_MODE and SIMULATE to true on the worker only for a seeded fictional exchange. Two synthetic counterparties alternate roles and submit orders once per minute. Wallet, position and price protection rules still apply. Equity is sampled each minute for active sessions. Guest accounts expire after 24 hours. Closure anonymizes personal fields and preserves accounting records. Samples expire after 30 days. Existing permanent users can generate a single-use recovery code in their profile.

Refresh rotates the HTTP-only cookie. Sign-out revokes all sessions. Redis applies a shared quota to login, recovery and guest creation. Local limits remain during outages. Quote delivery uses one Redis subscriber per process with HTTP snapshot fallback.

## Verification

The browser suite runs the guest journey at 390 and 1,400 pixels. Run npm run test:ui and npm run test:e2e from stocks-frontend with DEMO_URL pointing at a disposable local exchange. Run node scripts/settlementBench.js against a seeded disposable _test database once. It runs ten batches of ten paired orders and checks independent cash and execution reconciliation.

A local PostgreSQL 18.4 run settled 100 trades in 5.03 s (19.9 fills/s). Placement latency was 161 ms median, 573 ms p95 and 688 ms p99. This includes database work and excludes HTTP and Redis. Results are specific to this shared host. A cold backup restored to a separate database directory retained all 100 benchmark executions and reconciled without errors. No hosted backup is implied.

The ops Dockerfile packages Grafana and a private Prometheus collector. Provide METRICS_TOKEN to both the API and collector and GF_SECURITY_ADMIN_PASSWORD only to monitoring. The scraper expects the Railway web service on port 8000. Samples are ephemeral with a six-hour limit. Monitor reconciliation_failed and maintenance_error in worker logs. Reconciliation runs every 15 worker ticks.
