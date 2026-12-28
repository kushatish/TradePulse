const db = require('./db');
const { synthetic, close } = require('./accounts');
const { placeOrder, cancelOrder, matchSymbol, active } = require('./tradingService');
const { Op } = require('sequelize');
const symbols = ['NOVA', 'ATLAS', 'VERDE', 'ORBIT', 'HELIX', 'AURUM'];
async function trader(name) {
  const email = name + '@tradepulse.demo';
  return db.sequelize.transaction(async (transaction) => {
    const [u] = await db.User.findOrCreate({
      where: { email },
      defaults: {
        ...synthetic(name),
        email,
        owned_stocks: symbols.map((symbol) => ({ symbol, quantity: 5000, average_cost: '100.00' })),
      },
      transaction,
    });
    await db.DematAccount.findOrCreate({
      where: { user_id: u.id },
      defaults: { balance: 10000000 },
      transaction,
    });
    return u.id;
  });
}
async function tick() {
  if (process.env.DEMO_MODE !== 'true' || process.env.SIMULATE !== 'true') return;
  const bucket = Math.floor(Date.now() / 60000);
  const makers = await Promise.all(['sim_bid', 'sim_ask'].map(trader));
  if (bucket % 2) makers.reverse();
  const stocks = await db.Stock.findAll({ where: { stock_symbol: symbols, exchange: 'SIM' } });
  for (const stock of stocks) {
    const symbol = stock.stock_symbol;
    // Idempotent minute keys prevent duplicate orders across overlapping worker releases.
    const key = 'sim-' + symbol + '-' + bucket;
    const stale = await db.Order.findAll({
      where: {
        user: makers,
        stock_symbol: symbol,
        status: active,
        created_at: { [Op.lt]: new Date(bucket * 60000) },
      },
    });
    for (const order of stale)
      await cancelOrder(order.user, order.order_id).catch((err) => {
        if (err.statusCode !== 409) throw err;
      });
    const mid = Math.round(Number(stock.current_price) * 100);
    const jump = Math.max(1, Math.round(mid * 0.001));
    const sign = Math.sin(bucket * 41 + symbol.charCodeAt(0)) > 0 ? 1 : -1;
    const quote = async (side, price, qty, tag, mode = 'limit') =>
      placeOrder(
        makers[side === 'buy' ? 0 : 1],
        {
          order_type: side,
          order_mode: mode,
          quantity: qty,
          stock_symbol: symbol,
          price: mode === 'limit' ? Math.max(1, price) / 100 : null,
        },
        key + tag,
      );
    await quote('sell', mid + jump, 20, 'ask');
    await quote('buy', mid - jump, 20, 'bid');
    // Take one share from a different virtual participant.
    await placeOrder(
      makers[sign > 0 ? 0 : 1],
      {
        order_type: sign > 0 ? 'buy' : 'sell',
        order_mode: 'market',
        stock_symbol: symbol,
        price: null,
        quantity: 1,
      },
      key + 'tick',
    );
    await matchSymbol(symbol);
  }
}
async function maintenance() {
  await db.sequelize.query(
    "DELETE FROM sessions WHERE expires<=now(); DELETE FROM valuations WHERE sampled<now()-interval '30 days'",
  );
  for (const u of await db.User.findAll({
    where: { guest_until: { [Op.lt]: new Date() } },
    limit: 100,
  }))
    await close(u);
  await db.sequelize
    .query(`INSERT INTO valuations SELECT w.user_id,date_trunc('minute',now()),w.balance+w.reserved_balance+coalesce(sum(h.quantity*s.current_price),0)
 FROM "DematAccounts" w JOIN "Users" u ON u.id=w.user_id LEFT JOIN holdings h ON h.user_id=w.user_id LEFT JOIN "Stocks" s ON s.stock_symbol=h.symbol
 WHERE u.account_status='active' AND EXISTS(SELECT 1 FROM sessions WHERE owner=u.id AND expires>now())
 GROUP BY w.user_id,w.balance,w.reserved_balance ON CONFLICT DO NOTHING`);
}
function start() {
  let running = false,
    n = 0;
  async function step() {
    if (running) return;
    running = true;
    try {
      if (n++ % 15 === 0) {
        const issues = await require('../scripts/reconcile')(db.sequelize);
        await db.sequelize.query(
          'INSERT INTO reconciliation_status VALUES(true,now(),:errors) ON CONFLICT(singleton) DO UPDATE SET checked_at=excluded.checked_at,errors=excluded.errors',
          { replacements: { errors: issues.length } },
        );
        if (issues.length)
          console.error(JSON.stringify({ event: 'reconciliation_failed', count: issues.length }));
      }
      await maintenance();
      await tick();
    } catch (err) {
      console.error(JSON.stringify({ event: 'maintenance_error', message: err.message }));
    } finally {
      running = false;
    }
  }
  step();
  return setInterval(step, 60000);
}
module.exports = { start, tick, maintenance };
