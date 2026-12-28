const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const { randomUUID } = require('node:crypto');
const AppError = require('./utils/Apperror');
const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
app.use(helmet());
app.use(
  cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    exposedHeaders: ['X-Request-Id'],
  }),
);
app.use((req, res, next) => {
  req.id = randomUUID();
  res.set('X-Request-Id', req.id);
  const start = performance.now();
  const requestPath = req.path;
  res.on('finish', () =>
    console.log(
      JSON.stringify({
        event: 'http_request',
        requestId: req.id,
        method: req.method,
        path: requestPath,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - start),
      }),
    ),
  );
  next();
});
let lastCollection = 0;
app.get('/health/collection', (req, res) => {
  const fresh = Date.now() - lastCollection < 95000;
  res
    .set('Cache-Control', 'no-store')
    .status(fresh ? 200 : 503)
    .json({ recentScrape: fresh });
});
app.get('/metrics', (req, res, next) => {
  res.on('finish', () => {
    if (res.locals.collected && res.statusCode === 200) lastCollection = Date.now();
  });
  next();
});
app.get('/metrics', require('./utils/catchasync')(require('./controllers/metrics')));
app.get('/health/live', (req, res) => res.json({ status: 'ok', service: 'tradepulse-api' }));
app.get('/health/ready', async (req, res) => {
  let deadline;
  try {
    if (require('./services/redis').status !== 'ready') throw new Error('Redis is not ready');
    await Promise.race([
      Promise.all([
        require('./services/db').sequelize.authenticate(),
        require('./services/redis').ping(),
      ]),
      new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Readiness timeout')), 2000);
      }),
    ]);
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  } finally {
    clearTimeout(deadline);
  }
});
// Stripe needs the raw body before JSON parsing.
app.use('/api/v1/webhooks', require('./routes/webhookRouter'));
app.use(express.json({ limit: '32kb' }));
app.use(
  '/api',
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      status: 'fail',
      message: 'Too many requests; try again shortly',
    },
  }),
);
// A shared quota supplements local limits across replicas during guest creation.
app.use(
  ['/api/v1/user/guest', '/api/v1/user/reset', '/api/v1/user/login'],
  require('./utils/catchasync')(async (req, res, next) => {
    const redis = require('./services/redis');
    if (redis.status === 'ready' && redis.eval) {
      const key = 'auth:' + require('crypto').createHash('sha256').update(req.ip).digest('hex');
      const count = await redis
        .eval(
          "local n=redis.call('incr',KEYS[1]); if n==1 then redis.call('expire',KEYS[1],900) end; return n",
          1,
          key,
        )
        .catch(() => 0);
      if (count > 30)
        return res.status(429).json({ message: 'Please wait 15 minutes before trying again.' });
    }
    next();
  }),
);
const authLimiter = rateLimit({
  windowMs: 15 * 60000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    status: 'fail',
    message: 'Too many authentication attempts; try again later',
  },
});
app.use(
  [
    '/api/v1/user/guest',
    '/api/v1/user/reset',
    '/api/v1/user/login',
    '/api/v1/user/register',
    '/api/v1/user/pan-verify',
  ],
  authLimiter,
);
app.get('/api/v1/fees', (req, res) => res.json({ bps: require('./domain/fees').rate() }));
app.use('/api/v1/user', require('./routes/userRoutes'));
app.use('/api/v1/stock', require('./routes/stockRouter'));
app.use('/api/v1/order', require('./routes/orderRouter'));
app.use('/api/v1/payment', require('./routes/paymentRouter'));
if (process.env.SERVE_WEB === 'true') {
  const path = require('node:path');
  const root = path.join(__dirname, 'web');
  app.use(express.static(root));
  app.get(/^\/(?!api(?:\/|$)|health(?:\/|$)|assets(?:\/|$)).*/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.sendFile(path.join(root, 'index.html'));
  });
}
app.use((req, res, next) => next(new AppError('Route not found', 404)));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.statusCode || 500;
  let message = err.isOperational ? err.message : 'An unexpected error occurred';
  if (err.name === 'SequelizeUniqueConstraintError') {
    status = 409;
    message = 'An account or record with these details already exists';
  }
  if (err.name === 'SequelizeValidationError' || err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid request data';
  }
  if (status >= 500)
    console.error(
      JSON.stringify({
        event: 'request_error',
        requestId: req.id,
        message: err.message,
      }),
    );
  res.status(status).json({
    status: status >= 500 ? 'error' : 'fail',
    message,
    requestId: req.id,
  });
});
module.exports = app;
