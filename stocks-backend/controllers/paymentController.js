const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
const { parse, z, money } = require('../utils/validation');
const { paise, rupees } = require('../domain/trading');
exports.getCheckoutSession = catchAsync(async (req, res) => {
  if (!process.env.STRIPE_SECRET_KEY)
    throw new AppError('Stripe test checkout is not configured. Use demo funds in demo mode.', 503);
  if (!/^sk_test_|^rk_test_/.test(process.env.STRIPE_SECRET_KEY))
    throw new AppError('Only Stripe test mode is supported by this simulation', 503);
  const { amount } = parse(z.object({ amount: money.max(100000) }), req.body);
  const key = req.get('Idempotency-Key');
  if (!key || !/^[a-zA-Z0-9_-]{8,80}$/.test(key))
    throw new AppError('Provide an Idempotency-Key header', 400);
  const account = await db.DematAccount.findOne({
    where: { user_id: req.user.id },
  });
  if (!account) throw new AppError('Wallet not found', 404);
  const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
  const session = await stripe.checkout.sessions.create(
    {
      payment_method_types: ['card'],
      mode: 'payment',
      line_items: [
        {
          price_data: {
            currency: 'inr',
            product_data: { name: 'TradePulse test wallet' },
            unit_amount: paise(amount),
          },
          quantity: 1,
        },
      ],
      success_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${process.env.FRONTEND_URL || 'http://localhost:5173'}/dashboard/wallet`,
      metadata: { userId: req.user.id },
    },
    { idempotencyKey: `${req.user.id}:${key}` },
  );
  await db.Payment.findOrCreate({
    where: { stripe_payment_id: session.id },
    defaults: {
      user_id: req.user.id,
      demat_account_id: account.account_id,
      amount,
      status: 'pending',
    },
  });
  res.json({ status: 'success', url: session.url });
});
exports.getBalance = catchAsync(async (req, res) => {
  const account = await db.DematAccount.findOne({
    where: { user_id: req.user.id },
  });
  if (!account) throw new AppError('Wallet not found', 404);
  res.json({
    success: true,
    balance: Number(account.balance),
    reservedBalance: Number(account.reserved_balance),
    demo: process.env.DEMO_MODE === 'true',
  });
});
exports.getpaymentforuser = catchAsync(async (req, res) =>
  res.json({
    success: true,
    payments: await db.Payment.findAll({
      where: { user_id: req.user.id },
      order: [['createdAt', 'DESC']],
      limit: 50,
    }),
  }),
);
exports.addDemoFunds = catchAsync(async (req, res) => {
  if (process.env.DEMO_MODE !== 'true') throw new AppError('Demo funding is disabled', 404);
  const { amount } = parse(z.object({ amount: money.max(100000) }), req.body);
  const key = req.get('Idempotency-Key');
  if (!key || !/^[a-zA-Z0-9_-]{8,80}$/.test(key))
    throw new AppError('Provide an Idempotency-Key header', 400);
  await db.sequelize.transaction(async (transaction) => {
    // Match the settlement lock order before inserting a payment with a user FK.
    await db.User.findByPk(req.user.id, { transaction, lock: transaction.LOCK.UPDATE });
    const account = await db.DematAccount.findOne({
      where: { user_id: req.user.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!account) throw new AppError('Wallet not found', 404);
    const id = `demo:${req.user.id}:${key}`;
    const prior = await db.Payment.findOne({
      where: { stripe_payment_id: id },
      transaction,
    });
    if (prior) {
      if (paise(prior.amount) !== paise(amount))
        throw new AppError('Idempotency key already used for a different amount', 409);
      return;
    }
    if (paise(account.balance) + paise(account.reserved_balance) + paise(amount) > 100000000)
      throw new AppError('Demo wallet limit is ₹10,00,000', 400);
    await db.Payment.create(
      {
        user_id: req.user.id,
        demat_account_id: account.account_id,
        stripe_payment_id: id,
        amount,
        status: 'demo.succeeded',
      },
      { transaction },
    );
    await require('../services/posting')(transaction, 'deposit:' + id);
    await account.update(
      { balance: rupees(paise(account.balance) + paise(amount)) },
      { transaction },
    );
  });
  res.json({ success: true, message: 'Virtual demo funds added' });
});
