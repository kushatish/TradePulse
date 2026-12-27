const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findMatch, fill, updateHolding, paise } = require('../domain/trading');
const { parse, orderSchema, signupSchema } = require('../utils/validation');
function order(id, side, price, overrides = {}) {
  return {
    order_id: id,
    user: side === 'buy' ? 'buyer' : 'seller',
    order_type: side,
    order_mode: 'limit',
    price,
    reservation_price: price,
    quantity: 10,
    filled_quantity: 0,
    total_value: 0,
    created_at: new Date('2026-01-01'),
    ...overrides,
  };
}
test('crossing limits execute at the resting order price', () => {
  const match = findMatch(
    [order('b', 'buy', 110), order('s', 'sell', 100, { created_at: new Date('2026-01-02') })],
    100,
  );
  assert.equal(match.price, 11000);
});
test('highest bid wins, followed by FIFO at equal prices', () => {
  const low = order('low', 'buy', 99),
    first = order('first', 'buy', 105),
    later = order('later', 'buy', 105, { created_at: new Date('2026-01-02') });
  assert.equal(findMatch([later, low, first, order('s', 'sell', 100)], 100).buy.order_id, 'first');
});
test('non-crossing limits stay pending', () =>
  assert.equal(findMatch([order('b', 'buy', 90), order('s', 'sell', 100)], 100), null));
test('self trades are skipped without blocking other counterparties', () => {
  const match = findMatch(
    [order('b', 'buy', 100), order('self', 'sell', 90, { user: 'buyer' }), order('s', 'sell', 95)],
    100,
  );
  assert.equal(match.sell.order_id, 's');
});
test('market and limit orders can match at an eligible market price', () => {
  assert.equal(
    findMatch(
      [
        order('b', 'buy', null, {
          order_mode: 'market',
          reservation_price: 115,
          arrival_sequence: 2,
        }),
        order('s', 'sell', 99, { arrival_sequence: 1 }),
      ],
      100,
    ).price,
    9900,
  );
});
test('market buy protection caps stop unaffordable executions', () => {
  assert.equal(
    findMatch(
      [
        order('b', 'buy', null, {
          order_mode: 'market',
          reservation_price: 115,
          arrival_sequence: 2,
        }),
        order('s', 'sell', 116, { arrival_sequence: 1 }),
      ],
      116,
    ),
    null,
  );
});
test('partially filled orders only match remaining shares', () => {
  assert.equal(
    findMatch([order('b', 'buy', 100, { filled_quantity: 8 }), order('s', 'sell', 100)], 100)
      .quantity,
    2,
  );
});
test('fill accounting accumulates value across execution prices', () => {
  const b = order('b', 'buy', 120);
  const first = fill(b, 4, 10000);
  Object.assign(b, first);
  const final = fill(b, 6, 11000);
  assert.equal(final.total_value, '1060.00');
  assert.equal(final.average_price, '106.00');
  assert.equal(final.status, 'completed');
});
test('overfills are rejected', () => assert.throws(() => fill(order('b', 'buy', 100), 11, 10000)));
test('weighted holdings are immutable and cannot go negative', () => {
  const original = [{ symbol: 'NOVA', quantity: 10, average_cost: '100.00' }];
  const next = updateHolding(original, 'NOVA', 10, 12000);
  assert.equal(next[0].average_cost, '110.00');
  assert.equal(original[0].quantity, 10);
  assert.throws(() => updateHolding(original, 'NOVA', -11, 10000));
  assert.deepEqual(updateHolding(original, 'NOVA', -10, 10000), []);
});
test('validation rejects negative, fractional, and excessive order quantities', () => {
  for (const quantity of [-1, 0, 1.5, 100001])
    assert.throws(() =>
      parse(orderSchema, {
        stock_symbol: 'NOVA',
        quantity,
        order_type: 'buy',
        order_mode: 'market',
      }),
    );
});
test('limit prices require a positive two-decimal amount', () => {
  for (const price of [undefined, -10, 0, 1.001])
    assert.throws(() =>
      parse(orderSchema, {
        stock_symbol: 'NOVA',
        quantity: 1,
        order_type: 'buy',
        order_mode: 'limit',
        price,
      }),
    );
});
test('client supplied roles are stripped by registration validation', () => {
  const data = parse(signupSchema, {
    email: 'test@example.com',
    username: 'tester',
    password: 'Password123',
    full_name: 'Test User',
    phone_number: '9000000000',
    addressLine1: 'Test address',
    streetName: 'Street',
    zip: '123456',
    city: 'City',
    state: 'State',
    country: 'India',
    pan_number: 'ABCDE1234F',
    role: 'admin',
  });
  assert.equal(data.role, undefined);
});
test('paise arithmetic avoids fractional currency drift', () =>
  assert.equal(paise(0.1) + paise(0.2), paise(0.3)));
