// Run only against the disposable database. Use real transactions without HTTP or Redis latency.
const assert = require('node:assert/strict');
if (!new URL(process.env.DATABASE_URL).pathname.endsWith('_test'))
  throw Error('Requires disposable _test DB');
require.cache[require.resolve('../services/queue')] = {
  exports: { enqueueSymbol: async () => {} },
};
require.cache[require.resolve('../services/redis')] = { exports: { status: 'offline' } };
const db = require('../services/db');
const { placeOrder, matchSymbol } = require('../services/tradingService');
const { synthetic } = require('../services/accounts');
async function run() {
  const symbol = 'QAONLY';
  await db.Stock.create({
    stock_symbol: symbol,
    company_name: 'Local QA',
    company_description: 'Disposable test',
    exchange: 'TEST',
    current_price: 100,
    opening_price: 100,
    closing_price: 100,
    day_low: 100,
    day_high: 100,
  });
  const count = Number(process.env.PAIRS || 100);
  async function trader(side) {
    const u = await db.User.create({
      ...synthetic(),
      owned_stocks: side === 'sell' ? [{ symbol, quantity: count, average_cost: 100 }] : [],
    });
    await db.DematAccount.create({ user_id: u.id, balance: 100 * count });
    return u.id;
  }
  const users = { buy: await trader('buy'), sell: await trader('sell') };
  const latencies = [];
  const start = performance.now();
  for (let i = 0; i < count; i += 10) {
    const jobs = [];
    for (let j = i; j < Math.min(count, i + 10); j++)
      for (const side of ['buy', 'sell']) {
        const t = performance.now();
        jobs.push(
          placeOrder(
            users[side],
            {
              stock_symbol: symbol,
              quantity: 1,
              price: 100,
              order_type: side,
              order_mode: 'limit',
            },
            'bench-order-' + side + j,
          ).then(() => latencies.push(performance.now() - t)),
        );
      }
    await Promise.all(jobs);
    await matchSymbol(symbol);
  }
  const elapsed = (performance.now() - start) / 1000;
  assert.equal(await db.Transaction.count({ where: { stock_symbol: symbol } }), count);
  assert.deepEqual(await require('./reconcile')(db.sequelize), []);
  latencies.sort((a, b) => a - b);
  console.log({
    count,
    elapsed,
    fillsPerSecond: count / elapsed,
    placementMs: [0.5, 0.95, 0.99].map((q) => latencies[Math.ceil(q * latencies.length) - 1]),
  });
}
run().finally(() => db.sequelize.close());
