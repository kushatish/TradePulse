const db = require('../services/db');
const jwt = require('jsonwebtoken');
const catchAsync = require('../utils/catchasync');
const AppError = require('../utils/Apperror');
exports.protect = catchAsync(async (req, res, next) => {
  const token = req.get('Authorization')?.match(/^Bearer ([^ ]+)$/)?.[1];
  if (!token) throw new AppError('Please sign in', 401);
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
  } catch {
    throw new AppError('Session expired or invalid; please sign in again', 401);
  }
  const user = await db.User.findByPk(decoded.id, {
    attributes: { exclude: ['password', 'recovery_hash'] },
  });
  if (!user || user.account_status !== 'active') throw new AppError('Account is unavailable', 401);
  if (
    (decoded.version ?? 0) !== user.session_version ||
    (user.guest_until && user.guest_until <= new Date())
  )
    throw new AppError('Session expired', 401);
  if (decoded.sid) {
    const [rows] = await db.sequelize.query(
      'SELECT 1 FROM sessions WHERE owner=:id AND id=:sid AND expires>now()',
      { replacements: { id: user.id, sid: decoded.sid } },
    );
    if (!rows.length) throw new AppError('Session ended', 401);
  }
  req.user = user;
  next();
});
exports.restrictTo =
  (...roles) =>
  (req, res, next) => {
    if (!roles.includes(req.user.role)) return next(new AppError('Access denied', 403));
    next();
  };
