# Architecture and correctness

## Request-to-execution flow

```mermaid
flowchart LR
  UI[React workspace] -->|JWT + idempotency key| API[Express API]
  API -->|transaction: reserve + create order| DB[(PostgreSQL)]
  API -->|best-effort wakeup| Q[Redis / BullMQ]
  Q --> W[Matching worker]
  W -->|3-second recovery sweep| DB
  W -->|symbol lock + atomic settlement| DB
  W -->|after commit| R[Redis quote channel]
  R --> SSE[SSE endpoint]
  SSE --> UI
  UI -->|10-second authoritative refresh| API
```

## Source of truth and recovery

Orders live in PostgreSQL. Redis carries wakeups and quotes; neither a Redis list nor a queue job determines the financial record. If enqueue fails after order acceptance, the worker queries all active symbols every three seconds and resumes their books. Worker batches execute at most 100 fills per symbol transaction. Failures roll back the batch and BullMQ retries with exponential backoff; the sweep also retries active books.

Quote fan-out happens after commit. Quotes can be missed during a Redis outage or reconnect. Clients periodically reread prices and executions from PostgreSQL; quote delivery is not exactly once. At scale, an outbox and shared subscriptions would improve event durability/fan-out efficiency.

## Reservations and settlement invariants

`balance` is available cash. `reserved_balance` is cash backing unfilled buys. A limit buy reserves `limit × quantity`; a market buy reserves current price plus a 15% buffer. The reservation price is a protection cap. Orders outside that cap remain pending until the price is eligible or the user cancels.

Sell placement checks owned shares minus unfilled active sell quantities. It leaves ownership unchanged. Cancellation releases the remaining reservation. Ownership only changes on executed fills.

Every fill runs inside one PostgreSQL transaction:

1. Acquire a transaction-scoped advisory lock for the symbol.
2. Read/lock active orders and stock data.
3. Select the best compatible buy/sell pair, skipping the same user's orders.
4. Lock all users in the batch in sorted UUID order, then their wallets in that same order; reuse those locks for every fill. Funding also locks user before wallet.
5. Release the buyer's reservation for the executed quantity, refund any price improvement, and credit the seller.
6. Update holdings, weighted cost basis, filled quantities, accumulated execution values, status, and matched order IDs.
7. Insert a transaction with a unique execution identity and update the stock quote/stats.
8. Commit everything together, then publish the quote.

All monetary domain operations use integer paise. PostgreSQL stores currency as DECIMAL. Weighted average costs are rounded to paise; realized P&L follows that rounded cost basis. This is average-cost accounting, not a tax-lot accounting system.

Database checks enforce nonnegative wallets/reservations, bounded filled quantities, and positive executions/payments. A user's row lock serializes reservations across symbols. Per-symbol locks serialize placement, cancellation and matching. Duplicate queue delivery sees already-updated orders, so it cannot repeat the same fill. The unique execution key is additional defense.

## Matching policy

Market orders receive priority over limit orders; compatible limit orders sort by best price, then creation time, then UUID as a deterministic tie-break. Self trades are skipped. Two crossing limits execute at the earlier order's price. A market/limit pair uses the current simulated market price only if it meets the limit and the buyer's reservation cap. Two market orders use that price. Market orders are persistent protected orders, not exchange-style immediate-or-cancel orders.

The book is intentionally simple and in-memory per matching batch. Reading all active orders and scanning candidate pairs is suitable for the demo, but not a high-frequency exchange. PostgreSQL lock contention and book size are the main scaling limits. A future design would partition matching by symbol and maintain dedicated book structures while preserving durable settlement.

## Payment idempotency

Stripe requests use a per-user idempotency key. The checkout record is saved before the browser is redirected. Webhooks verify the Stripe signature and require `payment_status=paid`, INR currency, the exact expected amount, and matching user metadata. A locked payment row gates the wallet credit. Status update and credit share one transaction; repeated delivery returns without another credit. An event arriving before the checkout record exists returns a retryable non-success response.

The checkout return page does not claim payment succeeded. Demo funding is a separate endpoint, explicitly gated by `DEMO_MODE`, with per-request deduplication and a wallet cap.

## Identity and security boundaries

Registration always creates `role=user`; client role fields are discarded. Stock listing requires an authenticated admin. JWTs use an explicit HS256 allowlist, expiry, and active-account checks. The API has input limits, rate limiting, restrictive CORS, Helmet headers, structured errors, and request IDs. Passwords use bcrypt. No tokens, passwords or PANs appear in request logs.

The browser stores sessions in sessionStorage so they expire with the tab. This is a demo tradeoff: a production system should use secure HttpOnly cookies and CSRF protection, plus stronger identity recovery and account lifecycle controls. PAN lookup does not confer a verified account flag; provider-backed registration evidence binding is a future integration.

## Schema lifecycle

`npm run db:migrate` applies the versioned `001_transactional_exchange` bootstrap once, under a migration advisory lock. It creates schema/indexes/constraints inside a transaction and records the version. Startup never runs `sync({alter:true})`.

The upgrade intentionally refuses to reinterpret an existing legacy `Orders` table. Old queued orders lack reservation/cost-basis data; silently upgrading them could corrupt balances. Back up an existing database and start the demo in a new database. A real data migration would require reconciling all outstanding legacy orders and holdings first.

## Operations and remaining work

`/health/live` checks the process; `/health/ready` checks PostgreSQL and Redis. Request logs include ID, route, status and latency. The worker closes gracefully. Docker runs API/worker separately and keeps PostgreSQL/Redis data in volumes.

Remaining production work includes shared rate-limit storage, per-user SSE limits/shared Redis subscriptions, stronger auth, detailed audit/ledger tables, incremental schema migrations, exchange calendars, time-in-force policies, durable event delivery, and load/chaos testing. Database constraints do not replace a complete double-entry ledger. Daily stock-stat boundaries currently use UTC.
