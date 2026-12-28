require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
const db = require('../services/db');
async function migrate() {
  await db.sequelize.transaction(async (transaction) => {
    await db.sequelize.query("SELECT pg_advisory_xact_lock(hashtext('tradepulse:migrations'))", {
      transaction,
    });
    await db.sequelize.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())',
      { transaction },
    );
    const [rows] = await db.sequelize.query(
      "SELECT version FROM schema_migrations WHERE version='001_transactional_exchange'",
      { transaction },
    );
    if (!rows.length) {
      const [legacy] = await db.sequelize.query(`SELECT to_regclass('public."Orders"') AS orders`, {
        transaction,
      });
      if (legacy[0].orders)
        throw new Error(
          'Existing legacy schema detected. Back up the database and use a fresh tradepulse database; automatic destructive migration is disabled. See docs/ARCHITECTURE.md.',
        );
      await db.sequelize.sync({ transaction });
      // Defense in depth: these checks also protect writes outside the API.
      await db.sequelize.query(
        `ALTER TABLE "DematAccounts" ADD CONSTRAINT wallet_nonnegative CHECK (balance >= 0 AND reserved_balance >= 0);
      ALTER TABLE "Orders" ADD CONSTRAINT order_quantities CHECK (quantity > 0 AND filled_quantity >= 0 AND filled_quantity <= quantity AND reserved_value >= 0 AND reservation_price > 0);
      ALTER TABLE "Transactions" ADD CONSTRAINT execution_positive CHECK (quantity > 0 AND price > 0 AND total_value > 0);
      ALTER TABLE "Payments" ADD CONSTRAINT payment_positive CHECK (amount > 0);
      INSERT INTO schema_migrations(version) VALUES ('001_transactional_exchange')`,
        { transaction },
      );
    }
    const [applied] = await db.sequelize.query(
      "SELECT version FROM schema_migrations WHERE version='002_order_book'",
      { transaction },
    );
    if (!applied.length)
      await db.sequelize.query(
        require('node:fs').readFileSync(
          require('node:path').join(__dirname, 'exchange.sql'),
          'utf8',
        ),
        { transaction },
      );
    const [v3] = await db.sequelize.query(
      "SELECT 1 FROM schema_migrations WHERE version='003_demo'",
      { transaction },
    );
    if (!v3.length)
      await db.sequelize.query(
        require('fs').readFileSync(require('path').join(__dirname, '003.sql'), 'utf8'),
        { transaction },
      );
    await db.sequelize.query(
      `ALTER TABLE "Orders" ADD COLUMN IF NOT EXISTS fee_bps smallint NOT NULL DEFAULT 0;
 ALTER TABLE "Transactions" ADD COLUMN IF NOT EXISTS buy_fee numeric(18,2) NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS sell_fee numeric(18,2) NOT NULL DEFAULT 0;
 CREATE TABLE IF NOT EXISTS reconciliation_status (singleton boolean PRIMARY KEY CHECK(singleton), checked_at timestamptz NOT NULL, errors integer NOT NULL);
 INSERT INTO schema_migrations(version) VALUES ('004_fees') ON CONFLICT DO NOTHING`,
      { transaction },
    );
  });
  console.log('Schema migration complete');
}
if (require.main === module)
  migrate()
    .then(() => db.sequelize.close())
    .catch(async (err) => {
      console.error(err.message);
      await db.sequelize.close();
      process.exitCode = 1;
    });
module.exports = migrate;
