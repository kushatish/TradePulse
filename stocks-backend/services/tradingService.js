const { Op } = require('sequelize');
const db = require('./db');
const AppError = require('../utils/Apperror');
const { paise, rupees, remaining, findMatch, updateHolding, fill } = require('../domain/trading');
const { enqueueSymbol } = require('./queue');
const active = ['pending', 'partially_filled'];
async function lockSymbol(symbol, transaction) {
  await db.sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:symbol))', {
    replacements: { symbol },
    transaction,
  });
}
async function placeOrder(userId, input, idempotencyKey) {
  const order = await db.sequelize.transaction(async (transaction) => {
    await lockSymbol(input.stock_symbol, transaction);
    // Serialize reservations across symbols for one user.
    const user = await db.User.findByPk(userId, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const previous = await db.Order.findOne({
      where: { user: userId, idempotency_key: idempotencyKey },
      transaction,
    });
    if (previous) {
      const same =
        previous.stock_symbol === input.stock_symbol &&
        previous.quantity === input.quantity &&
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
        : Math.ceil((paise(stock.current_price) * 115) / 100);
    let reserved = 0;
    if (input.order_type === 'buy') {
      reserved = reservationPrice * input.quantity;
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
        (user.owned_stocks || []).find((s) => s.symbol === input.stock_symbol)?.quantity || 0;
      const reservedShares = pending.reduce((sum, o) => sum + remaining(o), 0);
      if (held - reservedShares < input.quantity)
        throw new AppError('Insufficient available shares', 400);
    }
    return db.Order.create(
      {
        ...input,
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
    const stock = await db.Stock.findOne({
      where: { stock_symbol: symbol },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!stock) return [];
    const orders = await db.Order.findAll({
      where: { stock_symbol: symbol, status: { [Op.in]: active } },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    // Lock the entire batch in one global order. Acquiring new participants during
    // later fills could invert the lock order against a different symbol's batch.
    if (!findMatch(orders, stock.current_price)) return [];
    const ids = [...new Set(orders.map((order) => order.user))].sort();
    const users = {};
    const accounts = {};
    for (const id of ids)
      users[id] = await db.User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    for (const id of ids)
      accounts[id] = await db.DematAccount.findOne({
        where: { user_id: id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
    const events = [];
    for (let i = 0; i < 100; i++) {
      const match = findMatch(orders, stock.current_price);
      if (!match) break;
      const { buy, sell, quantity, price } = match;
      const cost = price * quantity;
      const released = paise(buy.reservation_price) * quantity;
      if (cost > released || paise(buy.reserved_value) < released)
        throw new Error('Reservation invariant violated');
      const buyer = accounts[buy.user];
      const seller = accounts[sell.user];
      await buyer.update(
        {
          balance: rupees(paise(buyer.balance) + released - cost),
          reserved_balance: rupees(paise(buyer.reserved_balance) - released),
        },
        { transaction },
      );
      await seller.update({ balance: rupees(paise(seller.balance) + cost) }, { transaction });
      const sellerHolding = (users[sell.user].owned_stocks || []).find((h) => h.symbol === symbol);
      const realized = (price - paise(sellerHolding?.average_cost || 0)) * quantity;
      await users[buy.user].update(
        {
          owned_stocks: updateHolding(users[buy.user].owned_stocks, symbol, quantity, price),
        },
        { transaction },
      );
      await users[sell.user].update(
        {
          owned_stocks: updateHolding(users[sell.user].owned_stocks, symbol, -quantity, price),
        },
        { transaction },
      );
      const executionKey = `${buy.order_id}:${buy.filled_quantity}:${sell.order_id}:${sell.filled_quantity}`;
      await db.Transaction.create(
        {
          execution_key: executionKey,
          stock_symbol: symbol,
          buy_order_id: buy.order_id,
          sell_order_id: sell.order_id,
          buy_user_id: buy.user,
          sell_user_id: sell.user,
          quantity,
          price: rupees(price),
          total_value: rupees(cost),
          realized_pl: rupees(realized),
          type: buy.order_mode === 'limit' && sell.order_mode === 'limit' ? 'limit' : 'market',
          status: 'completed',
        },
        { transaction },
      );
      await buy.update(
        {
          ...fill(buy, quantity, price),
          reserved_value: rupees(paise(buy.reserved_value) - released),
          matched_order_id: [...new Set([...(buy.matched_order_id || []), sell.order_id])],
        },
        { transaction },
      );
      await sell.update(
        {
          ...fill(sell, quantity, price),
          matched_order_id: [...new Set([...(sell.matched_order_id || []), buy.order_id])],
        },
        { transaction },
      );
      const today = new Date().toISOString().slice(0, 10);
      const freshDay = stock.stats_date !== today;
      await stock.update(
        {
          current_price: rupees(price),
          volume: Number(stock.volume) + quantity,
          opening_price: freshDay ? rupees(price) : stock.opening_price,
          closing_price: freshDay ? stock.current_price : stock.closing_price,
          day_high: freshDay ? rupees(price) : rupees(Math.max(paise(stock.day_high), price)),
          day_low: freshDay ? rupees(price) : rupees(Math.min(paise(stock.day_low), price)),
          stats_date: today,
          updated_at: new Date(),
        },
        { transaction },
      );
      events.push({
        stock: symbol,
        price: Number(stock.current_price),
        day_high: Number(stock.day_high),
        day_low: Number(stock.day_low),
        timestamp: Date.now(),
        quantity,
      });
    }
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
