const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const ApiError = require('../../utils/ApiError');
const createAuthController = require('./auth.controller');
const { authenticate } = require('../../middleware/auth.middleware');

function createAuthRoutes(config, parseJson, parseCookies) {
  const router = Router();
  const controller = createAuthController(config);
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'Too many login attempts')),
  });

  const refreshLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new ApiError(429, 'Too many refresh attempts')),
  });
  function protectCookieRequest(req, _res, next) {
    const origin = req.get('Origin');
    if ((origin && origin !== config.frontendUrl) || req.get('X-CSRF-Protection') !== '1') {
      return next(new ApiError(403, 'Forbidden'));
    }
    next();
  }

  router.post('/login', loginLimiter, parseJson, controller.login);
  router.post('/refresh', protectCookieRequest, refreshLimiter, parseCookies, controller.refresh);
  router.post('/logout', protectCookieRequest, parseCookies, controller.logout);
  router.get('/me', authenticate, controller.me);
  return router;
}

module.exports = createAuthRoutes;
