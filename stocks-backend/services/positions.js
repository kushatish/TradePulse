const { sequelize } = require('./db');
async function positions(ids, symbol, transaction) {
  const [rows] = await sequelize.query(
    'SELECT user_id,symbol,quantity,total_cost_paise FROM holdings WHERE user_id IN (:ids) AND symbol=:symbol FOR UPDATE',
    { replacements: { ids, symbol }, transaction },
  );
  return new Map(
    rows.map((h) => [h.user_id, { ...h, total_cost_paise: Number(h.total_cost_paise) }]),
  );
}
async function savePosition(id, symbol, h, transaction) {
  const sql = h
    ? 'INSERT INTO holdings(user_id,symbol,quantity,total_cost_paise) VALUES(:id,:symbol,:qty,:cost) ON CONFLICT(user_id,symbol) DO UPDATE SET quantity=excluded.quantity,total_cost_paise=excluded.total_cost_paise'
    : 'DELETE FROM holdings WHERE user_id=:id AND symbol=:symbol';
  await sequelize.query(sql, {
    transaction,
    replacements: { id, symbol, qty: h?.quantity ?? 0, cost: h?.total_cost_paise ?? 0 },
  });
}
module.exports = { positions, savePosition };
