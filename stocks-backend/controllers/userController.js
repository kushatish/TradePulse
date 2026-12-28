const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
const { parse, z, symbol } = require('../utils/validation');
exports.getUsers = catchAsync(async (req, res) =>
  res.json({
    data: await db.User.findAll({
      attributes: ['id', 'email', 'username', 'role'],
      limit: 100,
    }),
  }),
);
exports.getUserProfile = catchAsync(async (req, res) =>
  res.json({ success: true, data: req.user }),
);
exports.updateProfile = catchAsync(async (req, res) => {
  const input = parse(
    z.object({
      full_name: z.string().trim().min(2).max(100),
      phone_number: z.string().regex(/^\d{10,15}$/),
    }),
    req.body,
  );
  await req.user.update(input);
  res.json({ success: true, data: req.user });
});
exports.getWishlist = catchAsync(async (req, res) => {
  const [items] = await db.sequelize.query(
    'SELECT symbol FROM watchlist WHERE owner=:owner ORDER BY symbol',
    { replacements: { owner: req.user.id } },
  );
  const symbols = items.map((r) => r.symbol);
  const { Op } = require('sequelize');
  const stocks = symbols.length
    ? await db.Stock.findAll({ where: { stock_symbol: { [Op.in]: symbols } } })
    : [];
  res.json({
    status: 'success',
    wishlist: symbols,
    stocks: stocks.map(require('./stockController').serialize),
  });
});
async function changeWishlist(req, remove) {
  const stockSymbol = parse(symbol, req.body.stockSymbol || req.params.symbol);
  return db.sequelize.transaction(async (transaction) => {
    const user = await db.User.findByPk(req.user.id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    const [items] = await db.sequelize.query(
      'SELECT symbol FROM watchlist WHERE owner=:owner ORDER BY symbol',
      { transaction, replacements: { owner: user.id } },
    );
    let list = items.map((r) => r.symbol);
    if (remove) list = list.filter((s) => s !== stockSymbol);
    else if (!list.includes(stockSymbol)) {
      if (
        !(await db.Stock.findOne({
          where: { stock_symbol: stockSymbol },
          transaction,
        }))
      )
        throw new AppError('Stock not found', 404);
      if (list.length >= 10) throw new AppError('Watchlist supports up to 10 stocks', 400);
      list.push(stockSymbol);
    }
    await db.sequelize.query(
      remove
        ? 'DELETE FROM watchlist WHERE owner=:owner AND symbol=:stockSymbol'
        : 'INSERT INTO watchlist VALUES(:owner,:stockSymbol) ON CONFLICT DO NOTHING',
      { transaction, replacements: { owner: user.id, stockSymbol } },
    );
    return list;
  });
}
exports.addToWishlist = catchAsync(async (req, res) =>
  res.json({ status: 'success', wishlist: await changeWishlist(req, false) }),
);
exports.removeFromWishlist = catchAsync(async (req, res) =>
  res.json({ status: 'success', wishlist: await changeWishlist(req, true) }),
);
