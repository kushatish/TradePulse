const db = require('./db');
const { randomUUID, randomBytes, createHash } = require('crypto');
const { sendtoken } = require('../middlewares/jwt');
const AppError = require('../utils/Apperror');
const digest = (value) => createHash('sha256').update(value).digest('hex');
function synthetic(name) {
  const id = randomUUID().replaceAll('-', '');
  return {
    email: id + '@example.invalid',
    username: name || 'Guest_' + id.slice(0, 7),
    full_name: name || 'Guest',
    password: randomBytes(28).toString('hex'),
    phone_number: '0000000000',
    addressLine1: 'Simulation',
    streetName: 'Demo',
    zip: '000000',
    city: 'Demo',
    state: 'Demo',
    country: 'Demo',
    pan_number: id.slice(0, 10),
  };
}
async function issue(user, res) {
  const sid = randomUUID();
  await db.sequelize.query("INSERT INTO sessions VALUES(:sid,:owner,now()+interval '7 days')", {
    replacements: { sid, owner: user.id },
  });
  res.cookie('tp_refresh', sid, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/v1/user',
    maxAge: 604800000,
  });
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    guest: !!user.guest_until,
    token: sendtoken(user.id, user.session_version, sid),
  };
}
async function close(user) {
  if (user.role !== 'user' || user.email.endsWith('@tradepulse.demo'))
    throw new AppError('Reserved simulation account', 403);
  const { cancelOrder, active } = require('./tradingService');
  await db.sequelize.transaction(async (transaction) => {
    const row = await db.User.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE });
    if (row.account_status !== 'deactivated')
      await row.update(
        {
          ...synthetic('closed_' + randomUUID().slice(0, 12)),
          addressLine2: '',
          hashedAdhar: null,
          recovery_hash: null,
          guest_until: null,
          account_status: 'deactivated',
          session_version: row.session_version + 1,
        },
        { transaction },
      );
    for (const table of ['sessions', 'watchlist', 'valuations'])
      await db.sequelize.query('DELETE FROM ' + table + ' WHERE owner=:id', {
        transaction,
        replacements: { id: user.id },
      });
  });
  for (const o of await db.Order.findAll({ where: { user: user.id, status: active } })) {
    try {
      await cancelOrder(user.id, o.order_id);
    } catch (e) {
      if (e.statusCode !== 409) throw e;
    }
  }
}
module.exports = { synthetic, issue, digest, close };
