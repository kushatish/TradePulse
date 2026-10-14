// Explicitly targets a running seeded demo; consumes three virtual shares of the resting NOVA ask.
const assert = require('node:assert/strict');
const base = process.env.SMOKE_BASE_URL || 'http://localhost:8000/api/v1';
const password = process.env.DEMO_PASSWORD || 'DemoTrade123!';
async function api(path, { token, method = 'GET', body, key } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    signal: AbortSignal.timeout(10000),
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`${path}: ${data.message}`);
  return data;
}
async function main() {
  if (process.env.SMOKE_ALLOW_DEMO !== 'true')
    throw new Error('Set SMOKE_ALLOW_DEMO=true to run against a disposable seeded demo');
  const buyer = (
    await api('/user/login', {
      method: 'POST',
      body: { email: 'buyer@tradepulse.demo', password },
    })
  ).user;
  const seller = (
    await api('/user/login', {
      method: 'POST',
      body: { email: 'seller@tradepulse.demo', password },
    })
  ).user;
  const bw = await api('/payment', { token: buyer.token }),
    sw = await api('/payment', { token: seller.token });
  assert.equal(bw.demo, true, 'Smoke test requires DEMO_MODE');
  const total = Math.round(
    (bw.balance + bw.reservedBalance + sw.balance + sw.reservedBalance) * 100,
  );
  const book = await api('/stock/NOVA/book');
  const ask = book.asks.find((a) => a.quantity >= 3);
  assert.ok(ask, 'Seed needs at least three resting NOVA shares');
  const controller = new AbortController();
  const stream = await fetch(`${base}/stock/NOVA/events`, {
    signal: controller.signal,
  });
  assert.equal(stream.status, 200);
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const eventPromise = (async () => {
    while (true) {
      const part = await reader.read();
      if (part.done) throw new Error('SSE stream closed');
      buffer += decoder.decode(part.value);
      const line = buffer.split('\n').find((l) => l.startsWith('data: '));
      if (line) return JSON.parse(line.slice(6));
    }
  })();
  let eventDeadline;
  try {
    const body = {
      stock_symbol: 'NOVA',
      order_type: 'buy',
      order_mode: 'limit',
      quantity: 3,
      price: ask.price,
    };
    const key = crypto.randomUUID();
    const { order } = await api('/order/place-order', {
      token: buyer.token,
      method: 'POST',
      body,
      key,
    });
    const replay = await api('/order/place-order', {
      token: buyer.token,
      method: 'POST',
      body,
      key,
    });
    assert.equal(order.order_id, replay.order.order_id);
    const event = await Promise.race([
      eventPromise,
      new Promise((_, reject) => {
        eventDeadline = setTimeout(() => reject(new Error('SSE delivery timed out')), 10000);
      }),
    ]);
    assert.equal(event.stock, 'NOVA');
    assert.equal(event.quantity, 3);
    let filled;
    for (let i = 0; i < 50; i++) {
      const data = await api('/order/completed', { token: buyer.token });
      filled = data.data.find((o) => o.order_id === order.order_id);
      if (filled) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(filled, 'Worker should settle order');
    assert.equal(filled.filled_quantity, 3);
    const bw2 = await api('/payment', { token: buyer.token }),
      sw2 = await api('/payment', { token: seller.token });
    assert.equal(
      Math.round((bw2.balance + bw2.reservedBalance + sw2.balance + sw2.reservedBalance) * 100),
      total,
      'Total cash conserved',
    );
    const pending = await api('/order/place-order', {
      token: buyer.token,
      method: 'POST',
      body: { ...body, quantity: 1, price: 1 },
      key: crypto.randomUUID(),
    });
    await api(`/order/${pending.order.order_id}/cancel`, {
      token: buyer.token,
      method: 'POST',
    });
    const bw3 = await api('/payment', { token: buyer.token });
    assert.equal(bw3.balance, bw2.balance);
    assert.equal(bw3.reservedBalance, bw2.reservedBalance);
    console.log(
      JSON.stringify(
        {
          status: 'passed',
          checks: [
            'real BullMQ settlement',
            'SSE delivery',
            'idempotent submission',
            'cash conservation',
            'reservation release',
          ],
          orderId: order.order_id,
        },
        null,
        2,
      ),
    );
  } finally {
    clearTimeout(eventDeadline);
    controller.abort();
    await reader.cancel().catch(() => {});
    await eventPromise.catch(() => {});
  }
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