test('registration rejects passwords that exceed bcrypt UTF-8 byte limits', () => {
  assert.equal(signupSchema.shape.password.safeParse('😀'.repeat(20)).success, false);
  assert.equal(signupSchema.shape.password.safeParse('StrongPass123!').success, true);
});
test('tie timestamps use exchange sequence for price and FIFO', () => {
  const first = order('z', 'sell', 100, { arrival_sequence: '1' });
  const later = order('a', 'sell', 100, { arrival_sequence: '2' });
  const match = findMatch([later, order('b', 'buy', 110, { arrival_sequence: '3' }), first]);
  assert.equal(match.sell, first);
  assert.equal(match.price, 10000);
});
test('protected market sell receives the best available bid', () => {
  const m = order('s', 'sell', null, {
    order_mode: 'market',
    reservation_price: 85,
    arrival_sequence: 3,
  });
  assert.equal(
    findMatch([
      order('a', 'buy', 90, { arrival_sequence: 1 }),
      order('b', 'buy', 98, { arrival_sequence: 2 }),
      m,
    ]).price,
    9800,
  );
});
test('fractional cost allocation carries all residual paise to the last sale', () => {
  const { allocation } = require('../domain/trading');
  let h = updateHolding([], 'X', 1, 10000);
  h = updateHolding(h, 'X', 2, 10001);
  assert.equal(30300 - allocation(h[0], 3), 298);
  const first = allocation(h[0], 1);
  h = updateHolding(h, 'X', -1, 10100);
  assert.equal(first + allocation(h[0], 2), 30002);
});
test('seeded partial-sale sequences conserve exact cost and shares', () => {
  const { allocation } = require('../domain/trading');
  let seed = 42;
  function random(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return 1 + (seed % n);
  }
  for (let trial = 0; trial < 1000; trial++) {
    let cost = 0,
      qty = 0,
      h = [];
    for (let i = 0; i < 10; i++) {
      const n = random(30),
        p = random(100000);
      cost += n * p;
      qty += n;
      h = updateHolding(h, 'X', n, p);
    }
    while (qty) {
      const n = random(qty);
      cost -= allocation(h[0], n);
      qty -= n;
      h = updateHolding(h, 'X', -n, 0);
      assert.equal(h[0]?.quantity ?? 0, qty);
      assert.equal(h[0]?.total_cost_paise ?? 0, cost);
    }
    assert.equal(cost, 0);
  }
});
test('a single FOK may cross the batch boundary but cannot partially settle', () => {
  const { plan } = require('../domain/trading');
  const asks = Array.from({ length: 101 }, (_, i) =>
    order(String(i), 'sell', 99, { arrival_sequence: i, quantity: 1 }),
  );
  const b = order('b', 'buy', 100, { time_in_force: 'FOK', quantity: 101, arrival_sequence: 102 });
  assert.equal(plan([...asks, b], paise).length, 101);
  assert.equal(plan([...asks.slice(1), b], paise)[0].cancel, b);
});
test('a failing symbol cannot stop the remaining recovery batch', async () => {
  const seen = [];
  const { recover } = require('../services/recovery');
  await recover(
    { query: async () => [[{ symbol: 'broken' }, { symbol: 'healthy' }, { symbol: 'healthy' }]] },
    async (symbol) => {
      if (symbol === 'broken') throw Error('simulated failure');
      seen.push(symbol);
    },
  );
  assert.deepEqual(seen, ['healthy']);
});
