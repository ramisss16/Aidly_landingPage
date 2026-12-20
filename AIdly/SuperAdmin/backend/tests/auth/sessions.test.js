const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHash, randomBytes } = require('node:crypto');
const jwt = require('jsonwebtoken');
const express = require('express');
const request = require('supertest');
const createApp = require('../../src/app');
const { authenticate } = require('../../src/middleware/auth.middleware');
const { authorize } = require('../../src/middleware/permission.middleware');
const errorMiddleware = require('../../src/middleware/error.middleware');
const Session = require('../../src/modules/auth/session.model');
const AuditLog = require('../../src/modules/audit-logs/audit-log.model');
const Employee = require('../../src/modules/employees/employee.model');
const Role = require('../../src/modules/roles-permissions/role.model');
const Permission = require('../../src/modules/roles-permissions/permission.model');

const config = {
  authEnabled: true, nodeEnv: 'development', logLevel: 'silent',
  frontendUrl: 'http://localhost:5174', jwtAccessSecret: 'offline-test-only-key-from-fixture',
  jwtAccessExpiry: '15m', refreshTokenTtlDays: 7,
};
const employeeId = '6169646c7900000000000001';
const sessionId = '6169646c7900000000000002';
const roleId = '6169646c7900000000000003';
const cookie = 'aidly_superadmin_refresh';
const rotatePath = '/api/v1/auth/refresh';
const logoutPath = '/api/v1/auth/logout';
const mePath = '/api/v1/auth/me';
const digest = token => createHash('sha256').update(token).digest('hex');

function fixture(t) {
  const token = randomBytes(32).toString('base64url');
  const session = {
    _id: sessionId, employeeId, tokenHashes: [digest(token)],
    revokedAt: null, expiresAt: new Date(Date.now() + 60000),
  };
  const employee = { _id: employeeId, roleId, status: 'ACTIVE', name: 'Admin', email: 'admin@example.com' };
  const role = { code: 'SUPER_ADMIN', status: 'ACTIVE', permissions: ['permission-id'] };
  const permission = { key: 'verification.approve' };
  const query = data => ({
    select() { return this; },
    async lean() { return structuredClone(data); },
  });
  function matches(filter) {
    return session.expiresAt > filter.expiresAt.$gt && session.revokedAt === filter.revokedAt &&
      (!filter._id || session._id === filter._id) &&
      (!filter.employeeId || session.employeeId === filter.employeeId) &&
      (!filter.tokenHashes || session.tokenHashes.includes(filter.tokenHashes)) &&
      (!filter['tokenHashes.0'] || session.tokenHashes[0] === filter['tokenHashes.0']);
  }
  t.mock.method(Session, 'findOne', filter => query(matches(filter) ? structuredClone(session) : null));
  t.mock.method(Session, 'exists', async filter => matches(filter) ? { _id: sessionId } : null);
  async function update(filter, action) {
    if (!matches(filter)) return { matchedCount: 0 };
    if (action.$push) session.tokenHashes.unshift(...action.$push.tokenHashes.$each);
    if (action.$set) session.revokedAt = action.$set.revokedAt;
    return { matchedCount: 1 };
  }
  t.mock.method(Session, 'updateOne', update);
  t.mock.method(Session, 'findOneAndUpdate', (filter, action) => ({
    select() { return this; },
    async lean() {
      const result = await update(filter, action);
      return result.matchedCount ? { _id: sessionId, employeeId } : null;
    },
  }));
  t.mock.method(Employee, 'findOne', filter =>
    query(filter._id === employeeId && filter.status === employee.status ? employee : null));
  t.mock.method(Role, 'findOne', filter =>
    query(filter._id === roleId && filter.status === role.status ? role : null));
  t.mock.method(Permission, 'find', filter => query(filter._id.$in.length ? [permission] : []));
  return { token, session, employee, role, permission, update };
}

function bearer(claims = {}, options = {}, secret = config.jwtAccessSecret) {
  const { expiresIn, ...scope } = { expiresIn: '15m', ...options };
  return jwt.sign({ sid: sessionId, ...claims }, secret, {
    subject: employeeId, issuer: 'aidly-superadmin', audience: 'aidly-superadmin-api', ...scope,
    ...(expiresIn === undefined ? {} : { expiresIn }),
  });
}

function cookiePost(app, path, token) {
  const call = app.post(path).set('X-CSRF-Protection', '1');
  return token ? call.set('Cookie', `${cookie}=${token}`) : call;
}

