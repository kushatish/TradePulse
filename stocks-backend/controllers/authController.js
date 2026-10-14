const bcrypt = require('bcrypt');
const db = require('../services/db');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
const { parse, signupSchema, z } = require('../utils/validation');
const { sendtoken } = require('../middlewares/jwt');
const session = (user) => ({
  id: user.id,
  token: sendtoken(user.id),
  email: user.email,
  username: user.username,
});
exports.login = catchAsync(async (req, res) => {
  const { email, password } = parse(
    z.object({
      email: z.email().trim().toLowerCase(),
      password: z
        .string()
        .min(1)
        .max(72)
        .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long'),
    }),
    req.body,
  );
  const user = await db.User.findOne({ where: { email } });
  if (!user || user.account_status !== 'active' || !(await bcrypt.compare(password, user.password)))
    throw new AppError('Invalid email or password', 401);
  res.json({ message: 'Login successful', user: session(user) });
});
exports.signup = catchAsync(async (req, res) => {
  const input = parse(signupSchema, req.body);
  const user = await db.sequelize.transaction(async (transaction) => {
    const created = await db.User.create(
      { ...input, role: 'user', pan_verification_status: 'pending' },
      { transaction },
    );
    await db.DematAccount.create({ user_id: created.id, balance: 0 }, { transaction });
    return created;
  });
  res.status(201).json({
    status: 'success',
    message: 'Account created',
    user: session(user),
  });
});
exports.verifypan = catchAsync(async (req, res) => {
  const { pan_number } = parse(z.object({ pan_number: signupSchema.shape.pan_number }), req.body);
  if (process.env.DEMO_MODE === 'true')
    return res.json({
      status: 'success',
      demo: true,
      data: { data: { pan_number } },
    });
  if (!process.env.DEEPVUE_CLIENTID || !process.env.DEEPVUE_SECRET_KEY)
    throw new AppError('PAN verification is not configured', 503);
  const data = await require('../services/panVerification')(pan_number);
  res.json({ status: 'success', data });
});
