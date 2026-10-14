require('dotenv').config({ path: process.env.ENV_FILE || './config.env' });
const db = require('../services/db');
const { placeOrder } = require('../services/tradingService');
async function seed() {
  if (process.env.DEMO_MODE !== 'true') throw new Error('Seed requires DEMO_MODE=true');
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 8)
    throw new Error('Set DEMO_PASSWORD (at least 8 characters)');
  const instruments = [
    ['NOVA', 'Nova Technologies', 1250, 'Technology'],
    ['ATLAS', 'Atlas Industries', 840, 'Industrials'],
    ['VERDE', 'Verde Energy', 420, 'Energy'],
    ['ORBIT', 'Orbit Financial', 680, 'Financials'],
    ['HELIX', 'Helix Healthcare', 960, 'Healthcare'],
    ['AURUM', 'Aurum Consumer', 315, 'Consumer'],
  ];
  for (const [stock_symbol, company_name, price, sector] of instruments)
    await db.Stock.findOrCreate({
      where: { stock_symbol },
      defaults: {
        company_name,
        sector,
        company_description: `${company_name} is a fictional instrument used to demonstrate exchange mechanics and portfolio accounting.`,
        current_price: price,
        opening_price: price,
        closing_price: (price * 0.98).toFixed(2),
        day_high: price,
        day_low: price,
        exchange: 'SIM',
        stats_date: new Date().toISOString().slice(0, 10),
      },
    });
  const accounts = {};
  for (const [name, pan] of [
    ['buyer', 'ABCDE1234F'],
    ['seller', 'FGHIJ5678K'],
  ]) {
    const [user] = await db.User.findOrCreate({
      where: { email: `${name}@tradepulse.demo` },
      defaults: {
        username: `demo_${name}`,
        password,
        full_name: `Demo ${name}`,
        phone_number: name === 'buyer' ? '9000000001' : '9000000002',
        addressLine1: 'Demo address',
        streetName: 'Simulation Street',
        zip: '110001',
        city: 'Demo City',
        state: 'Demo State',
        country: 'India',
        pan_number: pan,
        owned_stocks:
          name === 'seller'
            ? instruments.map(([symbol, , price]) => ({
                symbol,
                quantity: 1000,
                average_cost: (price * 0.85).toFixed(2),
              }))
            : [],
      },
    });
    await db.DematAccount.findOrCreate({
      where: { user_id: user.id },
      defaults: { balance: 100000 },
    });
    accounts[name] = user.id;
  }
  for (const [symbol, , price] of instruments) {
    await placeOrder(
      accounts.seller,
      {
        stock_symbol: symbol,
        quantity: 20,
        price: Number((price * 1.01).toFixed(2)),
        order_type: 'sell',
        order_mode: 'limit',
      },
      `seed-ask-${symbol}`,
    );
    await placeOrder(
      accounts.buyer,
      {
        stock_symbol: symbol,
        quantity: 10,
        price: Number((price * 0.99).toFixed(2)),
        order_type: 'buy',
        order_mode: 'limit',
      },
      `seed-bid-${symbol}`,
    );
  }
  console.log(
    'Seeded six fictional instruments, two demo accounts, and resting limit orders. Existing accounts are preserved.',
  );
}
async function close() {
  await require('../services/queue').queue.close();
  await require('../services/queue').connection.quit();
  await require('../services/redis').quit();
  await db.sequelize.close();
}
seed()
  .then(close)
  .catch(async (err) => {
    console.error(err);
    await close();
    process.exitCode = 1;
  });