test('refresh rotates the cookie, retains the absolute deadline, and revokes on reuse', async t => {
  const { token, session } = fixture(t);
  let observation;
  t.mock.method(AuditLog.prototype, 'save', async function () { observation = this; });
  const app = request(createApp({ ...config, nodeEnv: 'production' }));
  const refreshed = await cookiePost(app, rotatePath, token)
    .set('Origin', config.frontendUrl).expect('Cache-Control', 'no-store').expect(200);
  const [header] = refreshed.headers['set-cookie'];
  const rotatedToken = header.slice(cookie.length + 1).split(';')[0];
  assert.notEqual(rotatedToken, token);
  assert.deepEqual(session.tokenHashes, [digest(rotatedToken), digest(token)]);
  assert.ok(header.includes(`Expires=${session.expiresAt.toUTCString()}`));
  assert.match(header, /HttpOnly; Secure; SameSite=Strict/);
  assert.deepEqual(Object.keys(refreshed.body.data), ['accessToken']);
  await app.get(mePath).auth(refreshed.body.data.accessToken, { type: 'bearer' }).expect(200);
  await cookiePost(app, rotatePath, token).expect(401);
  assert.equal(observation.action, 'auth.refresh-reuse');
  assert.equal(String(observation.targetId), sessionId);
  assert.ok(session.revokedAt);
  await cookiePost(app, rotatePath, rotatedToken).expect(401);
  await app.get(mePath).auth(refreshed.body.data.accessToken, { type: 'bearer' }).expect(401);
});

test('two concurrent refreshes permit only one rotation and revoke the family', { timeout: 5000 }, async t => {
  const { token, session, update } = fixture(t);
  let waiting = 0;
  let release;
  const bothReachedUpdate = new Promise(resolve => { release = resolve; });
  Session.updateOne.mock.mockImplementation(async (filter, action) => {
    if (action.$push) {
      if (++waiting === 2) release();
      await bothReachedUpdate;
    }
    return update(filter, action);
  });
  const app = request(createApp(config));
  const responses = await Promise.all([cookiePost(app, rotatePath, token), cookiePost(app, rotatePath, token)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 401]);
  assert.equal(session.tokenHashes.length, 2);
  assert.ok(session.revokedAt);
});

test('refresh and access reject expired and revoked sessions even before TTL cleanup', async t => {
  const { token, session } = fixture(t);
  const app = request(createApp(config));
  session.expiresAt = new Date(Date.now() - 1);
  await cookiePost(app, rotatePath, token).expect(401);
  await app.get(mePath).auth(bearer(), { type: 'bearer' }).expect(401);
  session.expiresAt = new Date(Date.now() + 60000);
  session.revokedAt = new Date();
  await cookiePost(app, rotatePath, token).expect(401);
  await app.get(mePath).auth(bearer(), { type: 'bearer' }).expect(401);
  await cookiePost(app, rotatePath).expect(401);
  await cookiePost(app, rotatePath, randomBytes(32).toString('base64url')).expect(401);
});

test('logout revokes the family, clears the cookie, and can be repeated', async t => {
  const { token, session } = fixture(t);
  const app = request(createApp(config));
  const observed = t.mock.method(AuditLog.prototype, 'save', async function () { assert.equal(this.action, 'auth.logout'); });
  const response = await cookiePost(app, logoutPath, token).expect(200);
  const [header] = response.headers['set-cookie'];
  assert.match(header, /Path=\/api\/v1\/auth; Expires=Thu, 01 Jan 1970/);
  assert.match(header, /HttpOnly; SameSite=Strict/);
  assert.ok(session.revokedAt);
  await cookiePost(app, logoutPath, token).expect(200);
  await cookiePost(app, logoutPath).expect(200);
  assert.equal(observed.mock.callCount(), 1);
  await app.get(mePath).auth(bearer(), { type: 'bearer' }).expect(401);
});

test('refresh and logout deny untrusted origins and require the CSRF request header', async t => {
  const { token, session } = fixture(t);
  const app = request(createApp(config));
  for (const path of [rotatePath, logoutPath]) {
    await app.post(path).set('Cookie', `${cookie}=${token}`)
      .set('Origin', config.frontendUrl).expect(403);
    await cookiePost(app, path, token).set('Origin', 'https://untrusted.example')
      .expect('Cache-Control', 'no-store').expect(403);
  }
  assert.equal(session.revokedAt, null);
  assert.equal(session.tokenHashes.length, 1);
});

