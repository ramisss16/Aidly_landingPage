const ApiError = require('../utils/ApiError');

const safeErrors = new Map([
  ['user-service.timeout', [504, 'User service timed out']],
  ['user-service.unavailable', [502, 'User service unavailable']],
  ['entity.parse.failed', [400, 'Invalid JSON body']],
  ['request.aborted', [400, 'Request body was interrupted']],
  ['request.size.invalid', [400, 'Invalid request body size']],
  ['entity.too.large', [413, 'Request body too large']],
  ['charset.unsupported', [415, 'Unsupported request charset']],
  ['encoding.unsupported', [415, 'Unsupported request encoding']],
]);

function errorMiddleware(error, _req, res, next) {
  if (res.headersSent) return next(new Error('Request failed after headers were sent'));

  if (error instanceof ApiError &&
      Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }

  const [statusCode, message] = safeErrors.get(error.type) ?? [500, 'Internal server error'];
  return res.status(statusCode).json({ success: false, message });
}

module.exports = errorMiddleware;
