const { createHash, randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const Session = require('./session.model');
const ApiError = require('../../utils/ApiError');

const jwtScope = { issuer: 'aidly-superadmin', audience: 'aidly-superadmin-api' };
const MAX_TOKEN_HASHES = 4096;

function unauthorized() {
  return new ApiError(401, 'Authentication required');
}

function signAccessToken(employeeId, sessionId, config) {
  return jwt.sign({ sid: String(sessionId) }, config.jwtAccessSecret, {
    ...jwtScope,
    algorithm: 'HS256',
    subject: String(employeeId),
    expiresIn: config.jwtAccessExpiry,
  });
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function newToken() {
  return randomBytes(32).toString('base64url');
}

function validToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);
}

function activeSession(now = new Date()) {
  return { revokedAt: null, expiresAt: { $gt: now } };
}

async function createSession(employeeId, config, authVersion) {
  const refreshToken = newToken();
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 86400000);
  const session = new Session({ employeeId, authVersion, tokenHashes: [hashToken(refreshToken)], expiresAt });
  const accessToken = signAccessToken(employeeId, session._id, config);
  await session.save();
  return { refreshToken, expiresAt, accessToken };
}

async function revokeSession(token) {
  if (!validToken(token)) return;
  const now = new Date();
  return Session.findOneAndUpdate({ tokenHashes: hashToken(token), ...activeSession(now) }, {
    $set: { revokedAt: now },
  }).select('employeeId').lean();
}

async function rotateSession(token, config, checkEmployee, onRevocation) {
  if (!validToken(token)) throw unauthorized();
  const hash = hashToken(token);
  const session = await Session.findOne({ tokenHashes: hash, ...activeSession() })
    .select('employeeId expiresAt tokenHashes authVersion').lean();
  if (!session) throw unauthorized();

  if (session.tokenHashes[0] !== hash || session.tokenHashes.length >= MAX_TOKEN_HASHES) {
    if (await revokeSession(token)) onRevocation?.(session._id, session.tokenHashes[0] !== hash);
    throw unauthorized();
  }
  await checkEmployee(session.employeeId, session.authVersion ?? 0);

  const refreshToken = newToken();
  const accessToken = signAccessToken(session.employeeId, session._id, config);
  const result = await Session.updateOne({
    _id: session._id, 'tokenHashes.0': hash, ...activeSession(),
  }, {
    $push: { tokenHashes: { $each: [hashToken(refreshToken)], $position: 0 } },
  });
  if (result.matchedCount !== 1) {
    // A concurrent rotation won, or the family expired or was revoked.
    if (await revokeSession(token)) onRevocation?.(session._id, true);
    throw unauthorized();
  }
  return { refreshToken, expiresAt: session.expiresAt, accessToken };
}

async function revokeEmployeeSessions(employeeId, session) {
  await Session.updateMany({ employeeId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { session });
}

module.exports = { jwtScope, unauthorized, activeSession, createSession, rotateSession, revokeSession, revokeEmployeeSessions };