test('me rejects invalid JWTs, including wrong algorithm, issuer, audience and session', async t => {
  fixture(t);
  const app = request(createApp(config));
  await app.get(mePath).expect(401);
  for (const token of [
    'not-a-jwt', bearer({}, { algorithm: 'HS384' }), bearer({}, { issuer: 'other' }),
    bearer({}, { audience: 'other' }), bearer({}, { expiresIn: -1 }),
    bearer({}, {}, 'wrong-offline-test-signing-key'),
    bearer({}, { expiresIn: undefined }), bearer({ sid: 'bad-id' }),
    bearer({ sid: roleId }), bearer({}, { subject: roleId }),
  ]) {
    await app.get(mePath).auth(token, { type: 'bearer' }).expect(401);
  }
});

test('refresh and me deny suspended employees and inactive roles', async t => {
  const { token, employee, role } = fixture(t);
  const app = request(createApp(config));
  employee.status = 'SUSPENDED';
  await cookiePost(app, rotatePath, token).expect(401);
  await app.get(mePath).auth(bearer(), { type: 'bearer' }).expect(401);
  employee.status = 'ACTIVE';
  role.status = 'INACTIVE';
  await cookiePost(app, rotatePath, token).expect(401);
  await app.get(mePath).auth(bearer(), { type: 'bearer' }).expect(401);
});

test('refresh rejects a session created under an earlier employee security version', async t => {
  const { token, employee, session } = fixture(t);
  employee.authVersion = 1;
  const app = request(createApp(config));
  await cookiePost(app, rotatePath, token).expect(401);
  assert.equal(session.tokenHashes.length, 1);
});

test('me returns safe current details and permission changes affect existing JWTs', async t => {
  const { permission } = fixture(t);
  const server = createApp(config);
  const protectedRoutes = express.Router();
  protectedRoutes.post('/approve', authenticate, authorize('verification.approve'), (_req, res) => res.sendStatus(204));
  protectedRoutes.post('/deny-by-default', authorize('verification.approve'), (_req, res) => res.sendStatus(204));
  const protectedApp = express();
  protectedApp.locals.jwtAccessSecret = config.jwtAccessSecret;
  protectedApp.use(protectedRoutes);
  protectedApp.use(errorMiddleware);

  const token = bearer({ role: 'SUPER_ADMIN', permissions: ['verification.approve'] });
  const app = request(server);
  const auth = { type: 'bearer' };
  const me = await app.get(mePath).auth(token, auth).expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(me.body.data, {
    employee: { id: employeeId, name: 'Admin', email: 'admin@example.com', lastLoginAt: null },
    role: 'SUPER_ADMIN', permissions: ['verification.approve'],
  });
  await request(protectedApp).post('/approve').auth(token, auth).expect(204);
  permission.key = 'verification.view';
  await request(protectedApp).post('/approve').auth(token, auth).expect(403);
  await request(protectedApp).post('/deny-by-default').expect(403);
  const updated = await app.get(mePath).auth(token, auth).expect(200);
  assert.deepEqual(updated.body.data.permissions, ['verification.view']);
});

test('session indexes and the rotation filter reach the MongoDB driver as intended', async t => {
  const indexes = Session.schema.indexes();
  assert.ok(indexes.some(([fields, options]) => fields.tokenHashes === 1 && options.unique));
  assert.ok(indexes.some(([fields, options]) => fields.expiresAt === 1 && options.expireAfterSeconds === 0));
  const existingHash = digest('test-only starting token');
  const rotatedHash = digest('test-only rotated token');
  const now = new Date();
  t.mock.method(Session.collection, 'findOne', async (_filter, options) => {
    assert.equal(options.projection.tokenHashes, 1);
    return { tokenHashes: [existingHash] };
  });
  t.mock.method(Session.collection, 'updateOne', async (filter, update) => {
    assert.equal(String(filter._id), sessionId);
    assert.equal(filter['tokenHashes.0'], existingHash);
    assert.equal(filter.revokedAt, null);
    assert.deepEqual(filter.expiresAt, { $gt: now });
    assert.deepEqual(update.$push.tokenHashes, { $each: [rotatedHash], $position: 0 });
    return { matchedCount: 1 };
  });
  const selected = await Session.findOne({ tokenHashes: existingHash })
    .select('employeeId expiresAt tokenHashes').lean();
  assert.deepEqual(selected.tokenHashes, [existingHash]);
  await Session.updateOne({
    _id: sessionId, 'tokenHashes.0': existingHash, revokedAt: null, expiresAt: { $gt: now },
  }, {
    $push: { tokenHashes: { $each: [rotatedHash], $position: 0 } },
  });
});
