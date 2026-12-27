# API contract

Base path: `/api/v1`. Protected requests use `Authorization: Bearer <token>`. Errors use `{status, message, requestId}`. The response header `X-Request-Id` correlates request logs.

| Method      | Path                             | Access               | Purpose                                                                     |
| ----------- | -------------------------------- | -------------------- | --------------------------------------------------------------------------- |
| POST        | `/user/register`                 | Public, rate limited | Validated user + wallet creation; returns session                           |
| POST        | `/user/login`                    | Public, rate limited | Returns `{user:{id,email,username,token}}`                                  |
| POST        | `/user/pan-verify`               | Public, rate limited | Provider lookup or explicitly labeled demo response                         |
| GET / PATCH | `/user/profile`                  | User                 | Read profile / update `full_name,phone_number`                              |
| GET         | `/user/wishlist`                 | User                 | Symbols and stock details                                                   |
| POST        | `/user/wishlist/add`             | User                 | Add `{stockSymbol}`; max 10                                                 |
| DELETE      | `/user/wishlist/:symbol`         | User                 | Remove symbol                                                               |
| GET         | `/user/portfolio/summary`        | User                 | Value, cost basis, realized/unrealized P&L                                  |
| GET         | `/user/portfolio/holdings`       | User                 | Owned, reserved, available shares and weighted cost                         |
| GET         | `/user/portfolio/trade-history`  | User                 | Latest 50 executions, buy/sell side                                         |
| GET         | `/stock?search=NOVA`             | Public               | Up to 100 listed instruments                                                |
| GET         | `/stock/:symbol`                 | Public               | Authoritative current quote and stats                                       |
| GET         | `/stock/:symbol/book`            | Public               | Aggregated top 10 bid/ask levels                                            |
| GET         | `/stock/:symbol/events`          | Public               | SSE quote stream; heartbeat every 15 seconds                                |
| GET         | `/stock/data-points/:symbol`     | Public               | Latest 100 settled prices                                                   |
| POST        | `/stock/list-new-stock`          | Admin                | Create validated instrument                                                 |
| POST        | `/order/place-order`             | User                 | Reserve assets and accept order                                             |
| POST        | `/order/:id/cancel`              | Owner                | Cancel remaining shares and release reservation                             |
| GET         | `/order/:status?page=1&limit=20` | User                 | Paginated orders; status `all,pending,partially_filled,completed,cancelled` |
| GET         | `/payment`                       | User                 | Available/reserved cash and demo-mode flag                                  |
| GET         | `/payment/history`               | User                 | Latest 50 funding records                                                   |
| POST        | `/payment/demo-funds`            | User + demo mode     | Add virtual funds                                                           |
| POST        | `/payment/payment_intent`        | User                 | Create Stripe test Checkout session                                         |
| POST        | `/webhooks/stripe`               | Stripe signature     | Idempotent confirmed payment credit                                         |

Health endpoints are outside the API base: `/health/live`, `/health/ready`.

## Order example

```http
POST /api/v1/order/place-order
Authorization: Bearer <token>
Content-Type: application/json
Idempotency-Key: 0d0a4d51-2454-4b22-b53b-2fe7d2e2c006

{"stock_symbol":"NOVA","quantity":5,"order_type":"buy","order_mode":"limit","price":1262.5}
```

Returns `201` with `{message,order}`. Acceptance does not imply a fill. Reusing the same key and input returns the original order; using it for a different input returns `409`. The frontend preserves the key on retry after a network failure.

Quantity must be an integer in `[1,100000]`. Price must be positive, finite and have at most two decimal places. Limit orders require a price. Market buys reserve a 15% buffer and enforce the resulting cap. Keys must contain 8–80 letters/digits/underscores/hyphens. Orders may partially fill and remain active.

Funding requests accept `{amount}` and require an `Idempotency-Key` header. Demo funding permits up to ₹1,00,000 per request and ₹10,00,000 total cash plus reservations. Checkout requires configured Stripe test keys.

## SSE example

```text
data: {"stock":"NOVA","price":1262.5,"day_high":1262.5,"day_low":1250,"timestamp":1791990000000,"quantity":5}
```

SSE is public market data; it contains no account IDs. Browser clients reconnect automatically and periodically refresh authoritative snapshots. Historical points use ISO timestamps.

Order placement accepts optional `time_in_force` (GTC, IOC, FOK) and `stop_price` (positive INR amount on sell limits). Limits default to GTC. Market orders default to IOC and reject GTC. Both fields participate in idempotency. See [execution rules](ENGINE.md).
