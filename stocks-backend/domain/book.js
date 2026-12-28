// Each price level retains insertion order. A min-heap indexes the best available level.
class Side {
  constructor(sign) {
    this.sign = sign;
    this.heap = [];
    this.levels = new Map();
  }
  push(price) {
    const h = this.heap;
    let i = h.length;
    while (i && this.sign * (price - h[(i - 1) >> 1]) < 0) {
      h[i] = h[(i - 1) >> 1];
      i = (i - 1) >> 1;
    }
    h[i] = price;
  }
  pop() {
    const h = this.heap,
      last = h.pop();
    if (!h.length) return;
    let i = 0;
    while (2 * i + 1 < h.length) {
      let j = 2 * i + 1;
      if (j + 1 < h.length && this.sign * (h[j + 1] - h[j]) < 0) j++;
      if (this.sign * (last - h[j]) <= 0) break;
      h[i] = h[j];
      i = j;
    }
    h[i] = last;
  }
  add(o) {
    if (!this.levels.has(o.limit)) {
      this.levels.set(o.limit, new Map());
      this.push(o.limit);
    }
    this.levels.get(o.limit).set(o.order_id, o);
  }
  candidates(incoming) {
    const skipped = [],
      fills = [];
    let left = incoming.left;
    while (left && this.heap.length) {
      const p = this.heap[0];
      if (this.sign * (p - incoming.limit) > 0) break;
      const level = this.levels.get(p);
      if (!level.size) {
        this.levels.delete(p);
        this.pop();
        continue;
      }
      for (const other of level.values()) {
        if (other.user === incoming.user) continue;
        const quantity = Math.min(left, other.left);
        fills.push({ other, quantity });
        left -= quantity;
        if (!left) break;
      }
      if (left) {
        this.pop();
        skipped.push(p);
      }
    }
    for (const p of skipped) this.push(p);
    return incoming.time_in_force === 'FOK' && left ? [] : fills;
  }
}
function arrival(a, b) {
  if (a.arrival_sequence != null && b.arrival_sequence != null)
    return Number(BigInt(a.arrival_sequence) - BigInt(b.arrival_sequence));
  return new Date(a.created_at) - new Date(b.created_at) || a.order_id.localeCompare(b.order_id);
}
// Replay outstanding orders by arrival. Immediate orders see only earlier liquidity.
// Never split an incoming FOK across transactions.
function newBook() {
  return { bids: new Side(-1), asks: new Side(1) };
}
function plan(orders, paise, max = 100, book = newBook()) {
  const { bids, asks } = book,
    events = [];
  for (const order of [...orders].sort(arrival)) {
    if (events.length >= max) break;
    const buy = order.order_type === 'buy',
      market = order.order_mode === 'market';
    const opposite = buy ? asks : bids;
    const o = {
      order,
      user: order.user,
      order_id: order.order_id,
      left: order.quantity - order.filled_quantity,
      time_in_force: order.time_in_force || (market ? 'IOC' : 'GTC'),
      limit: paise(market ? order.reservation_price : order.price),
    };
    if (!o.left) continue;
    for (const { other, quantity } of opposite.candidates(o)) {
      events.push({
        buy: buy ? order : other.order,
        sell: buy ? other.order : order,
        quantity,
        price: other.limit,
      });
      other.left -= quantity;
      o.left -= quantity;
      if (!other.left) opposite.levels.get(other.limit).delete(other.order_id);
      if (events.length >= max && o.time_in_force === 'GTC') break;
    }
    if (o.left && o.time_in_force !== 'GTC') events.push({ cancel: order });
    else if (o.left) (buy ? bids : asks).add(o);
  }
  return events;
}
module.exports = { plan, arrival, newBook };
