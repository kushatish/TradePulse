const { z } = require('zod');
const AppError = require('./Apperror');
const money = z
  .number()
  .finite()
  .positive()
  .max(10000000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use at most two decimal places');
const symbol = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9.-]{0,14}$/);
const orderSchema = z
  .object({
    stock_symbol: symbol,
    quantity: z.number().int().min(1).max(100000),
    order_type: z.enum(['buy', 'sell']),
    order_mode: z.enum(['market', 'limit']),
    time_in_force: z.enum(['IOC', 'FOK', 'GTC']).optional(),
    stop_price: money.nullish(),
    trail_percent: money.max(50).min(0.1).nullish(),
    price: money.nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.order_mode === 'market' && v.time_in_force === 'GTC')
      ctx.addIssue({ code: 'custom', message: 'Market orders require IOC or FOK' });
    if (v.trail_percent && (v.stop_price || v.order_type !== 'sell' || v.order_mode !== 'limit'))
      ctx.addIssue({
        code: 'custom',
        message: 'Trailing stops require a sell limit without a fixed trigger',
      });
    if (v.stop_price && (v.order_type !== 'sell' || v.order_mode !== 'limit'))
      ctx.addIssue({ code: 'custom', message: 'Only sell stop-limit orders supported' });
    if (v.order_mode === 'limit' && !v.price)
      ctx.addIssue({
        code: 'custom',
        path: ['price'],
        message: 'Limit price is required',
      });
  });
const signupSchema = z.object({
  email: z.email().trim().toLowerCase(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9_]+$/),
  password: z
    .string()
    .min(8)
    .max(72)
    .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes'),
  full_name: z.string().trim().min(2).max(100),
  phone_number: z.string().regex(/^\d{10,15}$/),
  addressLine1: z.string().trim().min(2).max(150),
  addressLine2: z.string().trim().max(150).optional().default(''),
  streetName: z.string().trim().min(1).max(100),
  zip: z.string().trim().min(3).max(12),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  country: z.string().trim().min(2).max(80),
  pan_number: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/),
});
function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success)
    throw new AppError(
      result.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`).join('; '),
      400,
    );
  return result.data;
}
module.exports = { z, money, symbol, orderSchema, signupSchema, parse };
