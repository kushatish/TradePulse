// Read-only HTTP benchmark against your running demo; outputs measured results, never estimated claims.
const { performance } = require('node:perf_hooks');
const base = process.env.BENCH_BASE_URL || 'http://localhost:8000';
const requests = Number(process.env.BENCH_REQUESTS || 100);
const concurrency = Number(process.env.BENCH_CONCURRENCY || 5);
if (
  !Number.isInteger(requests) ||
  requests < 1 ||
  requests > 250 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1 ||
  concurrency > 20
)
  throw new Error('Use 1–250 requests and 1–20 concurrency');
async function main() {
  const latency = [];
  let index = 0,
    failures = 0;
  const started = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (index++ < requests) {
        const start = performance.now();
        try {
          const response = await fetch(`${base}/api/v1/stock`, {
            signal: AbortSignal.timeout(10000),
          });
          await response.text();
          if (!response.ok) failures++;
        } catch {
          failures++;
        }
        latency.push(performance.now() - start);
      }
    }),
  );
  const elapsed = performance.now() - started;
  latency.sort((a, b) => a - b);
  const percentile = (p) =>
    Number(latency[Math.max(0, Math.ceil(latency.length * p) - 1)].toFixed(2));
  console.log(
    JSON.stringify(
      {
        endpoint: '/api/v1/stock',
        requests,
        concurrency,
        failures,
        elapsedMs: Number(elapsed.toFixed(2)),
        requestsPerSecond: Number((requests / (elapsed / 1000)).toFixed(2)),
        latencyMs: {
          p50: percentile(0.5),
          p95: percentile(0.95),
          p99: percentile(0.99),
        },
      },
      null,
      2,
    ),
  );
  if (failures) process.exitCode = 1;
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
