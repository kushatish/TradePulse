const { Sequelize, DataTypes } = require('sequelize');
const sequelize = process.env.DATABASE_URL
  ? new Sequelize(process.env.DATABASE_URL, {
      dialect: 'postgres',
      logging: false,
      pool: { max: 10 },
    })
  : new Sequelize(
      process.env.DB_NAME || 'tradepulse',
      process.env.DB_USER || 'tradepulse',
      process.env.DB_PASSWORD || 'tradepulse',
      {
        host: process.env.DB_HOST || 'localhost',
        port: Number(process.env.DB_PORT || 5432),
        dialect: 'postgres',
        logging: false,
      },
    );
const db = { Sequelize, sequelize };
for (const [name, file] of Object.entries({
  User: 'user',
  Stock: 'stock',
  DematAccount: 'demat',
  Payment: 'payment',
  Order: 'order',
  Transaction: 'transaction',
})) {
  db[name] = require(`../models/${file}Model`)(sequelize, DataTypes);
}
module.exports = db;
