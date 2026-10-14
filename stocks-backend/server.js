require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
  throw new Error('Set JWT_SECRET to at least 32 characters');
if (
  process.env.NODE_ENV === 'production' &&
  process.env.DEMO_MODE === 'true' &&
  process.env.ALLOW_PUBLIC_DEMO !== 'true'
) {
  throw new Error('Public demo funding requires ALLOW_PUBLIC_DEMO=true');
}
const db = require('./services/db');
let server;
async function start() {
  await db.sequelize.authenticate();
  server = require('./app').listen(Number(process.env.PORT || 8000), '0.0.0.0', () =>
    console.log(
      JSON.stringify({
        event: 'api_ready',
        port: Number(process.env.PORT || 8000),
      }),
    ),
  );
}
async function stop() {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await require('./services/queue').queue.close();
  await require('./services/queue').connection.quit();
  await require('./services/redis').quit();
  await db.sequelize.close();
}
process.once('SIGTERM', () => stop().then(() => process.exit(0)));
process.once('SIGINT', () => stop().then(() => process.exit(0)));
start().catch((err) => {
  console.error(err);
  process.exit(1);
});
