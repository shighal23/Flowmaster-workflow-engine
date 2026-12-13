const { rateLimit } = require('express-rate-limit');

const make = (windowMs, max) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    message: { success: false, message: 'Too many requests, please try again later' },
  });

const WINDOW = 15 * 60 * 1000;

exports.apiLimiter = make(WINDOW, Number(process.env.RATE_LIMIT_MAX) || 300);
exports.authLimiter = make(WINDOW, Number(process.env.AUTH_RATE_LIMIT_MAX) || 20);