require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
const { Worker } = require('bullmq');
const { Op } = require('sequelize');
const db = require('../services/db');
const redis = require('../services/redis');
const { matchSymbol, active } = require('../services/tradingService');
let worker;
let timer;
let sweeping = false;
async function sweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    const rows = await db.Order.findAll({
      attributes: ['stock_symbol'],
      group: ['stock_symbol'],
      where: { status: { [Op.in]: active } },
    });
    for (const row of rows) await matchSymbol(row.stock_symbol);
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
  timer = setInterval(sweep, 3000);
  await sweep();
  console.log(JSON.stringify({ event: 'matching_worker_ready' }));
}
async function stop() {
  clearInterval(timer);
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
