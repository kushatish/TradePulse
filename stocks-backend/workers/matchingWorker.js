require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
const { Worker } = require('bullmq');
const { recover } = require('../services/recovery');
const db = require('../services/db');
const redis = require('../services/redis');
const { matchSymbol } = require('../services/tradingService');
let worker, maintenance;
let timer;
let sweeping = false;
async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    await recover(db.sequelize, matchSymbol);
  } catch (err) {
    console.error(JSON.stringify({ event: 'recovery_sweep_failed', message: err.message }));
  } finally {
    sweeping = false;
  }
}
async function main() {
  await db.sequelize.authenticate();
  worker = new Worker('matching', (job) => matchSymbol(job.data.symbol), {
    connection: redis,
    concurrency: 4,
  });
  worker.on('failed', (job, err) =>
    console.error(
      JSON.stringify({
        event: 'matching_failed',
        job: job?.id,
        message: err.message,
      }),
    ),
  );
  timer = setInterval(sweep, 1000);
  await sweep();
  maintenance = require('../services/simulation').start();
  console.log(JSON.stringify({ event: 'matching_worker_ready' }));
}
async function stop() {
  clearInterval(timer);
  clearInterval(maintenance);
  if (worker) await worker.close();
  while (sweeping) await new Promise((resolve) => setTimeout(resolve, 50));
  await require('../services/queue').queue.close();
  await require('../services/queue').connection.quit();
  await redis.quit();
  await db.sequelize.close();
}
process.once('SIGTERM', () => stop().then(() => process.exit(0)));
process.once('SIGINT', () => stop().then(() => process.exit(0)));
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
