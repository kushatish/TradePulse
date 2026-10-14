const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
exports.stripeWebhook = catchAsync(async (req, res) => {
  if (!process.env.STRIPE_SECRET_KEY || !process.env.STRIPE_WEBHOOK_SECRET)
    throw new AppError('Stripe webhook is not configured', 503);
  let event;
  try {
    event = require('stripe')(process.env.STRIPE_SECRET_KEY).webhooks.constructEvent(
      req.body,
      req.get('stripe-signature'),
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    throw new AppError('Invalid webhook signature', 400);
  }
  if (
    ['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
  ) {
    await require('../services/paymentService').creditCheckout(event.data.object, event.id);
  }
  res.json({ received: true });
});
