const { randomBytes } = require('crypto');
const db = require('../services/db');
const { issue, synthetic, digest, close } = require('../services/accounts');
const { parse, z, signupSchema } = require('../utils/validation');
const AppError = require('../utils/Apperror');
const wrap = require('../utils/catchasync');
exports.guest = wrap(async (req, res) => {
  if (process.env.DEMO_MODE !== 'true') throw new AppError('Guest mode is disabled', 404);
  const user = await db.sequelize.transaction(async (transaction) => {
    const sample = await db.Stock.findOne({ where: { stock_symbol: 'NOVA' }, transaction });
    const u = await db.User.create(
      {
        ...synthetic(),
        guest_until: new Date(Date.now() + 86400000),
        owned_stocks: sample
          ? [{ symbol: 'NOVA', quantity: 5, average_cost: sample.current_price }]
          : [],
      },
      { transaction },
    );
    await db.DematAccount.create({ user_id: u.id, balance: 100000 }, { transaction });
    await db.sequelize.query(
      "INSERT INTO watchlist SELECT :id,stock_symbol FROM \"Stocks\" WHERE stock_symbol IN ('NOVA','ATLAS','VERDE')",
      { transaction, replacements: { id: u.id } },
    );
    return u;
  });
  res.status(201).json({ user: await issue(user, res) });
});
exports.refresh = wrap(async (req, res) => {
  const sid = req.headers.cookie?.match(/(?:^|; *)tp_refresh=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!sid || !z.uuid().safeParse(sid).success) throw new AppError('Please sign in again', 401);
  const [rows] = await db.sequelize.query(
    'DELETE FROM sessions WHERE id=:sid AND expires>now() RETURNING owner',
    { replacements: { sid } },
  );
  const user = rows[0] && (await db.User.findByPk(rows[0].owner));
  if (
    !user ||
    user.account_status !== 'active' ||
    (user.guest_until && user.guest_until <= new Date())
  )
    throw new AppError('Session expired', 401);
  res.json({ user: await issue(user, res) });
});
exports.logout = wrap(async (req, res) => {
  await db.sequelize.query('DELETE FROM sessions WHERE owner=:id', {
    replacements: { id: req.user.id },
  });
  await req.user.increment('session_version');
  res.clearCookie('tp_refresh', { path: '/api/v1/user' }).sendStatus(204);
});
exports.remove = wrap(async (req, res) => {
  await close(req.user);
  res.sendStatus(204);
});
exports.code = wrap(async (req, res) => {
  if (req.user.guest_until || req.user.email.endsWith('@tradepulse.demo'))
    throw new AppError('Only permanent accounts can use recovery', 400);
  const code = randomBytes(24).toString('hex');
  await db.User.update({ recovery_hash: digest(code) }, { where: { id: req.user.id } });
  res.set('Cache-Control', 'no-store').json({ code });
});
exports.reset = wrap(async (req, res) => {
  const { email, code, password } = parse(
    z.object({
      email: signupSchema.shape.email,
      code: z.string().length(48),
      password: signupSchema.shape.password,
    }),
    req.body,
  );
  await db.sequelize.transaction(async (transaction) => {
    const u = await db.User.findOne({
      where: { email, recovery_hash: digest(code), account_status: 'active' },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!u) throw new AppError('Invalid or expired recovery code', 400);
    await u.update(
      { password, recovery_hash: null, session_version: u.session_version + 1 },
      { transaction },
    );
    await db.sequelize.query('DELETE FROM sessions WHERE owner=:id', {
      transaction,
      replacements: { id: u.id },
    });
  });
  res.sendStatus(204);
});
