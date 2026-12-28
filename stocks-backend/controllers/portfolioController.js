const { Op } = require('sequelize');
const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const { paise, remaining } = require('../domain/trading');
async function holdings(userId) {
  const [positions] = await db.sequelize.query(
    `SELECT h.*,s.company_name,s.current_price,round(h.total_cost_paise::numeric/h.quantity/100,2) average_cost,
 coalesce((SELECT sum(quantity-filled_quantity) FROM "Orders" WHERE "user"=h.user_id AND stock_symbol=h.symbol AND order_type='sell' AND status IN ('pending','partially_filled')),0) reserved
 FROM holdings h JOIN "Stocks" s ON h.symbol=s.stock_symbol WHERE h.user_id=:userId ORDER BY symbol`,
    { replacements: { userId } },
  );
  return positions.map((holding) => {
    const stock = holding,
      currentPrice = Number(stock.current_price),
      purchasePrice = Number(stock.average_cost),
      reservedQuantity = Number(stock.reserved);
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
  const realizedPL = Number(
    (await db.Transaction.sum('realized_pl', {
      where: { sell_user_id: req.user.id, status: 'completed' },
    })) || 0,
  );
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
      brokerage: Number(t.buy_user_id === req.user.id ? t.buy_fee : t.sell_fee),
      realizedPL: t.sell_user_id === req.user.id ? Number(t.realized_pl) : null,
    })),
  );
});
