// Monetary arithmetic uses integer paise at the domain boundary.
function paise(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || Math.abs(amount) > 1e10)
    throw new Error('Invalid monetary amount');
  return Math.round(amount * 100);
}
const rupees = (value) => (value / 100).toFixed(2);
const remaining = (order) => order.quantity - order.filled_quantity;
const time = (order) => new Date(order.created_at).getTime();
function priority(side) {
  return (a, b) => {
    if (a.order_mode !== b.order_mode) return a.order_mode === 'market' ? -1 : 1;
    if (a.order_mode === 'limit' && paise(a.price) !== paise(b.price)) {
      return side === 'buy' ? paise(b.price) - paise(a.price) : paise(a.price) - paise(b.price);
    }
    return time(a) - time(b) || a.order_id.localeCompare(b.order_id);
  };
}
function executionPrice(buy, sell, marketPrice) {
  if (buy.order_mode === 'limit' && sell.order_mode === 'limit') {
    if (paise(buy.price) < paise(sell.price)) return null;
    return paise(time(buy) <= time(sell) ? buy.price : sell.price);
  }
  const price = paise(marketPrice);
  if (buy.order_mode === 'limit' && price > paise(buy.price)) return null;
  if (sell.order_mode === 'limit' && price < paise(sell.price)) return null;
  // A market buy has a disclosed 15% price protection cap.
  if (price > paise(buy.reservation_price)) return null;
  return price;
}
function findMatch(orders, marketPrice) {
  const buys = orders
    .filter((o) => o.order_type === 'buy' && remaining(o) > 0)
    .sort(priority('buy'));
  const sells = orders
    .filter((o) => o.order_type === 'sell' && remaining(o) > 0)
    .sort(priority('sell'));
  for (const buy of buys)
    for (const sell of sells) {
      if (buy.user === sell.user) continue;
      const price = executionPrice(buy, sell, marketPrice);
      if (price !== null)
        return {
          buy,
          sell,
          price,
          quantity: Math.min(remaining(buy), remaining(sell)),
        };
    }
  return null;
}
function updateHolding(holdings, symbol, delta, price) {
  const result = (holdings || []).map((item) => ({ ...item }));
  const i = result.findIndex((item) => item.symbol === symbol);
  const current = i < 0 ? { symbol, quantity: 0, average_cost: 0 } : result[i];
  const quantity = current.quantity + delta;
  if (quantity < 0) throw new Error('Insufficient holdings during settlement');
  if (delta > 0) {
    current.average_cost = rupees(
      Math.round((paise(current.average_cost || 0) * current.quantity + price * delta) / quantity),
    );
  }
  current.quantity = quantity;
  if (i < 0 && quantity) result.push(current);
  else if (!quantity && i >= 0) result.splice(i, 1);
  return result;
}
function fill(order, quantity, price) {
  const filled = order.filled_quantity + quantity;
  if (quantity <= 0 || filled > order.quantity) throw new Error('Invalid fill quantity');
  const total = paise(order.total_value || 0) + price * quantity;
  return {
    filled_quantity: filled,
    total_value: rupees(total),
    average_price: rupees(Math.round(total / filled)),
    status: filled === order.quantity ? 'completed' : 'partially_filled',
    execution_time: new Date(),
  };
}
module.exports = {
  paise,
  rupees,
  remaining,
  findMatch,
  updateHolding,
  fill,
  executionPrice,
};
