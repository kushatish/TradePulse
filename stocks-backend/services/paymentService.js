const db = require('./db');
const AppError = require('../utils/Apperror');
const { paise, rupees } = require('../domain/trading');
async function creditCheckout(session, eventId) {
  if (session.payment_status !== 'paid') return false;
  return db.sequelize.transaction(async (transaction) => {
    const payment = await db.Payment.findOne({
      where: { stripe_payment_id: session.id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!payment) throw new AppError('Payment record not found; retry delivery', 409);
    if (payment.status === 'payment_intent.succeeded') return false;
    if (
      session.currency !== 'inr' ||
      session.amount_total !== paise(payment.amount) ||
      session.metadata?.userId !== payment.user_id
    ) {
      throw new AppError('Payment details do not match checkout', 400);
    }
    await db.User.findByPk(payment.user_id, { transaction, lock: transaction.LOCK.UPDATE });
    const wallet = await db.DematAccount.findOne({
      where: { user_id: payment.user_id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!wallet) throw new AppError('Wallet not found', 409);
    await require('../services/posting')(transaction, 'checkout:' + payment.payment_id);
    await wallet.update(
      { balance: rupees(paise(wallet.balance) + paise(payment.amount)) },
      { transaction },
    );
    await payment.update(
      { status: 'payment_intent.succeeded', webhook_event_id: eventId },
      { transaction },
    );
    return true;
  });
}
module.exports = { creditCheckout };
