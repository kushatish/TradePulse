// PostgreSQL is authoritative; Redis is only used for quote fan-out and queue delivery.
const db = require('../services/db');
const AppError = require('./Apperror');
module.exports = async (symbol) => {
  const stock = await db.Stock.findOne({ where: { stock_symbol: symbol } });
  if (!stock) throw new AppError('Stock not found', 404);
  return Number(stock.current_price);
};
