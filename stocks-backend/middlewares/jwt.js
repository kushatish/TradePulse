const jwt = require('jsonwebtoken');
exports.sendtoken = (id, version = 0, sid) =>
  jwt.sign({ id, version, sid }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRY || '2h',
    algorithm: 'HS256',
  });
