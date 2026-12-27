const { plan, paise } = require('../domain/trading');
const { cpus } = require('node:os');
console.log(
  JSON.stringify({ node: process.version, cpu: cpus()[0].model, scope: 'in-memory planning only' }),
);
for (const count of [1000, 10000, 100000]) {
  const orders = Array.from({ length: count }, (_, i) => ({
    order_id: String(i),
    arrival_sequence: i,
    user: i % 100,
    quantity: 1,
    filled_quantity: 0,
    order_type: i % 2 ? 'buy' : 'sell',
    order_mode: 'limit',
    price: i % 2 ? 90 - (i % 15) : 101 + (i % 15),
  }));
  orders.push({
    order_id: 'sweep',
    arrival_sequence: count,
    user: 101,
    quantity: 100,
    filled_quantity: 0,
    order_type: 'buy',
    order_mode: 'limit',
    price: 120,
  });
  const samples = [];
  for (let i = 0; i < 33; i++) {
    const start = performance.now();
    if (plan(orders, paise).length !== 100) throw Error('Unexpected fill count');
    if (i >= 3) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      count,
      fills: 100,
      samples: samples.length,
      p50ms: samples[14],
      p95ms: samples[28],
      p99ms: samples[29],
      rss: process.memoryUsage().rss,
    }),
  );
}
