const jwt = require('jsonwebtoken');
const { isObjectIdOrHexString } = require('mongoose');
const Session = require('../modules/auth/session.model');
const { jwtScope, activeSession, unauthorized } = require('../modules/auth/session.service');
const { getAuthenticatedEmployee } = require('../modules/auth/auth.service');

async function authenticate(req, _res, next) {
  const bearer = /^Bearer (\S+)$/i.exec(req.get('Authorization') ?? '');
  if (!bearer) throw unauthorized();

  let claims;
  try {
    claims = jwt.verify(bearer[1], req.app.locals.jwtAccessSecret, {
      ...jwtScope, algorithms: ['HS256'],
    });
  } catch {
    throw unauthorized();
  }
  if (!isObjectIdOrHexString(claims?.sub) || !isObjectIdOrHexString(claims?.sid) ||
      !Number.isFinite(claims.exp)) throw unauthorized();

  const { context, authVersion } = await getAuthenticatedEmployee(claims.sub);
  const session = await Session.exists({
    _id: claims.sid, employeeId: claims.sub, authVersion: authVersion || { $in: [0, null] },
    ...activeSession(),
  });
  if (!session) throw unauthorized();

  req.auth = context;
  req.authVersion = authVersion;
  next();
}

module.exports = { authenticate };
