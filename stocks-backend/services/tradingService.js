const posting = require('./posting');
function trailing(peak, pct) {
  return rupees(Math.max(1, Math.floor((peak * (10000 - paise(pct))) / 10000)));
}
const { Op } = require('sequelize');
const db = require('./db');
const AppError = require('../utils/Apperror');
const { paise, rupees, remaining } = require('../domain/trading');
const { positions } = require('./positions');
const { enqueueSymbol } = require('./queue');
const active = ['pending', 'partially_filled'];
async function lockSymbol(symbol, transaction) {
  await db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:symbol))', {
    replacements: { symbol },
    transaction,
  });
}
async function placeOrder(userId, input, idempotencyKey) {
  const tif = input.time_in_force ?? (input.order_mode === 'market' ? 'IOC' : 'GTC');
  const order = await db.sequelize.transaction(async (transaction) => {
    await lockSymbol(input.stock_symbol, transaction);
    // Serialize reservations across symbols for one user.
    const user = await db.User.findByPk(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!user || user.account_status !== 'active') throw new AppError('Account closed', 403);
    const previous = await db.Order.findOne({
      where: { user: userId, idempotency_key: idempotencyKey },
      transaction,
    });
    if (previous) {
      const same =
        previous.stock_symbol === input.stock_symbol &&
        previous.quantity === input.quantity &&
        previous.time_in_force === tif &&
        Number(previous.trail_percent) === Number(input.trail_percent ?? 0) &&
        (input.trail_percent || Number(previous.stop_price) === Number(input.stop_price ?? 0)) &&
        previous.order_type === input.order_type &&
        previous.order_mode === input.order_mode &&
        (input.order_mode === 'market' || paise(previous.price) === paise(input.price));
      if (!same) throw new AppError('Idempotency key already used for a different order', 409);
      return previous;
    }
    const stock = await db.Stock.findOne({
      where: { stock_symbol: input.stock_symbol },
      transaction,
    });
    if (!stock) throw new AppError('Stock not found', 404);
    const account = await db.DematAccount.findOne({
      where: { user_id: userId },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!account || !user) throw new AppError('Account not found', 404);
    const reservationPrice =
      input.order_mode === 'limit'
        ? paise(input.price)
        : input.order_type === 'buy'
          ? Math.ceil((paise(stock.current_price) * 115) / 100)
          : Math.max(1, Math.ceil((paise(stock.current_price) * 85) / 100));
    const id = require('node:crypto').randomUUID();
    if (user.guest_until && input.order_type === 'buy') {
      const [[risk]] = await db.sequelize.query(
        `SELECT COALESCE((SELECT quantity FROM holdings WHERE user_id=:userId AND symbol=:symbol),0)+COALESCE(sum(quantity-filled_quantity),0) qty FROM "Orders" WHERE "user"=:userId AND stock_symbol=:symbol AND order_type='buy' AND status IN ('pending','partially_filled')`,
        { transaction, replacements: { userId, symbol: input.stock_symbol } },
      );
      if (Number(risk.qty) + input.quantity > 250)
        throw new AppError('Guest limit is 250 shares per instrument including open buys.', 400);
    }
    if (input.trail_percent) {
      input = {
        ...input,
        trail_peak: stock.current_price,
        stop_price: trailing(paise(stock.current_price), input.trail_percent),
      };
    }
    await posting(transaction, 'reserve:' + id);
    const { fee, rate } = require('../domain/fees');
    const feeBps = rate();
    let reserved = 0;
    if (input.order_type === 'buy') {
      reserved = (reservationPrice + fee(reservationPrice, feeBps)) * input.quantity;
      if (paise(account.balance) < reserved)
        throw new AppError(
          'Insufficient available funds (market buys reserve a 15% price buffer)',
          400,
        );
      await account.update(
        {
          balance: rupees(paise(account.balance) - reserved),
          reserved_balance: rupees(paise(account.reserved_balance) + reserved),
        },
        { transaction },
      );
    } else {
      const pending = await db.Order.findAll({
        where: {
          user: userId,
          stock_symbol: input.stock_symbol,
          order_type: 'sell',
          status: { [Op.in]: active },
        },
        transaction,
      });
      const held =
        (await positions([userId], input.stock_symbol, transaction)).get(userId)?.quantity || 0;
      const reservedShares = pending.reduce((sum, o) => sum + remaining(o), 0);
      if (held - reservedShares < input.quantity)
        throw new AppError('Insufficient available shares', 400);
    }
    return db.Order.create(
      {
        ...input,
        order_id: id,
        fee_bps: feeBps,
        time_in_force: tif,
        user: userId,
        price: input.order_mode === 'limit' ? input.price : null,
        total_value: 0,
        reserved_value: rupees(reserved),
        reservation_price: rupees(reservationPrice),
        idempotency_key: idempotencyKey,
      },
      { transaction },
    );
  });
  await enqueueSymbol(order.stock_symbol);
  return order;
}
async function cancelOrder(userId, orderId) {
  const existing = await db.Order.findOne({
    where: { order_id: orderId, user: userId },
  });
  if (!existing) throw new AppError('Order not found', 404);
  return db.sequelize.transaction(async (transaction) => {
    await lockSymbol(existing.stock_symbol, transaction);
    await db.User.findByPk(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const order = await db.Order.findByPk(orderId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (order.status === 'cancelled') return order;
    if (!active.includes(order.status))
      throw new AppError('Completed orders cannot be cancelled', 409);
    await posting(transaction, 'cancel:' + orderId);
    if (order.order_type === 'buy') {
      const account = await db.DematAccount.findOne({
        where: { user_id: userId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      await account.update(
        {
          balance: rupees(paise(account.balance) + paise(order.reserved_value)),
          reserved_balance: rupees(paise(account.reserved_balance) - paise(order.reserved_value)),
        },
        { transaction },
      );
    }
    return order.update(
      { status: 'cancelled', reserved_value: 0, execution_time: new Date() },
      { transaction },
    );
  });
}
async function matchSymbol(symbol) {
  // Bound each batch to avoid monopolizing the worker; the next sweep resumes the book.
  const updates = await db.sequelize.transaction(async (transaction) => {
    await lockSymbol(symbol, transaction);
    // A rollback restores the durable request. New wakeups created below survive commit.
    await db.sequelize.query('DELETE FROM matching_outbox WHERE symbol=:symbol', {
      transaction,
      replacements: { symbol },
    });
    const stock = await db.Stock.findOne({
      where: { stock_symbol: symbol },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!stock) return [];

    const book = await require('./books').load(symbol, transaction, stock.stock_id);
    const { orders } = book;
    const dormant = orders.filter((o) => o.stop_price && !o.activated_at);
    async function activate(price, sequence = null) {
      for (const o of dormant) {
        if (o.activated_at || (sequence !== null && BigInt(o.arrival_sequence) > sequence))
          continue;
        if (o.trail_percent && price > paise(o.trail_peak))
          await o.update(
            { trail_peak: rupees(price), stop_price: trailing(price, o.trail_percent) },
            { transaction },
          );

        if (!o.activated_at && price <= paise(o.stop_price)) {
          await o.update(
            {
              activated_at: new Date(),
              arrival_sequence: db.sequelize.literal("nextval('order_arrivals')"),
            },
            { transaction, returning: true },
          );
          await db.sequelize.query('INSERT INTO matching_outbox(symbol) VALUES(:symbol)', {
            transaction,
            replacements: { symbol },
          });
        }
      }
    }
    await activate(paise(stock.current_price));
    const actions = book.match(
      orders.filter((o) => !o.stop_price || o.activated_at),
      paise,
    );
    if (!actions.length) {
      await book.finish(actions);
      return [];
    }
    const events = await require('./settlement')(actions, stock, symbol, activate, transaction);
    if (actions.length >= 100)
      await db.sequelize.query('INSERT INTO matching_outbox(symbol) VALUES(:symbol)', {
        transaction,
        replacements: { symbol },
      });
    await book.finish(actions);
    return events;
  });
  // Quote delivery never changes settlement success. SSE clients also periodically refresh from PostgreSQL.
  if (updates.length) {
    const redis = require('./redis');
    // Drop transient fan-out during outages instead of buffering quotes without bound.
    if (redis.status !== 'ready') return updates.length;
    for (const event of updates)
      redis
        .publish(`stock:${symbol}`, JSON.stringify(event))
        .catch((err) => console.error('Quote delivery failed:', err.message));
  }
  return updates.length;
}
module.exports = { active, lockSymbol, placeOrder, cancelOrder, matchSymbol };
