const db = require('./db');
const { newBook, plan } = require('../domain/book');
const { paise } = require('../domain/trading');
// Cache only a fully processed prefix. Consume it under the symbol lock and
// republish after commit. A cancellation or a foreign fill invalidates the prefix.
const books = new Map();
async function load(symbol, transaction, stockId) {
  const query = async (sql) => (await db.sequelize.query(sql, { bind: [symbol], transaction }))[0];
  const cached = books.get(symbol)?.stockId === stockId ? books.get(symbol) : null;
  books.delete(symbol);
  const [{ seq }] = await query('SELECT coalesce(max(seq),0) seq FROM book_events WHERE symbol=$1');
  const filter = { stock_symbol: symbol, status: ['pending', 'partially_filled'] };
  const fetch = (where) =>
    db.Order.findAll({
      where: { ...filter, ...where },
      order: [['arrival_sequence', 'ASC']],
      transaction,
    });
  let book = newBook(),
    orders;
  if (cached && BigInt(seq) >= BigInt(cached.seq)) {
    const [delta] = await db.sequelize.query(
      'SELECT order_id,active FROM book_events WHERE symbol=$1 AND seq>$2 ORDER BY seq',
      { bind: [symbol, cached.seq], transaction },
    );
    if (delta.every((e) => e.active && !cached.ids.has(e.order_id))) {
      book = cached.book;
      orders = delta.length ? await fetch({ order_id: delta.map((e) => e.order_id) }) : [];
    }
  }
  if (!orders) {
    const [snap] = await query('SELECT cursor_id,ids FROM book_snapshot WHERE symbol=$1');
    if (snap && BigInt(snap.cursor_id) <= BigInt(seq)) {
      const ids = new Set(snap.ids);
      const [delta] = await db.sequelize.query(
        'SELECT order_id,active FROM book_events WHERE symbol=$1 AND seq>$2 ORDER BY seq',
        { bind: [symbol, snap.cursor_id], transaction },
      );
      for (const d of delta)
        if (d.active) ids.add(d.order_id);
        else ids.delete(d.order_id);
      orders = await fetch({ order_id: [...ids] });
    } else orders = await fetch({});
  }
  return {
    orders,
    match(active) {
      return plan(active, paise, 100, book);
    },
    async finish(actions) {
      if (actions.length >= 100 || orders.some((o) => o.stop_price)) return;
      const ids = new Set();
      for (const side of [book.bids, book.asks])
        for (const level of side.levels.values()) for (const id of level.keys()) ids.add(id);
      const [{ seq: end }] = await query(
        'SELECT coalesce(max(seq),0) seq FROM book_events WHERE symbol=$1',
      );
      if (!cached || BigInt(end) - BigInt(cached.snapshot) >= 250n) {
        await db.sequelize.query(
          'INSERT INTO book_snapshot VALUES($1,$2,$3) ON CONFLICT(symbol) DO UPDATE SET cursor_id=excluded.cursor_id,ids=excluded.ids',
          { bind: [symbol, end, [...ids]], transaction },
        );
      }
      const snapshot =
        !cached || BigInt(end) - BigInt(cached.snapshot) >= 250n ? end : cached.snapshot;
      transaction.afterCommit(() => {
        if (books.size >= 100) books.delete(books.keys().next().value);
        books.set(symbol, { book, ids, seq: end, snapshot, stockId });
      });
    },
  };
}
module.exports = { load };
