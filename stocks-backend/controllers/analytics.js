const { sequelize } = require('../services/db');
const wrap = require('../utils/catchasync');
exports.analytics = wrap(async (req, res) => {
  const query = async (sql) =>
    (await sequelize.query(sql, { replacements: { id: req.user.id } }))[0];
  const equity = await query(
    'SELECT sampled,equity FROM valuations WHERE owner=:id ORDER BY sampled DESC LIMIT 288',
  );
  const journal = await query(
    'SELECT posted_at,available,reserved,source FROM journal WHERE user_id=:id ORDER BY id DESC LIMIT 30',
  );
  const leaders = await query(
    `SELECT left(u.username,13) name,sum(t.realized_pl) profit FROM "Transactions" t JOIN "Users" u ON t.sell_user_id=u.id WHERE u.guest_until>now() GROUP BY u.id ORDER BY profit DESC LIMIT 5`,
  );
  const [stats] = await query(
    `SELECT count(*) sales,count(*) FILTER(WHERE realized_pl>0) wins, sum(total_value-sell_fee) proceeds FROM "Transactions" WHERE sell_user_id=:id`,
  );
  res.json({ equity: equity.reverse(), journal, leaders, stats });
});
