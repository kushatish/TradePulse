// Monetary arithmetic uses integer paise at the domain boundary.
function paise(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || Math.abs(amount) > 1e13)
    throw new Error('Invalid monetary amount');
  return Math.round(amount * 100);
}
function rupees(value) {
  if (!Number.isSafeInteger(value)) throw new Error('Unsafe monetary result');
  return (value / 100).toFixed(2);
}
const remaining = (order) => order.quantity - order.filled_quantity;

const { plan } = require('./book');
function findMatch(orders) {
  return plan(orders, paise).find((e) => e.buy) || null;
}
function basis(h) {
  return h.total_cost_paise ?? paise(h.average_cost || 0) * h.quantity;
}
function allocation(h, qty) {
  return Number((BigInt(basis(h)) * BigInt(qty)) / BigInt(h.quantity));
}
function updateHolding(holdings, symbol, delta, price) {
  const result = (holdings || []).map((item) => ({ ...item }));
  const i = result.findIndex((item) => item.symbol === symbol);
  const current = i < 0 ? { symbol, quantity: 0, average_cost: 0 } : result[i];
  const quantity = current.quantity + delta;
  if (quantity < 0) throw new Error('Insufficient holdings during settlement');

  current.total_cost_paise =
    basis(current) + (delta > 0 ? price * delta : -allocation(current, -delta));
  if (!Number.isSafeInteger(current.total_cost_paise)) throw new Error('Unsafe holding cost');
  if (quantity) current.average_cost = rupees(Math.round(current.total_cost_paise / quantity));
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
  allocation,
  plan,
};
