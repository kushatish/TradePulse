const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
const { parse, orderSchema, z } = require('../utils/validation');
const trading = require('../services/tradingService');
exports.placeOrder = catchAsync(async (req, res) => {
  const input = parse(orderSchema, req.body);
  const key = req.get('Idempotency-Key');
  if (!key || !/^[a-zA-Z0-9_-]{8,80}$/.test(key))
    throw new AppError(
      'Provide an Idempotency-Key header (8–80 letters, digits, underscores or hyphens)',
      400,
    );
  const order = await trading.placeOrder(req.user.id, input, key);
  res.status(201).json({ message: 'Order accepted', order });
});
exports.cancelOrder = catchAsync(async (req, res) => {
  const order = await trading.cancelOrder(req.user.id, parse(z.uuid(), req.params.id));
  res.json({
    message: 'Order cancelled; remaining reservation released',
    order,
  });
});
exports.getOrderofUser = catchAsync(async (req, res) => {
  const status = req.params.status;
  if (!['all', ...trading.active, 'completed', 'cancelled'].includes(status))
    throw new AppError('Invalid order status', 400);
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const page = Math.min(Math.max(Number(req.query.page) || 1, 1), 10000);
  if (!Number.isInteger(limit) || !Number.isInteger(page))
    throw new AppError('Page and limit must be integers', 400);
  const { count, rows } = await db.Order.findAndCountAll({
    where: { user: req.user.id, ...(status === 'all' ? {} : { status }) },
    order: [
      ['created_at', 'DESC'],
      ['order_id', 'DESC'],
    ],
    limit,
    offset: (page - 1) * limit,
  });
  res.json({
    success: true,
    data: rows,
    pagination: { page, limit, total: count, pages: Math.ceil(count / limit) },
  });
});
