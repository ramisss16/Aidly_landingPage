const ApiError = require('../utils/ApiError');
const { requestAudit } = require('../modules/audit-logs/audit-log.service');

function authorize(permissionKey) {
  return (req, _res, next) => {
    if (!Array.isArray(req.auth?.permissions) || !req.auth.permissions.includes(permissionKey)) {
      if (req.auth) {
        requestAudit(req, { action: 'authorization.permission-denied', outcome: 'denied', metadata: { permission: permissionKey } });
      }
      return next(new ApiError(403, 'Forbidden'));
    }
    next();
  };
}

module.exports = { authorize };
