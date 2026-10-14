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
        }),
        order('s', 'sell', 99),
      ],
      100,
    ).price,
    10000,
  );
});
test('market buy protection caps stop unaffordable executions', () => {
  assert.equal(
    findMatch(
      [
        order('b', 'buy', null, {
          order_mode: 'market',
          reservation_price: 115,
        }),
        order('s', 'sell', null, { order_mode: 'market' }),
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
