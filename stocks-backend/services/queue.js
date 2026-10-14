const { Queue } = require('bullmq');
const Redis = require('ioredis');
// API queue writes fail promptly during Redis outages; PostgreSQL recovery sweeps still deliver orders.
const connection = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
});
connection.on('error', (err) =>
  console.error(JSON.stringify({ event: 'queue_connection_error', message: err.message })),
);
const queue = new Queue('matching', { connection });
queue.on('error', (err) =>
  console.error(JSON.stringify({ event: 'queue_error', message: err.message })),
);
async function enqueueSymbol(symbol) {
  try {
    if (connection.status !== 'ready')
      throw new Error(
        'Redis queue is unavailable; recovery sweep will process the persisted order',
      );
    await queue.add(
      'match',
      { symbol },
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 500 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'matching_enqueue_failed',
        symbol,
        message: err.message,
      }),
    );
  }
}
module.exports = { queue, connection, enqueueSymbol };
