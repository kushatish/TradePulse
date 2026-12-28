const { fee } = require('../domain/fees');
const db = require('./db');
const posting = require('./posting');
const { paise, rupees, fill, allocation, updateHolding } = require('../domain/trading');
const { positions, savePosition } = require('./positions');
module.exports = async function settle(actions, stock, symbol, activate, transaction) {
  const ids = [
    ...new Set(actions.flatMap((m) => (m.cancel ? [m.cancel.user] : [m.buy.user, m.sell.user]))),
  ].sort();
  const options = { transaction, lock: transaction.LOCK.UPDATE };
  await db.User.findAll({
    ...options,
    where: { id: ids },
    attributes: ['id'],
    order: [['id', 'ASC']],
  });
  const wallets = await db.DematAccount.findAll({
    ...options,
    where: { user_id: ids },
    order: [['user_id', 'ASC']],
  });
  const accounts = Object.fromEntries(wallets.map((a) => [a.user_id, a]));
  const held = await positions(ids, symbol, transaction);
  const dirty = new Set();
  const events = [];
  for (const match of actions) {
    if (match.cancel) {
      const o = match.cancel,
        a = accounts[o.user],
        amount = paise(o.reserved_value);
      await posting(transaction, 'cancel:' + o.order_id);
      if (amount)
        await a.update(
          {
            balance: rupees(paise(a.balance) + amount),
            reserved_balance: rupees(paise(a.reserved_balance) - amount),
          },
          { transaction },
        );
      await o.update(
        { status: 'cancelled', reserved_value: 0, execution_time: new Date() },
        { transaction },
      );
      continue;
    }
    const { buy, sell, quantity, price } = match;
    const executionKey = `${buy.order_id}:${buy.filled_quantity}:${sell.order_id}:${sell.filled_quantity}`;
    await posting(transaction, 'fill:' + executionKey);
    const cost = price * quantity;
    const perShare = fee(price, buy.fee_bps);
    const buyFee = perShare * quantity,
      sellFee = fee(price, sell.fee_bps) * quantity;
    const cap = paise(buy.reservation_price);
    const released = (cap + fee(cap, buy.fee_bps)) * quantity;
    if (cost + buyFee > released || paise(buy.reserved_value) < released)
      throw new Error('Reservation invariant violated');
    const buyer = accounts[buy.user];
    const seller = accounts[sell.user];
    await buyer.update(
      {
        balance: rupees(paise(buyer.balance) + released - cost - buyFee),
        reserved_balance: rupees(paise(buyer.reserved_balance) - released),
      },
      { transaction },
    );
    await seller.update(
      { balance: rupees(paise(seller.balance) + cost - sellFee) },
      { transaction },
    );

    const realized = cost - sellFee - allocation(held.get(sell.user), quantity);
    for (const [id, delta] of [
      [buy.user, quantity],
      [sell.user, -quantity],
    ]) {
      const prior = held.get(id);
      held.set(id, updateHolding(prior ? [prior] : [], symbol, delta, price + perShare)[0]);
      dirty.add(id);
    }
    await activate(
      price,
      BigInt(buy.arrival_sequence) > BigInt(sell.arrival_sequence)
        ? BigInt(buy.arrival_sequence)
        : BigInt(sell.arrival_sequence),
    );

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
        buy_fee: rupees(buyFee),
        sell_fee: rupees(sellFee),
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
        volume: (freshDay ? 0 : Number(stock.volume)) + quantity,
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
  for (const id of dirty) await savePosition(id, symbol, held.get(id), transaction);

  return events;
};
