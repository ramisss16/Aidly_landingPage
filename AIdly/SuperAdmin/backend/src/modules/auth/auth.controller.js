const ApiError = require('../../utils/ApiError');
const apiResponse = require('../../utils/ApiResponse');
const { login, refresh } = require('./auth.service');
const { revokeSession } = require('./session.service');
const { loginBody } = require('./auth.validation');
const { requestAudit } = require('../audit-logs/audit-log.service');

const refreshCookie = 'aidly_superadmin_refresh';

function createAuthController(config) {
  const cookieOptions = {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'strict',
    path: '/api/v1/auth',
  };

  function setRefreshCookie(res, { refreshToken, expiresAt }) {
    res.cookie(refreshCookie, refreshToken, { ...cookieOptions, expires: expiresAt });
  }

  return {
    async login(req, res) {
      let session;
      try {
        const body = loginBody.safeParse(req.body);
        if (!body.success) throw new ApiError(400, 'Invalid login request');
        session = await login(body.data, config);
      } catch (error) {
        if (error instanceof ApiError && [400, 401].includes(error.statusCode)) {
          requestAudit(req, { action: 'auth.login', outcome: 'failure' });
        }
        throw error;
      }
      requestAudit(req, {
        action: 'auth.login', outcome: 'success', actorId: session.context.employee.id,
        actorRole: session.context.role, targetType: 'employee', targetId: session.context.employee.id,
      });
      setRefreshCookie(res, session);
      return res.json(apiResponse('Login successful', {
        ...session.context, accessToken: session.accessToken,
      }));
    },
    async refresh(req, res) {
      const session = await refresh(req.cookies[refreshCookie], config, (familyId, reused) => {
        requestAudit(req, {
          action: reused ? 'auth.refresh-reuse' : 'auth.sessions-revoked',
          outcome: reused ? 'denied' : 'success', targetType: 'session', targetId: String(familyId),
          metadata: reused ? {} : { reason: 'rotation-limit' },
        });
      });
      setRefreshCookie(res, session);
      return res.json(apiResponse('Session refreshed', { accessToken: session.accessToken }));
    },
    async logout(req, res) {
      const session = await revokeSession(req.cookies[refreshCookie]);
      if (session) {
        requestAudit(req, {
          action: 'auth.logout', outcome: 'success', actorId: String(session.employeeId),
          targetType: 'session', targetId: String(session._id),
        });
      }
      res.clearCookie(refreshCookie, cookieOptions);
      return res.json(apiResponse('Logout successful'));
    },
    me(req, res) {
      return res.json(apiResponse('Current employee', req.auth));
    },
  };
}

module.exports = createAuthController;
