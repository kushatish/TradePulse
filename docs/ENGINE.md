# Operating the exchange

## Upgrade

Back up PostgreSQL and pause the old API and worker before running `npm run db:migrate` in stocks-backend. Run `node scripts/reconcile.js` before restarting both processes. Migration 002 runs once under the migration lock. It backfills existing positions from recorded average costs and opens journal balances at cutover. Historical rounding losses cannot be recovered. Earlier orders use creation time then UUID for ties. Pending market orders become IOC. Review or cancel them before the upgrade if that behavior is unwanted. Restore the backup to revert.

## Order ticket

Orders are evaluated at the worker's first matching opportunity. Only earlier resting liquidity is available. GTC limit orders retain their remainder. IOC fills eligible shares then cancels the remainder. FOK requires the full amount across eligible counterparties. An immediate order is never split across commits, even if that exceeds the normal 100-action batch. A cancelled IOC can have nonzero fills.

Market orders default to IOC. Buys have a 15% cap and sells a 15% floor based on the acceptance quote, rounded up to a paisa. There is no market-to-market trade. Each execution uses the resting limit. Sell stop-limits reserve shares immediately. A price at or below the trigger activates the order with a fresh sequence. Stops triggered during settlement participate on the next pass. Execution can fail if the price gaps past the limit.

Try a buy at the seeded ask, then inspect the one-minute candles and scrub execution history. Replay freezes the latest 100 trades while the order ticket continues to use live quotes. Resume live to reconnect the chart. The allocation bars use current holdings value.

## Accounting and recovery

Positions store total cost in paise. Partial sales allocate the proportional cost rounded down, leaving residual paise for the final sale. Migration 003 consumes legacy position input and uses holdings as the authoritative store. Active sell remainders reserve shares.

Each wallet write appends a balanced journal row with available, reserved and clearing legs in paise. The PostgreSQL transaction ID groups rows. Clearing nets to zero for settlement, and offsets external funding for single-user credits. The reconciliation command compares journal totals to wallet balances, open reservations to assets, and fills to execution records. It exits nonzero on mismatches. Run it after migrations and periodically against the same database. It does not independently verify external funds.

Order inserts create durable matching requests. BullMQ wakes the worker immediately. Every second the recovery loop claims up to 128 due requests with SKIP LOCKED and processes up to four distinct symbols concurrently. A failed claim retries after 5–60 seconds. A successful match acknowledges requests in the settlement transaction. A rollback restores them. Quotes remain transient and clients refresh their snapshots.

## Measured planner performance

Run `node scripts/bookBenchmark.js` in stocks-backend. Node 24.24.0 on a shared AMD EPYC 7763 host, three warmups then 30 samples per size. Each book has non-crossing bids and asks followed by a buy sweeping 100 resting orders. The table measures rebuilding the price-level heaps and planning 100 fills in memory. The 99th percentile is the slowest sample at this sample size.

| Resting orders | Median ms | p95 ms | p99 ms |
| -------------: | --------: | -----: | -----: |
|          1,000 |      1.39 |  11.35 |  16.47 |
|         10,000 |      5.46 |  19.78 |  21.01 |
|        100,000 |     95.98 | 224.19 | 264.49 |

The numbers exclude HTTP, database locks, Redis and settlement writes. Release 003 caches the processed prefix and replays changes when possible. Many self trades or unsuccessful FOK checks can require repeated scans.

## Operations

Set METRICS_TOKEN to a private random value of at least 32 characters on the API. The /metrics endpoint is disabled by default. Supply the token through the credential file in ops/prometheus.yml on a local Prometheus host. Import ops/dashboard.json into Grafana and choose the Prometheus data source. Watch outstanding requests, retry count, oldest request age, rolling one-minute order and fill counts, database lock waiters and API memory.

The optional k6 script targets a disposable local demo. Supply TOKENS_FILE as an absolute path to a private JSON array of funded demo JWT strings outside the repository. Run `k6 run -e ALLOW_DEMO=true -e TOKENS_FILE=/tmp/demo-tokens.json ops/load.js` from the root. The default rate is one placement and cancellation pair per second. USERS, RATE, DURATION and SYMBOLS tune virtual users, pairs per second, duration and comma-separated symbols. The API limits each IP to 300 requests per minute. Exceeding this measures throttling. This scenario measures reservations and cancellations, not completed trades. Reconcile after load tests.
