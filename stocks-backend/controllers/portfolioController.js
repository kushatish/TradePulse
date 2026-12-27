const { Op } = require('sequelize');
const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const { paise, remaining } = require('../domain/trading');
async function holdings(userId) {
  const [positions] = await db.sequelize.query(
    'SELECT symbol, quantity, total_cost_paise, round(total_cost_paise::numeric/quantity/100,2) AS average_cost FROM holdings WHERE user_id=:userId ORDER BY symbol',
    { replacements: { userId } },
  );
  const stocks = await db.Stock.findAll();
  const sells = await db.Order.findAll({
    where: {
      user: userId,
      order_type: 'sell',
      status: { [Op.in]: ['pending', 'partially_filled'] },
    },
  });
  return positions.map((holding) => {
    const stock = stocks.find((s) => s.stock_symbol === holding.symbol);
    const currentPrice = Number(stock?.current_price || 0);
    const purchasePrice = Number(holding.average_cost || 0);
    const reservedQuantity = sells
      .filter((o) => o.stock_symbol === holding.symbol)
      .reduce((sum, o) => sum + remaining(o), 0);
    const investment = Number(holding.total_cost_paise);
    const value = paise(currentPrice) * holding.quantity;
    return {
      stockSymbol: holding.symbol,
      companyName: stock?.company_name,
      quantity: holding.quantity,
      reservedQuantity,
      availableQuantity: holding.quantity - reservedQuantity,
      currentPrice,
      purchasePrice,
      totalValue: value / 100,
      investment: investment / 100,
      unrealizedPL: (value - investment) / 100,
      unrealizedPLPercent: investment
        ? (((value - investment) / investment) * 100).toFixed(2) + '%'
        : '0.00%',
    };
  });
}
exports.getStockHoldings = catchAsync(async (req, res) => res.json(await holdings(req.user.id)));
exports.getPortfolioSummary = catchAsync(async (req, res) => {
  const rows = await holdings(req.user.id);
  const totalInvestment = rows.reduce((sum, h) => sum + paise(h.investment), 0) / 100;
  const totalPortfolioValue = rows.reduce((sum, h) => sum + paise(h.totalValue), 0) / 100;
  const trades = await db.Transaction.findAll({
    where: { sell_user_id: req.user.id, status: 'completed' },
    attributes: ['realized_pl'],
  });
  const realizedPL = trades.reduce((sum, t) => sum + paise(t.realized_pl || 0), 0) / 100;
  res.json({
    totalInvestment,
    totalPortfolioValue,
    unrealizedPL: totalPortfolioValue - totalInvestment,
    realizedPL,
    unrealizedPLPercent: totalInvestment
      ? (((totalPortfolioValue - totalInvestment) / totalInvestment) * 100).toFixed(2) + '%'
      : '0.00%',
  });
});
exports.getTradeHistory = catchAsync(async (req, res) => {
  const transactions = await db.Transaction.findAll({
    where: {
      status: 'completed',
      [Op.or]: [{ buy_user_id: req.user.id }, { sell_user_id: req.user.id }],
    },
    order: [['created_at', 'DESC']],
    limit: 50,
  });
  res.json(
    transactions.map((t) => ({
      transactionId: t.transaction_id,
      transactionDate: t.created_at,
      stockSymbol: t.stock_symbol,
      transactionType: t.buy_user_id === req.user.id ? 'buy' : 'sell',
      orderMode: t.type,
      quantity: t.quantity,
      price: Number(t.price),
      totalValue: Number(t.total_value),
      realizedPL: t.sell_user_id === req.user.id ? Number(t.realized_pl) : null,
    })),
  );
});
