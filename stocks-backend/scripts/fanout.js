// Disposable localhost only. Model ten client networks, each below the API quota.
const http = require('node:http');
const Redis = require('ioredis');
const { randomUUID } = require('node:crypto');
const redis = new Redis('redis://127.0.0.1:6385');
const marker = randomUUID();
const sockets = [];
const received = new Set();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
const expiry = setTimeout(() => process.exit(1), 90000);
async function main() {
  for (let batch = 0; batch < 20; batch++) {
    await Promise.all(
      Array.from(
        { length: 100 },
        (_, i) =>
          new Promise((resolve, reject) => {
            const request = http.get(
              {
                hostname: '127.0.0.1',
                port: 8000,
                path: '/api/v1/stock/NOVA/events',
                localAddress: '127.0.0.' + (2 + (batch % 10)),
                agent: false,
              },
              (res) => {
                if (res.statusCode !== 200) return reject(Error(String(res.statusCode)));
                let buffer = '';
                res.setEncoding('utf8').on('data', (chunk) => {
                  buffer += chunk;
                  if (buffer.includes(': connected')) resolve();
                  if (buffer.includes(marker)) received.add(request);
                });
              },
            );
            sockets.push(request);
            request.on('error', reject);
          }),
      ),
    );
  }
  await wait(500);
  const sent = Date.now();
  const subscribers = await redis.publish(
    'stock:NOVA',
    JSON.stringify({ stock: 'NOVA', marker, price: 100 }),
  );
  while (received.size < sockets.length && Date.now() - sent < 10000) await wait(10);
  console.log({
    connections: sockets.length,
    setupMs: sent - started,
    subscribers,
    received: received.size,
    deliveryMs: Date.now() - sent,
  });
  if (received.size !== sockets.length || subscribers !== 1) process.exitCode = 1;
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const s of sockets) s.destroy();
    redis.disconnect();
    clearTimeout(expiry);
  });
