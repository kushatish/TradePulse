const { Op } = require('sequelize');
const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
const { parse, z, money, symbol } = require('../utils/validation');
function serialize(stock) {
  const data = stock.toJSON();
  for (const key of [
    'current_price',
    'opening_price',
    'closing_price',
    'day_high',
    'day_low',
    'volume',
  ])
    data[key] = Number(data[key]);
  const change = data.current_price - data.closing_price;
  return {
    ...data,
    price_change: change,
    price_change_percentage: data.closing_price
      ? Number(((change / data.closing_price) * 100).toFixed(2))
      : 0,
  };
}
exports.serialize = serialize;
exports.listNewStock = catchAsync(async (req, res) => {
  const input = parse(
    z.object({
      stock_symbol: symbol,
      company_name: z.string().trim().min(2).max(100),
      company_description: z.string().trim().min(2).max(250),
      current_price: money,
      opening_price: money,
      closing_price: money,
      exchange: z.string().min(2).max(20),
      sector: z.string().max(50).optional(),
    }),
    req.body,
  );
  const stock = await db.Stock.create({
    ...input,
    day_high: input.current_price,
    day_low: input.current_price,
  });
  res.status(201).json({ status: 'success', data: { stock: serialize(stock) } });
});
exports.getAllstocks = catchAsync(async (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 50) : '';
  const stocks = await db.Stock.findAll({
    where: search
      ? {
          [Op.or]: [
            { stock_symbol: { [Op.iLike]: `%${search}%` } },
            { company_name: { [Op.iLike]: `%${search}%` } },
          ],
        }
      : {},
    order: [['stock_symbol', 'ASC']],
    limit: 100,
  });
  res.json({ status: 'success', data: stocks.map(serialize) });
});
exports.getStockDetails = catchAsync(async (req, res) => {
  const stock = await db.Stock.findOne({
    where: { stock_symbol: parse(symbol, req.params.stock_symbol) },
  });
  if (!stock) throw new AppError('Stock not found', 404);
  res.json({ status: 'success', data: { stock: serialize(stock) } });
});
exports.getStockDataPoints = catchAsync(async (req, res) => {
  const stockSymbol = parse(symbol, req.params.stock_symbol);
  const trades = await db.Transaction.findAll({
    where: { stock_symbol: stockSymbol, status: 'completed' },
    order: [['created_at', 'DESC']],
    limit: 100,
  });
  res.json({
    status: 'success',
    data: {
      stockSymbol,
      history: trades.reverse().map((t) => ({ timestamp: t.created_at, price: Number(t.price) })),
    },
  });
});
exports.getOrderBook = catchAsync(async (req, res) => {
  const stockSymbol = parse(symbol, req.params.stock_symbol);
  const orders = await db.Order.findAll({
    where: {
      stock_symbol: stockSymbol,
      order_mode: 'limit',
      [Op.or]: [{ stop_price: null }, { activated_at: { [Op.ne]: null } }],
      status: { [Op.in]: ['pending', 'partially_filled'] },
    },
    attributes: ['price', 'quantity', 'filled_quantity', 'order_type'],
  });
  const levels = { buy: {}, sell: {} };
  for (const o of orders)
    levels[o.order_type][o.price] =
      (levels[o.order_type][o.price] || 0) + o.quantity - o.filled_quantity;
  const side = (type) =>
    Object.entries(levels[type])
      .map(([price, quantity]) => ({ price: Number(price), quantity }))
      .sort((a, b) => (type === 'buy' ? b.price - a.price : a.price - b.price))
      .slice(0, 10);
  res.json({ bids: side('buy'), asks: side('sell') });
});
exports.streamQuotes = catchAsync(async (req, res) => {
  const stockSymbol = parse(symbol, req.params.stock_symbol);
  if (!(await db.Stock.findOne({ where: { stock_symbol: stockSymbol } })))
    throw new AppError('Stock not found', 404);
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(': connected\n\n');
  const redis = require('../services/redis').duplicate();
  let closed = false;
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': heartbeat\n\n');
  }, 15000);
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    redis.disconnect();
  };
  res.on('close', cleanup);
  redis.on('error', () => {
    cleanup();
    res.end();
  });
  redis.on('message', (channel, message) => {
    if (!closed) res.write(`data: ${message}\n\n`);
  });
  await redis.subscribe(`stock:${stockSymbol}`).catch(() => {
    cleanup();
    res.end();
  });
});
