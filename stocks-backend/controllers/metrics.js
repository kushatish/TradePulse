const { timingSafeEqual } = require('node:crypto');
const { sequelize } = require('../services/db');
module.exports = async (req, res) => {
  const key = process.env.METRICS_TOKEN;
  if (!key || key.length < 32) return res.sendStatus(404);
  const actual = Buffer.from(req.get('Authorization') || '');
  const expected = Buffer.from('Bearer ' + key);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return res.sendStatus(403);
  const [[row]] = await sequelize.query(`SELECT count(*) AS outstanding,
 count(*) FILTER(WHERE attempts>1) AS retrying,
 coalesce(extract(epoch FROM now()-min(created_at)),0) AS oldest_seconds,
 (SELECT count(*) FROM "Transactions" WHERE created_at>now()-interval '1 minute') AS fills_minute,
 (SELECT count(*) FROM "Orders" WHERE created_at>now()-interval '1 minute') AS orders_minute,
 (SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock') AS lock_waiters
 FROM matching_outbox`);
  res.type('text/plain').send(
    Object.entries({ ...row, api_rss_bytes: process.memoryUsage().rss })
      .map(([key, value]) => 'tradepulse_' + key + ' ' + value + '\n')
      .join(''),
  );
};
