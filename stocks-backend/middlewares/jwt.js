const jwt = require('jsonwebtoken');
exports.sendtoken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRY || '2h',
    algorithm: 'HS256',
  });
