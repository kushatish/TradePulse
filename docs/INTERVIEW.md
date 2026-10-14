# Placement and interview guide

## Resume title

**TradePulse — Transactional Paper-Trading Exchange**

**Stack:** React, Node.js, PostgreSQL, Redis, BullMQ, SSE, Docker, GitHub Actions.

## Resume bullets you can defend

- Built a full-stack paper-trading exchange supporting price-time order matching, partial fills, cancellation, live quotes, and portfolio analytics.
- Implemented PostgreSQL transactions, asset reservations, symbol-level advisory locks, and idempotent requests to prevent overspending and duplicate settlement.
- Added 44 automated domain, provider, PostgreSQL integration, and frontend recovery tests covering concurrent orders, rollback, self-trade prevention, and duplicate payment delivery; packaged API, worker, and frontend with Docker and CI.

Replace the test wording with the current verified test count after running the suite. Do not claim real market integration, real money custody, production users, or a throughput number without evidence. One deep, demonstrable project is stronger than a long list of unimplemented features.

## Five-minute walkthrough

1. Explain the problem: matching trades is easy to sketch, but consistency under retries and failures is the hard part.
2. Show NOVA's visible bid/ask book using the seeded buyer/seller accounts.
3. Buy 5 shares at the resting ask, then show order status, execution history, wallet reservation, chart, and cost basis.
4. Create an unmatched bid, show reserved funds, and cancel it to release cash.
5. Demonstrate a partial fill with different quantities in two browser sessions.
6. Open the integration tests and explain why injected settlement failure must roll back all updates.
7. Explain one tradeoff: per-symbol database locks simplify correctness but constrain throughput; quotes are eventually refreshed after missed events.

## Questions to prepare

**Why PostgreSQL as the source of truth?** Orders, reservations, fills, and cash changes need atomicity and durable recovery. Redis is useful for wakeups/fan-out; losing a notification must not lose the order.

**What happens if the API crashes after creating an order but before enqueuing it?** The worker's recovery sweep finds active books every three seconds. Idempotent API retries return the existing reservation/order.

**What if two workers match the same symbol?** A transaction-scoped advisory lock serializes them. The second reads updated filled quantities. A unique execution key adds a database constraint.

**What if settlement fails after crediting the seller?** The seller credit and every other financial update are in one transaction. The integration suite injects a failure at execution creation and verifies rollback.

**How are partial fills priced?** Each execution accumulates total value; average execution price and weighted holding cost are computed from actual fills. Unfilled quantities retain their reservation.

**How do you prevent overselling?** Placement serializes the user's reservations and checks ownership minus all unfilled active sells. Ownership only decreases on actual settlement.

**How do duplicate Stripe webhooks behave?** The payment row is locked, checked for prior success, and updated in the same transaction as the wallet credit. Currency/amount/user metadata must match.

**Where would you scale next?** Partition matching by symbol, optimize the book representation, introduce a durable event outbox, share quote subscriptions, and benchmark the database lock path under realistic workloads.

## What makes this resume-worthy

The evidence is the running demo, failure tests, documented invariants, and your ability to explain the tradeoffs. A project cannot guarantee a placement score. Add a public repository, a short demo video, and measured workload results when you have run them. Keep the resume description consistent with what the code actually does.
