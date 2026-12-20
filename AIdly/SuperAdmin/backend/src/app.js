const { randomUUID } = require('node:crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const { getDatabaseStatus } = require('./config/database');
const { createLogger } = require('./config/logger');
const ApiError = require('./utils/ApiError');
const errorMiddleware = require('./middleware/error.middleware');
const createHealthRoutes = require('./routes/health.routes');
const createAuthRoutes = require('./modules/auth/auth.routes');
const employeeRoutes = require('./modules/employees/employee.routes');
const roleRoutes = require('./modules/roles-permissions/role.routes');
const auditRoutes = require('./modules/audit-logs/audit-log.routes');

function createApp(config, {
  databaseStatus = getDatabaseStatus,
  logger = createLogger(config.logLevel),
} = {}) {
  const app = express();
  const parseJson = express.json({ limit: '100kb' });
  const parseCookies = cookieParser();
  app.disable('x-powered-by');
  app.use(pinoHttp({
    logger,
    genReqId(_req, res) {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    wrapSerializers: false,
    serializers: {
      req: req => ({ method: req.method, id: req.id }),
      res: res => ({ statusCode: res.statusCode }),
      err: () => ({ type: 'RequestError' }),
    },
  }));
  app.use(helmet());
  if (config.authEnabled === true) {
    app.use(['/api/v1/auth', '/api/v1/employees', '/api/v1/roles', '/api/v1/audit-logs'], (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    });
  }
  app.use(cors({
    origin(origin, callback) {
      if (origin && origin !== config.frontendUrl) {
        return callback(new ApiError(403, 'Origin not allowed'));
      }
      return callback(null, Boolean(origin));
    },
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  }));
  if (config.authEnabled === true) {
    app.locals.jwtAccessSecret = config.jwtAccessSecret;
    app.use('/api/v1/auth', createAuthRoutes(config, parseJson, parseCookies));
  }
  app.use(parseJson);
  app.use(parseCookies);
  if (config.authEnabled === true) {
    app.use('/api/v1/employees', employeeRoutes);
    app.use('/api/v1/roles', roleRoutes);
    app.use('/api/v1/audit-logs', auditRoutes);
  }
  app.use('/api/v1/health', createHealthRoutes(databaseStatus));
  app.use((_req, _res, next) => next(new ApiError(404, 'Route not found')));
  app.use(errorMiddleware);
  return app;
}

module.exports = createApp;
