# TradePulse

[![Try live demo](https://img.shields.io/badge/Try_live_demo-TradePulse-255de0?style=for-the-badge)](https://web-production-15d8c853.up.railway.app/) [![CI](https://github.com/kushatish/TradePulse/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kushatish/TradePulse/actions/workflows/ci.yml)

Choose **Try demo**, open the NOVA ticket and confirm a one-share market order. Check your fill under **Workspace → Orders**. No personal details or real money are needed.

![Guest journey from markets to portfolio](docs/screenshots/walkthrough.gif)

[Desktop market view](docs/screenshots/markets-1400.png) · [Mobile ticket](docs/screenshots/ticket-390.png) · [Architecture, benchmarks and recovery](docs/RELEASE.md)

TradePulse is a paper-trading app with its own order-matching backend. You can browse stocks, place buy and sell orders, follow their execution, and track your holdings and profit or loss.

The interesting part of this project is what happens after you click **Place order**. Funds and shares need to be reserved, partial fills need to be accounted for, and a failed or repeated request must not leave the wallet in the wrong state. Most of the backend work focuses on those problems.

The demo uses six fictional companies and virtual money. It does not connect to a real stock exchange.

## What it does

- Supports limit orders and market orders with a price-protection cap.
- Matches eligible orders using price-time priority and prevents self-trades.
- Handles partial fills and lets users cancel the remaining quantity.
- Shows live execution prices, a bid/ask order book, and trade history.
- Tracks weighted-average purchase cost, reserved shares, and realized/unrealized P&L.
- Includes account registration, login, editable profiles, and saved watchlists.
- Provides virtual wallet funding in demo mode and an optional Stripe test checkout.

## Stack

| Part                  | Tools                                               |
| --------------------- | --------------------------------------------------- |
| Frontend              | React, Vite, Tailwind CSS, Recharts                 |
| API                   | Node.js, Express, Sequelize                         |
| Database              | PostgreSQL                                          |
| Background processing | Redis, BullMQ                                       |
| Live updates          | Server-Sent Events (SSE)                            |
| Packaging and checks  | Docker Compose, GitHub Actions, Node.js test runner |

## Run the demo

The quickest setup is Docker Compose. Run these commands from the project root:

```sh
docker compose up --build --detach --wait
docker compose exec api npm run db:seed
```

Open [http://localhost:8080](http://localhost:8080).

| Account | Email                  | Password      |
| ------- | ---------------------- | ------------- |
| Buyer   | buyer@tradepulse.demo  | DemoTrade123! |
| Seller  | seller@tradepulse.demo | DemoTrade123! |

These are local demo accounts. You can set a different `DEMO_PASSWORD` in a root `.env` file before the first seed; use `.env.example` as the starting point. Running the seed again preserves existing accounts and balances.

### Try a trade

1. Sign in as the buyer and open **NOVA**.
2. On a fresh seed, the lowest sell offer is **20 shares at ₹1,262.50**.
3. Place a **limit buy for 5 shares at ₹1,262.50**.
4. Check **Orders** for the fill and **Portfolio** for the new holding. The execution also appears on the stock chart.
5. Place another buy below the lowest sell offer. It should stay pending. Cancel it from **Orders** and check that the reserved funds return to the available balance.

You can use a separate browser session for the seller account to try different order quantities and see partial fills. Orders need a matching counterparty, so they do not always execute immediately. Re-running the seed does not refill orders that have already traded.

To stop the services without deleting the database:

```sh
docker compose down
```

## Run locally without application containers

You will need **Node.js 22.12 or later**, PostgreSQL, and Redis. If Docker is available, you can run just the database and cache with:

```sh
docker compose up --detach postgres redis
```

Set up the backend:

```sh
cd stocks-backend
npm ci
cp .env.example config.env
```

Edit `config.env` and check `DATABASE_URL`, `REDIS_URL`, and `JWT_SECRET`. Use a random secret of at least 32 characters. Leave `DEMO_MODE=true` for the seeded demo.

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

Start the matching worker in a second terminal, from `stocks-backend`:

```sh
npm run worker
```

Start the frontend in a third terminal:

```sh
cd stocks-frontend
npm ci
npm run dev
```

The frontend runs at [http://localhost:5173](http://localhost:5173). Vite forwards `/api` requests to the backend on port 8000.

Use a fresh database for this version. The migration deliberately refuses an old schema because the original orders do not contain the reservation data needed for safe settlement. Back up any existing database before switching versions.

## How an order is processed

The API validates the order, checks available cash or shares, and saves the reservation and order together in PostgreSQL. It then sends a matching job through BullMQ.

The worker locks the stock's order book, finds a compatible pair, and settles the trade in a database transaction. That transaction updates both wallets, both users' holdings, the orders, and the execution record. If any step fails, the changes roll back together.

PostgreSQL is the source of truth. Redis carries jobs and quote updates, but losing a queue notification does not lose the order: the worker claims outstanding PostgreSQL outbox requests every second. After settlement commits, the new quote is published to connected browsers over SSE. Periodic database refreshes recover prices after missed stream events.

Some details that matter:

- Buy orders reserve cash when accepted. Market buys reserve a 15% buffer and cannot execute above that protection cap.
- Sell orders reserve the unfilled quantity without removing ownership until a trade settles.
- Repeated order submissions reuse an idempotency key instead of creating another reservation.
- Matching locks batch participants in a consistent order across stocks. Funding follows the same user-before-wallet lock order.
- Two crossing limit orders execute at the earlier order's price. Market orders can stay pending when there is no eligible counterparty.
- Currency calculations use integer paise; stored currency values use PostgreSQL decimal columns.

The longer explanation is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Endpoint details and request examples are in [docs/API.md](docs/API.md).

## Tests and checks

From the backend folder:

```sh
npm test
npm run test:integration
npm run check
npm run format:check
```

From the frontend folder:

```sh
npm test
npm run lint
npm run build
```

There are **65 automated tests**: 21 domain and recovery tests, 3 PAN adapter contract tests, 33 PostgreSQL/HTTP integration tests, 4 frontend quote tests, 2 component and strategy tests, and 2 browser journeys. They cover cases such as concurrent reservations, partial fills, duplicate submissions, settlement rollback, repeated payment events, and stale quotes after reconnection.

Integration tests start a disposable embedded PostgreSQL database. You can instead set `TEST_DATABASE_URL` to a test database whose name ends in `_test`. Its test tables will be reset. Those tests isolate queue delivery; the following smoke test checks the actual API, worker, Redis, database, and SSE path together.

With a disposable demo running and seeded, run this from the backend folder:

```sh
SMOKE_ALLOW_DEMO=true npm run test:smoke
```

It consumes three virtual NOVA shares and checks settlement, quote delivery, request replay, cash conservation, and reservation release.

GitHub Actions is configured to run the code checks, integration tests, and a Docker Compose smoke test. The Docker job builds and starts the packaged app, seeds it, checks the trading flow, and verifies the frontend and readiness endpoint. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for the checks actually run locally and their limits.

## Optional integrations

**Stripe:** Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in your environment file. Only test-mode keys are accepted. Point test webhook delivery to `/api/v1/webhooks/stripe`. The wallet is credited only after a valid signed event confirms the expected payment; returning from checkout is not treated as payment confirmation.

**PAN lookup:** Set `DEMO_MODE=false`, `DEEPVUE_CLIENTID`, and `DEEPVUE_SECRET_KEY` to use the provider adapter. This disables virtual funding and demo seeding. Provider lookup does not automatically mark the registered account as identity-verified.

For Docker, use the root `.env` file and recreate the API and worker after changing their settings. For local Node processes, use `stocks-backend/config.env` and restart the processes. Neither file belongs in version control.

## Folder structure

```text
stocks-backend/
  domain/       Matching and accounting rules
  controllers/  HTTP handlers and request validation
  services/     Orders, settlement, payments, database and queue access
  workers/      Matching worker and recovery sweep
  models/       Database models
  scripts/      Migrations, demo seed, smoke test and benchmark
  tests/        Domain, provider and integration tests
stocks-frontend/
  src/          Pages, components, API client and hooks
  tests/        Quote-recovery tests
docs/           Architecture, API reference and verification notes
compose.yaml    Local demo services
```

## Current limits

This is an educational trading simulation. It does not provide real exchange connectivity, verified KYC, or real-money custody. Matching caches active price levels in memory and serializes work per stock, which keeps the design understandable but limits throughput.

[Engine guide](docs/ENGINE.md) covers the migration, stop limits, IOC/FOK orders, balanced cash journal, reconciliation, monitoring, and measured planning times. End-to-end saturation capacity remains unmeasured.

Docker is not installed on the local verification host, so the Compose stack has not been run there. The equivalent services and system smoke test were run separately. Stripe was tested with signed synthetic events, and the PAN adapter with mocked transport; external provider calls remain unverified.
