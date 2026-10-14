# Verification record

Verified locally on 14 October 2026 with Node.js 24.15, temporary PostgreSQL 18.4, and a Redis runtime compiled from the vendor source. Docker is not installed on the verification host, so the Compose stack itself was not executed. Its equivalent API/worker/database/cache/frontend processes were run separately. CI is configured for PostgreSQL 16 and Node.js 22.

## Automated checks

**44 passing automated tests:** 15 domain tests, 3 PAN adapter contract tests, 22 PostgreSQL/HTTP integration tests, and 4 frontend quote-selection tests. The separate real-system smoke test also passed.

- Domain rules: matching price/time priority, self-trade prevention, market protection, partial fills, accumulated execution values, immutable weighted holdings, input validation, integer currency arithmetic, password byte limits.
- PostgreSQL/HTTP integration: concurrent reservations (including different symbols), duplicate matching workers, cancellation ownership, injected settlement rollback, idempotent orders/payments/demo funds, weighted cost basis/realized P&L, database constraints, role enforcement, profile/watchlist persistence, invalid webhook signatures, and atomic account creation.
- Redis outage recovery: the disposable Redis instance was stopped; order acceptance took 15.94 ms and the database recovery sweep settled the order while Redis remained offline. Redis was then restored.
- Real-system smoke test: API → BullMQ → worker → PostgreSQL settlement → Redis → SSE, with request replay, total cash conservation, and cancellation reservation release.
- Frontend: ESLint, production build, and browser checks for sign-in, market search, watchlist persistence, order submission, live quote/chart update, completed order history and resulting holdings. No browser console errors appeared during the checked flow.

The PostgreSQL integration tests isolate queue delivery. The separate system smoke test uses actual Redis/BullMQ/SSE. This distinction avoids implying the isolated suite verifies the queue layer.

## Measured read workload

A single local run of `npm run benchmark` against `/api/v1/stock` produced:

| Parameter / measurement | Result                  |
| ----------------------- | ----------------------- |
| Dataset                 | 6 fictional instruments |
| Requests                | 100                     |
| Concurrency             | 5                       |
| Failed requests         | 0                       |
| Elapsed                 | 113.92 ms               |
| Read requests/sec       | 877.78                  |
| p50                     | 2.42 ms                 |
| p95                     | 9.44 ms                 |
| p99                     | 18.39 ms                |

These are one-machine, short-run HTTP read measurements. They are not matching-engine throughput, sustained capacity, a production SLA, or a distributed-load result. Re-run with the included script before citing a benchmark in a resume.

## External integration limits

Stripe signature rejection, correctly signed synthetic webhook delivery, amount validation and duplicate credit prevention were tested through HTTP locally. No live Stripe account/checkout was used. DeepVue request/timeout/error contracts were tested with mocked transport; live PAN calls were not run; demo registration uses synthetic identity details. Public deployment and GitHub Actions execution were not performed from this workspace.

## Follow-up reliability checks

Cross-symbol, multi-fill settlement now acquires all batch participants in one sorted lock order. Funding uses the same user-before-wallet order. An integration test runs both books and both funding paths concurrently and verifies cash/share conservation.

The quote selector has regression coverage for missed events: a newer database snapshot replaces an old SSE quote after a disconnect. Docker CI now covers the packaged application, but its hosted result remains pending until the workflow runs in GitHub. Docker is still unavailable on this local host.
