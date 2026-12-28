const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createServer } = require('node:net');
let cluster, directory, db, trading, app, request;
process.env.JWT_SECRET = 'integration-test-secret-at-least-32-characters';
process.env.DEMO_MODE = 'true';
// Integration tests isolate external delivery; all orders, reservations and settlement use real PostgreSQL.
for (const [file, exports] of Object.entries({
  '../services/queue': { enqueueSymbol: async () => {} },
  '../services/redis': { publish: async () => {}, ping: async () => 'PONG' },
})) {
  require.cache[require.resolve(file)] = {
    id: require.resolve(file),
    filename: require.resolve(file),
    loaded: true,
    exports,
  };
}
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return port;
}
before(
  async () => {
    if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    else {
      const { default: EmbeddedPostgres } = await import('embedded-postgres');
      directory = mkdtempSync(join(tmpdir(), 'tradepulse-tests-'));
      const port = await freePort();
      cluster = new EmbeddedPostgres({
        databaseDir: join(directory, 'pg'),
        user: 'postgres',
        password: 'test-password',
        port,
        persistent: false,
        postgresFlags: ['-c', 'unix_socket_directories='],
        onLog: () => {},
        onError: () => {},
      });
      await cluster.initialise();
      await cluster.start();
      await cluster.createDatabase('tradepulse_test');
      process.env.DATABASE_URL = `postgres://postgres:test-password@127.0.0.1:${port}/tradepulse_test`;
    }
    db = require('../services/db');
    // Refuse to reset anything except an explicitly named disposable test database.
    if (!new URL(process.env.DATABASE_URL).pathname.endsWith('_test'))
      throw new Error('TEST_DATABASE_URL database name must end in _test');
    await require('../scripts/migrate')();
    trading = require('../services/tradingService');
    app = require('../app');
    request = require('supertest');
  },
  { timeout: 60000 },
);
after(async () => {
  if (db) await db.sequelize.close();
  if (cluster) await cluster.stop();
  if (directory) rmSync(directory, { recursive: true, force: true });
});
beforeEach(async () => {
  if (!db) return;
  await db.sequelize.query(
    'TRUNCATE "Transactions", "Orders", "Payments", "DematAccounts", "Stocks", "Users" CASCADE',
  );
});
async function user(name, balance = 10000, owned = []) {
  const u = await db.User.create({
    email: `${name}@example.com`,
    username: name,
    password: 'Password123!',
    full_name: `Test ${name}`,
    phone_number: '9000000000',
    addressLine1: 'Test address',
    streetName: 'Street',
    zip: '110001',
    city: 'City',
    state: 'State',
    country: 'India',
    pan_number: name === 'buyer' ? 'ABCDE1234F' : name === 'seller' ? 'FGHIJ5678K' : 'KLMNO9012P',
    owned_stocks: owned,
  });
  await db.DematAccount.create({ user_id: u.id, balance });
  return u;
}
async function portfolio(user) {
  const [owned_stocks] = await db.sequelize.query(
    'SELECT symbol,quantity,round(total_cost_paise::numeric/quantity/100,2) average_cost FROM holdings WHERE user_id=:id',
    { replacements: { id: user.id } },
  );
  return { owned_stocks };
}
async function fixture() {
  const buyer = await user('buyer');
  const seller = await user('seller', 0, [
    { symbol: 'NOVA', quantity: 100, average_cost: '80.00' },
  ]);
  await db.Stock.create({
    stock_symbol: 'NOVA',
    company_name: 'Nova',
    company_description: 'Fictional test stock',
    current_price: 100,
    opening_price: 100,
    closing_price: 100,
    day_high: 100,
    day_low: 100,
    exchange: 'SIM',
  });
  return { buyer, seller };
}
const input = (side, quantity = 10, price = 100, mode = 'limit') => ({
  stock_symbol: 'NOVA',
  order_type: side,
  order_mode: mode,
  quantity,
  price: mode === 'market' ? null : price,
});
const wallet = (id) => db.DematAccount.findOne({ where: { user_id: id } });
const token = (user) => require('../middlewares/jwt').sendtoken(user.id);
test('partial fills conserve cash and shares; duplicate processing does not execute twice', async () => {
  const { buyer, seller } = await fixture();
  const b = await trading.placeOrder(buyer.id, input('buy', 10, 110), 'partial-buy-001');
  await trading.placeOrder(seller.id, input('sell', 4, 100), 'partial-sell-001');
  await trading.matchSymbol('NOVA');
  await b.reload();
  assert.equal(b.status, 'partially_filled');
  assert.equal(b.filled_quantity, 4);
  assert.equal(Number(b.total_value), 440);
  assert.equal(Number(b.reserved_value), 660);
  let bw = await wallet(buyer.id),
    sw = await wallet(seller.id);
  assert.equal(Number(bw.balance) + Number(bw.reserved_balance) + Number(sw.balance), 10000);
  await trading.matchSymbol('NOVA');
  assert.equal(await db.Transaction.count(), 1);
  await trading.cancelOrder(buyer.id, b.order_id);
  bw = await wallet(buyer.id);
  assert.equal(Number(bw.balance), 9560);
  assert.equal(Number(bw.reserved_balance), 0);
  const bu = await portfolio(buyer),
    su = await portfolio(seller);
  assert.equal(bu.owned_stocks[0].quantity + su.owned_stocks[0].quantity, 100);
});
test('an earlier ask provides price improvement and releases excess reservation', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(seller.id, input('sell', 10, 90), 'price-sell-001');
  await new Promise((resolve) => setTimeout(resolve, 5));
  await trading.placeOrder(buyer.id, input('buy', 10, 110), 'price-buy-001');
  await trading.matchSymbol('NOVA');
  const bw = await wallet(buyer.id);
  assert.equal(Number(bw.balance), 9100);
  assert.equal(Number(bw.reserved_balance), 0);
  assert.equal(Number((await portfolio(buyer)).owned_stocks[0].average_cost), 90);
});
test('concurrent buys cannot reserve more than wallet funds', async () => {
  const { buyer } = await fixture();
  await (await wallet(buyer.id)).update({ balance: 1000 });
  const result = await Promise.allSettled([
    trading.placeOrder(buyer.id, input('buy', 8, 100), 'concurrent-buy-01'),
    trading.placeOrder(buyer.id, input('buy', 8, 100), 'concurrent-buy-02'),
  ]);
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
  const bw = await wallet(buyer.id);
  assert.equal(Number(bw.balance), 200);
  assert.equal(Number(bw.reserved_balance), 800);
});
test('pending sells reserve shares; cancellation releases them without changing ownership', async () => {
  const { seller } = await fixture();
  const sell = await trading.placeOrder(seller.id, input('sell', 80), 'reserve-sell-01');
  await assert.rejects(
    trading.placeOrder(seller.id, input('sell', 30), 'reserve-sell-02'),
    /Insufficient available shares/,
  );
  assert.equal((await portfolio(seller)).owned_stocks[0].quantity, 100);
  await trading.cancelOrder(seller.id, sell.order_id);
  await trading.placeOrder(seller.id, input('sell', 100), 'reserve-sell-03');
});
test('idempotent order submissions replay one reservation and reject changed payloads', async () => {
  const { buyer } = await fixture();
  const [a, b] = await Promise.all([
    trading.placeOrder(buyer.id, input('buy'), 'duplicate-key-01'),
    trading.placeOrder(buyer.id, input('buy'), 'duplicate-key-01'),
  ]);
  assert.equal(a.order_id, b.order_id);
  assert.equal(await db.Order.count(), 1);
  assert.equal(Number((await wallet(buyer.id)).reserved_balance), 1000);
  await assert.rejects(
    trading.placeOrder(buyer.id, input('buy', 11), 'duplicate-key-01'),
    /different order/,
  );
});
test('concurrent matching workers execute one trade exactly once', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(buyer.id, input('buy'), 'parallel-buy-01');
  await trading.placeOrder(seller.id, input('sell'), 'parallel-sell-01');
  await Promise.all([
    trading.matchSymbol('NOVA'),
    trading.matchSymbol('NOVA'),
    trading.matchSymbol('NOVA'),
  ]);
  assert.equal(await db.Transaction.count(), 1);
  assert.equal((await portfolio(buyer)).owned_stocks[0].quantity, 10);
  assert.equal((await portfolio(seller)).owned_stocks[0].quantity, 90);
});
test('settlement failure rolls back executions, balances, fills, and holdings', async () => {
  const { buyer, seller } = await fixture();
  const b = await trading.placeOrder(buyer.id, input('buy'), 'rollback-buy-01');
  await trading.placeOrder(seller.id, input('sell'), 'rollback-sell-01');
  const create = db.Transaction.create;
  db.Transaction.create = async () => {
    throw new Error('injected settlement failure');
  };
  try {
    await assert.rejects(trading.matchSymbol('NOVA'), /injected/);
  } finally {
    db.Transaction.create = create;
  }
  assert.equal(await db.Transaction.count(), 0);
  assert.equal((await b.reload()).filled_quantity, 0);
  assert.equal(Number((await wallet(seller.id)).balance), 0);
  assert.deepEqual((await portfolio(buyer)).owned_stocks, []);
  assert.equal((await db.sequelize.query('SELECT * FROM matching_outbox'))[0].length, 2);
  await trading.matchSymbol('NOVA');
  assert.equal(await db.Transaction.count(), 1);
});
test('market orders reserve a price buffer and settle against eligible limits', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(seller.id, input('sell', 10, 99), 'market-sell-001');
  await trading.placeOrder(buyer.id, input('buy', 10, 100, 'market'), 'market-buy-001');
  assert.equal(Number((await wallet(buyer.id)).reserved_balance), 1150);
  await trading.matchSymbol('NOVA');
  assert.equal(Number((await wallet(buyer.id)).balance), 9010);
});
test('duplicate signed-checkout delivery only credits the wallet once', async () => {
  const { buyer } = await fixture();
  const account = await wallet(buyer.id);
  await db.Payment.create({
    user_id: buyer.id,
    demat_account_id: account.account_id,
    stripe_payment_id: 'cs_test_one',
    amount: 100,
    status: 'pending',
  });
  const session = {
    id: 'cs_test_one',
    payment_status: 'paid',
    currency: 'inr',
    amount_total: 10000,
    metadata: { userId: buyer.id },
  };
  const { creditCheckout } = require('../services/paymentService');
  const results = await Promise.all([
    creditCheckout(session, 'evt_one'),
    creditCheckout(session, 'evt_one'),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(Number((await wallet(buyer.id)).balance), 10100);
});
test('unpaid and mismatched checkout sessions do not credit money', async () => {
  const { buyer } = await fixture();
  const account = await wallet(buyer.id);
  await db.Payment.create({
    user_id: buyer.id,
    demat_account_id: account.account_id,
    stripe_payment_id: 'cs_test_two',
    amount: 100,
    status: 'pending',
  });
  const { creditCheckout } = require('../services/paymentService');
  const session = {
    id: 'cs_test_two',
    payment_status: 'paid',
    currency: 'inr',
    amount_total: 9999,
    metadata: { userId: buyer.id },
  };
  await assert.rejects(creditCheckout(session, 'evt_two'), /do not match/);
  assert.equal(await creditCheckout({ ...session, payment_status: 'unpaid' }, 'evt_three'), false);
  assert.equal(Number((await wallet(buyer.id)).balance), 10000);
});
test('HTTP authentication, authorization and validation return structured errors', async () => {
  const { buyer } = await fixture();
  await request(app).get('/api/v1/user/profile').expect(401);
  const auth = `Bearer ${token(buyer)}`;
  await request(app)
    .post('/api/v1/stock/list-new-stock')
    .set('Authorization', auth)
    .send({})
    .expect(403);
  const bad = await request(app)
    .post('/api/v1/order/place-order')
    .set('Authorization', auth)
    .set('Idempotency-Key', 'http-invalid-01')
    .send(input('buy', -1))
    .expect(400);
  assert.ok(bad.body.requestId);
  await request(app).get('/api/v1/order/invalid').set('Authorization', auth).expect(400);
});
test('registration forces user role and creates wallet atomically', async () => {
  const body = {
    email: 'registered@example.com',
    username: 'registered',
    password: 'Password123!',
    role: 'admin',
    full_name: 'Registered User',
    phone_number: '9000000000',
    addressLine1: 'Demo address',
    streetName: 'Street',
    zip: '110001',
    city: 'City',
    state: 'State',
    country: 'India',
    pan_number: 'ABCDE1234F',
  };
  const response = await request(app).post('/api/v1/user/register').send(body).expect(201);
  const u = await db.User.findByPk(response.body.user.id);
  assert.equal(u.role, 'user');
  assert.ok(await wallet(u.id));
  const create = db.DematAccount.create;
  db.DematAccount.create = async () => {
    throw new Error('injected signup failure');
  };
  try {
    await request(app)
      .post('/api/v1/user/register')
      .send({
        ...body,
        email: 'failed@example.com',
        username: 'failed',
        pan_number: 'FGHIJ5678K',
      })
      .expect(500);
  } finally {
    db.DematAccount.create = create;
  }
  assert.equal(await db.User.count({ where: { email: 'failed@example.com' } }), 0);
});
test('watchlist persists and profile updates exclude privilege fields', async () => {
  const { buyer } = await fixture();
  const auth = `Bearer ${token(buyer)}`;
  await request(app)
    .post('/api/v1/user/wishlist/add')
    .set('Authorization', auth)
    .send({ stockSymbol: 'NOVA' })
    .expect(200);
  const list = await request(app)
    .get('/api/v1/user/wishlist')
    .set('Authorization', auth)
    .expect(200);
  assert.deepEqual(list.body.wishlist, ['NOVA']);
  assert.equal(list.body.stocks.length, 1);
  await request(app)
    .patch('/api/v1/user/profile')
    .set('Authorization', auth)
    .send({
      full_name: 'Changed Name',
      phone_number: '9000000001',
      role: 'admin',
    })
    .expect(200);
  assert.equal((await buyer.reload()).role, 'user');
  assert.equal(buyer.full_name, 'Changed Name');
  await request(app).delete('/api/v1/user/wishlist/NOVA').set('Authorization', auth).expect(200);
  assert.deepEqual((await db.sequelize.query('SELECT * FROM watchlist'))[0], []);
});
test('demo funds are idempotent and disabled outside demo mode', async () => {
  const { buyer } = await fixture();
  const auth = `Bearer ${token(buyer)}`;
  for (let i = 0; i < 2; i++)
    await request(app)
      .post('/api/v1/payment/demo-funds')
      .set('Authorization', auth)
      .set('Idempotency-Key', 'demo-credit-key')
      .send({ amount: 100 })
      .expect(200);
  assert.equal(Number((await wallet(buyer.id)).balance), 10100);
  process.env.DEMO_MODE = 'false';
  try {
    await request(app)
      .post('/api/v1/payment/demo-funds')
      .set('Authorization', auth)
      .send({ amount: 100 })
      .expect(404);
  } finally {
    process.env.DEMO_MODE = 'true';
  }
});
test('concurrent reservations across different symbols cannot overspend', async () => {
  const { buyer } = await fixture();
  await (await wallet(buyer.id)).update({ balance: 1000 });
  await db.Stock.create({
    stock_symbol: 'ATLAS',
    company_name: 'Atlas',
    company_description: 'Fictional stock',
    current_price: 100,
    opening_price: 100,
    closing_price: 100,
    day_high: 100,
    day_low: 100,
    exchange: 'SIM',
  });
  const result = await Promise.allSettled([
    trading.placeOrder(buyer.id, input('buy', 8), 'cross-symbol-01'),
    trading.placeOrder(buyer.id, { ...input('buy', 8), stock_symbol: 'ATLAS' }, 'cross-symbol-02'),
  ]);
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(Number((await wallet(buyer.id)).reserved_balance), 800);
});
test('a user cannot cancel another user order, and completed orders cannot be cancelled', async () => {
  const { buyer, seller } = await fixture();
  const b = await trading.placeOrder(buyer.id, input('buy'), 'owner-check-buy');
  await assert.rejects(trading.cancelOrder(seller.id, b.order_id), /not found/);
  await trading.placeOrder(seller.id, input('sell'), 'owner-check-sell');
  await trading.matchSymbol('NOVA');
  await assert.rejects(trading.cancelOrder(buyer.id, b.order_id), /Completed orders/);
});
test('weighted cost basis and realized P&L use executed prices', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(seller.id, input('sell', 10, 90), 'cost-sell-one');
  await new Promise((r) => setTimeout(r, 5));
  await trading.placeOrder(buyer.id, input('buy', 10, 110), 'cost-buy-one');
  await trading.matchSymbol('NOVA');
  await trading.placeOrder(seller.id, input('sell', 10, 110), 'cost-sell-two');
  await new Promise((r) => setTimeout(r, 5));
  await trading.placeOrder(buyer.id, input('buy', 10, 110), 'cost-buy-two');
  await trading.matchSymbol('NOVA');
  assert.equal(Number((await portfolio(buyer)).owned_stocks[0].average_cost), 100);
  const summary = await request(app)
    .get('/api/v1/user/portfolio/summary')
    .set('Authorization', `Bearer ${token(seller)}`)
    .expect(200);
  assert.equal(summary.body.realizedPL, 400);
});
test('database checks reject negative cash even outside API validation', async () => {
  const { buyer } = await fixture();
  await assert.rejects((await wallet(buyer.id)).update({ balance: -1 }), /wallet_nonnegative/);
});
test('Stripe webhook rejects missing or forged signatures before wallet mutation', async () => {
  const { buyer } = await fixture();
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake_for_signature_check';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fake_for_signature_check';
  try {
    await request(app)
      .post('/api/v1/webhooks/stripe')
      .set('stripe-signature', 'forged')
      .send({ type: 'checkout.session.completed' })
      .expect(400);
    assert.equal(Number((await wallet(buyer.id)).balance), 10000);
  } finally {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  }
});

test('multi-fill batches across symbols and funding share a consistent lock order', async () => {
  const { buyer, seller } = await fixture();
  const third = await user('third', 10000, [
    { symbol: 'ATLAS', quantity: 20, average_cost: '80.00' },
  ]);
  await buyer.update({ owned_stocks: [{ symbol: 'ATLAS', quantity: 40, average_cost: '80.00' }] });
  await (await wallet(seller.id)).update({ balance: 5000 });
  await db.Stock.create({
    stock_symbol: 'ATLAS',
    company_name: 'Atlas',
    company_description: 'Fictional stock',
    current_price: 100,
    opening_price: 100,
    closing_price: 100,
    day_high: 100,
    day_low: 100,
    exchange: 'SIM',
  });
  await trading.placeOrder(buyer.id, input('buy', 10, 110), 'batch-nova-buyer');
  await trading.placeOrder(third.id, input('buy', 10, 109), 'batch-nova-third');
  await trading.placeOrder(seller.id, input('sell', 20, 100), 'batch-nova-seller');
  await trading.placeOrder(
    seller.id,
    { ...input('buy', 20, 110), stock_symbol: 'ATLAS' },
    'batch-atlas-buyer',
  );
  await trading.placeOrder(
    buyer.id,
    { ...input('sell', 10, 100), stock_symbol: 'ATLAS' },
    'batch-atlas-seller',
  );
  await trading.placeOrder(
    third.id,
    { ...input('sell', 10, 101), stock_symbol: 'ATLAS' },
    'batch-atlas-third',
  );
  const account = await wallet(buyer.id);
  await db.Payment.create({
    user_id: buyer.id,
    demat_account_id: account.account_id,
    stripe_payment_id: 'cs_concurrent_funding',
    amount: 100,
    status: 'pending',
  });
  await Promise.all([
    trading.matchSymbol('NOVA'),
    trading.matchSymbol('ATLAS'),
    require('../services/paymentService').creditCheckout(
      {
        id: 'cs_concurrent_funding',
        payment_status: 'paid',
        currency: 'inr',
        amount_total: 10000,
        metadata: { userId: buyer.id },
      },
      'evt_concurrent_funding',
    ),
    request(app)
      .post('/api/v1/payment/demo-funds')
      .set('Authorization', `Bearer ${token(third)}`)
      .set('Idempotency-Key', 'batch-demo-funding')
      .send({ amount: 100 })
      .expect(200),
  ]);
  assert.equal(await db.Transaction.count(), 4);
  const wallets = await Promise.all([wallet(buyer.id), wallet(seller.id), wallet(third.id)]);
  assert.equal(
    wallets.reduce(
      (sum, w) =>
        sum + Math.round(Number(w.balance) * 100) + Math.round(Number(w.reserved_balance) * 100),
      0,
    ),
    2520000,
  );
  const owners = await Promise.all([portfolio(buyer), portfolio(seller), portfolio(third)]);
  const shares = (symbol) =>
    owners.reduce(
      (sum, u) => sum + (u.owned_stocks.find((h) => h.symbol === symbol)?.quantity || 0),
      0,
    );
  assert.equal(shares('NOVA'), 100);
  assert.equal(shares('ATLAS'), 60);
});

test('authentic signed Stripe events validate details and credit once through HTTP', async () => {
  const { buyer } = await fixture();
  const account = await wallet(buyer.id);
  await db.Payment.create({
    user_id: buyer.id,
    demat_account_id: account.account_id,
    stripe_payment_id: 'cs_signed_http',
    amount: 100,
    status: 'pending',
  });
  process.env.STRIPE_SECRET_KEY = 'sk_test_local_signature_verification';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_local_signature_verification';
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const send = async (session) => {
    const payload = JSON.stringify({
      id: 'evt_signed_http',
      object: 'event',
      type: 'checkout.session.completed',
      livemode: false,
      data: { object: session },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    return request(app)
      .post('/api/v1/webhooks/stripe')
      .set('Content-Type', 'application/json')
      .set('stripe-signature', signature)
      .send(payload);
  };
  const session = {
    id: 'cs_signed_http',
    payment_status: 'paid',
    currency: 'inr',
    amount_total: 10000,
    metadata: { userId: buyer.id },
  };
  try {
    assert.equal((await send({ ...session, amount_total: 9999 })).status, 400);
    assert.equal(Number((await wallet(buyer.id)).balance), 10000);
    assert.equal((await send(session)).status, 200);
    assert.equal((await send(session)).status, 200);
    assert.equal(Number((await wallet(buyer.id)).balance), 10100);
    assert.equal(
      (await db.Payment.findOne({ where: { stripe_payment_id: session.id } })).webhook_event_id,
      'evt_signed_http',
    );
  } finally {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  }
});

test('checkout fails clearly without configuration and refuses live Stripe credentials', async () => {
  const { buyer } = await fixture();
  const send = () =>
    request(app)
      .post('/api/v1/payment/payment_intent')
      .set('Authorization', `Bearer ${token(buyer)}`)
      .set('Idempotency-Key', 'checkout-config-key')
      .send({ amount: 100 });
  delete process.env.STRIPE_SECRET_KEY;
  assert.equal((await send()).status, 503);
  process.env.STRIPE_SECRET_KEY = 'sk_live_not_allowed_in_simulation';
  try {
    const response = await send();
    assert.equal(response.status, 503);
    assert.match(response.body.message, /Only Stripe test mode/);
    assert.equal(await db.Payment.count(), 0);
  } finally {
    delete process.env.STRIPE_SECRET_KEY;
  }
});
test('FOK cancels without a partial fill and IOC releases its unused cash', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(seller.id, input('sell', 3, 102), 'ask-liquidity');
  const fok = await trading.placeOrder(
    buyer.id,
    { ...input('buy', 5, 105), time_in_force: 'FOK' },
    'fok-no-fill',
  );
  const ioc = await trading.placeOrder(buyer.id, input('buy', 5, 100, 'market'), 'ioc-fill');
  await trading.matchSymbol('NOVA');
  assert.equal((await fok.reload()).filled_quantity, 0);
  assert.equal(fok.status, 'cancelled');
  assert.equal((await ioc.reload()).filled_quantity, 3);
  assert.equal(ioc.status, 'cancelled');
  assert.equal(Number((await wallet(buyer.id)).balance), 9694);
  assert.deepEqual(await require('../scripts/reconcile')(db.sequelize), []);
  await assert.rejects(db.sequelize.query('DELETE FROM journal'), /compensating/);
});
test('a missed notification recovers from the outbox exactly once', async () => {
  const { buyer, seller } = await fixture();
  await trading.placeOrder(seller.id, input('sell'), 'recovery-sell');
  await trading.placeOrder(buyer.id, input('buy'), 'recovery-buy');
  const { recover } = require('../services/recovery');
  await Promise.all([
    recover(db.sequelize, trading.matchSymbol),
    recover(db.sequelize, trading.matchSymbol),
  ]);
  assert.equal(await db.Transaction.count(), 1);
  assert.deepEqual((await db.sequelize.query('SELECT * FROM matching_outbox'))[0], []);
});
test('cancel and match serialize and leave no outstanding buy reservation', async () => {
  const { buyer, seller } = await fixture();
  const o = await trading.placeOrder(buyer.id, input('buy'), 'race-buy');
  await trading.placeOrder(seller.id, input('sell'), 'race-sell');
  const [cancel, match] = await Promise.allSettled([
    trading.cancelOrder(buyer.id, o.order_id),
    trading.matchSymbol('NOVA'),
  ]);
  assert.equal(match.status, 'fulfilled');
  assert.equal(
    (await o.reload()).status,
    cancel.status === 'fulfilled' ? 'cancelled' : 'completed',
  );
  assert.equal(Number((await wallet(buyer.id)).reserved_balance), 0);
  assert.deepEqual(await require('../scripts/reconcile')(db.sequelize), []);
});
test('sell stop limits stay dormant until the trigger price is reached', async () => {
  const { buyer, seller } = await fixture();
  const stop = await trading.placeOrder(
    seller.id,
    { ...input('sell', 2, 90), stop_price: 95 },
    'stop-seller',
  );
  await trading.placeOrder(buyer.id, input('buy', 2, 94), 'stop-buyer');
  await trading.matchSymbol('NOVA');
  assert.equal(await db.Transaction.count(), 0);
  await db.Stock.update({ current_price: 95 }, { where: { stock_symbol: 'NOVA' } });
  await trading.matchSymbol('NOVA');
  assert.equal((await stop.reload()).status, 'completed');
});
test('operational metrics are opt-in, authenticated and omit user data', async () => {
  const old = process.env.METRICS_TOKEN;
  try {
    delete process.env.METRICS_TOKEN;
    await request(app).get('/metrics').expect(404);
    process.env.METRICS_TOKEN = 'test-only-monitoring-credential-0000';
    await request(app).get('/metrics').expect(403);
    const result = await request(app)
      .get('/metrics')
      .set('Authorization', 'Bearer ' + process.env.METRICS_TOKEN)
      .expect(200);
    assert.match(result.text, /tradepulse_outstanding [0-9]+/);
  } finally {
    if (old === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = old;
  }
});
test('101 fills resume in a second transaction and reset UTC daily volume', async () => {
  const { buyer, seller } = await fixture();
  await db.Stock.update(
    { volume: 999, stats_date: '2001-01-01' },
    { where: { stock_symbol: 'NOVA' } },
  );
  await seller.update({ owned_stocks: [{ symbol: 'NOVA', quantity: 101, average_cost: '80.00' }] });
  await trading.placeOrder(seller.id, input('sell', 101, 90), 'many-sell');
  for (let i = 0; i < 101; i++)
    await trading.placeOrder(buyer.id, input('buy', 1, 90), 'many-buy-' + i);
  assert.equal(await trading.matchSymbol('NOVA'), 100);
  assert.equal((await db.sequelize.query('SELECT * FROM matching_outbox'))[0].length, 1);
  await require('../services/recovery').recover(db.sequelize, trading.matchSymbol);
  assert.equal(await db.Transaction.count(), 101);
  assert.equal(Number((await db.Stock.findOne()).volume), 101);
  assert.deepEqual(await require('../scripts/reconcile')(db.sequelize), []);
});
test('later sell stops ignore earlier trades from the same backlog', async () => {
  const { buyer, seller } = await fixture();
  for (const price of [90, 100]) {
    await trading.placeOrder(seller.id, input('sell', 1, price), 'older-sell' + price);
    await trading.placeOrder(buyer.id, input('buy', 1, price), 'older-buy' + price);
  }
  const stop = await trading.placeOrder(
    seller.id,
    { ...input('sell', 1, 93), stop_price: 95 },
    'later-stop',
  );
  await trading.matchSymbol('NOVA');
  assert.equal((await stop.reload()).activated_at, null);
});
test('independent cash checks catch a mirrored wallet adjustment', async () => {
  const { buyer } = await fixture();
  await (await wallet(buyer.id)).increment('balance', { by: 123 });
  const errors = await require('../scripts/reconcile')(db.sequelize);
  assert.ok(errors.some((e) => e.problem === 'unexplained cash'));
});
test('guest wallets are isolated, sessions rotate and deletion revokes access', async () => {
  await fixture();
  const guest = async () => request(app).post('/api/v1/user/guest').expect(201);
  const a = await guest(),
    b = await guest();
  assert.notEqual(a.body.user.id, b.body.user.id);
  assert.equal(Number((await wallet(a.body.user.id)).balance), 100000);
  const cookie = a.headers['set-cookie'][0].split(';')[0];
  const r = await request(app).post('/api/v1/user/refresh').set('Cookie', cookie).expect(200);
  await request(app).post('/api/v1/user/refresh').set('Cookie', cookie).expect(401);
  const auth = 'Bearer ' + r.body.user.token;
  await request(app).get('/api/v1/user/portfolio/analytics').set('Authorization', auth).expect(200);
  await request(app).delete('/api/v1/user/account').set('Authorization', auth).expect(204);
  await request(app).get('/api/v1/user/profile').set('Authorization', auth).expect(401);
});
test('trailing trigger ratchets up without falling on a retracement', async () => {
  const { seller } = await fixture();
  const o = await trading.placeOrder(
    seller.id,
    { ...input('sell', 1, 90), trail_percent: 5 },
    'trailing-stop',
  );
  await trading.matchSymbol('NOVA');
  for (const current_price of [110, 108, 104]) {
    await db.Stock.update({ current_price }, { where: { stock_symbol: 'NOVA' } });
    await trading.matchSymbol('NOVA');
    await o.reload();
    assert.equal(Number(o.stop_price), 104.5);
    assert.equal(!!o.activated_at, current_price === 104);
  }
});
test('cached book invalidates cancelled liquidity and replays later arrivals', async () => {
  const { seller, buyer } = await fixture();
  const first = await trading.placeOrder(seller.id, input('sell', 1, 99), 'cached-ask');
  await trading.matchSymbol('NOVA');
  await trading.cancelOrder(seller.id, first.order_id);
  await trading.placeOrder(buyer.id, input('buy', 1, 100), 'cached-bid');
  assert.equal(await trading.matchSymbol('NOVA'), 0);
  await trading.placeOrder(seller.id, input('sell', 1, 98), 'cached-later');
  assert.equal(await trading.matchSymbol('NOVA'), 1);
  assert.equal(Number((await db.Transaction.findOne()).price), 100);
});
test('fees lock at admission, return price improvement and reconcile after partial cancel', async () => {
  const { buyer, seller } = await fixture();
  const prev = process.env.PAPER_FEE_BPS;
  try {
    process.env.PAPER_FEE_BPS = '10';
    await trading.placeOrder(seller.id, input('sell', 4, 100), 'fee-ask-001');
    process.env.PAPER_FEE_BPS = '20';
    const b = await trading.placeOrder(buyer.id, input('buy', 10, 110), 'fee-buy-001');
    assert.equal(Number(b.reserved_value), 1102.2);
    process.env.PAPER_FEE_BPS = '0';
    await trading.matchSymbol('NOVA');
    await b.reload();
    assert.equal(Number(b.reserved_value), 661.32);
    await trading.cancelOrder(buyer.id, b.order_id);
    assert.equal(Number((await wallet(buyer.id)).balance), 9599.2);
    assert.equal(Number((await wallet(seller.id)).balance), 399.6);
    assert.equal(Number((await portfolio(buyer)).owned_stocks[0].average_cost), 100.2);
    assert.equal(Number((await db.Transaction.findOne()).realized_pl), 79.6);
    assert.deepEqual(await require('../scripts/reconcile')(db.sequelize), []);
  } finally {
    if (prev === undefined) delete process.env.PAPER_FEE_BPS;
    else process.env.PAPER_FEE_BPS = prev;
  }
});
