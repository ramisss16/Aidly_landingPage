const assert = require('node:assert/strict');
const { test } = require('node:test');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const createApp = require('../../src/app');
const Employee = require('../../src/modules/employees/employee.model');
const Role = require('../../src/modules/roles-permissions/role.model');
const Permission = require('../../src/modules/roles-permissions/permission.model');
const Session = require('../../src/modules/auth/session.model');
const AuditLog = require('../../src/modules/audit-logs/audit-log.model');

const config = {
  authEnabled: true,
  frontendUrl: 'http://localhost:5174',
  logLevel: 'silent',
  jwtAccessSecret: 'offline-tests-access-signing-key-only-1234',
  jwtAccessExpiry: '15m',
  refreshTokenTtlDays: 7,
};
const credentials = { email: 'admin@example.com', password: 'local test password' };
const employee = {
  _id: '6169646c7900000000000001', roleId: 'role-id', name: 'Admin', email: credentials.email,
  status: 'ACTIVE', passwordHash: bcrypt.hashSync(credentials.password, 4),
};
const activeRole = { code: 'SUPER_ADMIN', permissions: ['permission-id'] };
const path = '/api/v1/auth/login';

function modelMocks(t, { account = employee, role = activeRole, permissions = [{ key: 'dashboard.view' }] } = {}) {
  function query(data, expectedProjection) {
    return {
      select(projection) {
        assert.equal(projection, expectedProjection);
        return this;
      },
      async lean() { return data; },
    };
  }
  const findEmployee = t.mock.method(Employee, 'findOne', filter => {
    assert.deepEqual(filter, { email: credentials.email });
    return query(account, '+passwordHash');
  });
  t.mock.method(Role, 'findOne', filter => {
    assert.deepEqual(filter, { _id: employee.roleId, status: 'ACTIVE' });
    return query(role, 'code permissions');
  });
  t.mock.method(Permission, 'find', filter => {
    assert.deepEqual(filter, { _id: { $in: ['permission-id'] } });
    return query(permissions, 'key');
  });
  const update = t.mock.method(Employee, 'updateOne', async () => ({ matchedCount: 1 }));
  return { findEmployee, update };
}

test('login returns safe fields and a short-lived HS256 token and records the login', async t => {
  const { update } = modelMocks(t);
  let session;
  let audit;
  t.mock.method(AuditLog.prototype, 'save', async function () { audit = this; });
  t.mock.method(Session.prototype, 'save', async function () { session = this; });
  const response = await request(createApp(config)).post(path)
    .send({ ...credentials, email: '  ADMIN@EXAMPLE.COM  ' })
    .expect('Cache-Control', 'no-store').expect(200);
  const { data } = response.body;
  assert.equal(response.body.success, true);
  assert.equal(audit.action, 'auth.login');
  assert.equal(audit.outcome, 'success');
  assert.equal(String(audit.actorId), employee._id);
  assert.deepEqual(Object.keys(data).sort(), ['accessToken', 'employee', 'permissions', 'role']);
  assert.deepEqual(data.employee, {
    id: employee._id, name: employee.name, email: employee.email, lastLoginAt: data.employee.lastLoginAt,
  });
  assert.equal(data.role, 'SUPER_ADMIN');
  assert.deepEqual(data.permissions, ['dashboard.view']);
  assert.equal(response.text.includes(employee.passwordHash), false);
  assert.deepEqual(update.mock.calls[0].arguments, [
    { _id: employee._id, status: 'ACTIVE', roleId: employee.roleId },
    { $max: { lastLoginAt: new Date(data.employee.lastLoginAt) } },
  ]);
  const claims = jwt.verify(data.accessToken, config.jwtAccessSecret, {
    algorithms: ['HS256'], issuer: 'aidly-superadmin', audience: 'aidly-superadmin-api', subject: employee._id,
  });
  assert.equal(claims.exp - claims.iat, 900);
  assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'iat', 'iss', 'sid', 'sub']);
  assert.equal(claims.sid, String(session._id));
  assert.equal(String(session.employeeId), employee._id);
  const [cookie] = response.headers['set-cookie'];
  const rawToken = /^aidly_superadmin_refresh=([^;]+)/.exec(cookie)[1];
  const digest = require('node:crypto').createHash('sha256').update(rawToken).digest('hex');
  assert.deepEqual([...session.tokenHashes], [digest]);
  assert.equal(response.text.includes(rawToken), false);
  assert.match(cookie, /Path=\/api\/v1\/auth/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.doesNotMatch(cookie, /; Secure/);
});

for (const [label, fixtures, password] of [
  ['wrong password', {}, 'wrong password'],
  ['unknown employee', { account: null }, credentials.password],
  ['suspended employee', { account: { ...employee, status: 'SUSPENDED' } }, credentials.password],
  ['inactive or missing role', { role: null }, credentials.password],
  ['missing permission', { permissions: [] }, credentials.password],
]) {
  test(`login rejects ${label} with the same response`, async t => {
    const { update } = modelMocks(t, fixtures);
    const compare = t.mock.method(bcrypt, 'compare');
    await request(createApp(config)).post(path).send({ ...credentials, password })
      .expect('Cache-Control', 'no-store')
      .expect(401, { success: false, message: 'Invalid email or password' });
    assert.equal(compare.mock.callCount(), 1);
    if (fixtures.account === null) {
      assert.equal(bcrypt.getRounds(compare.mock.calls[0].arguments[1]), 12);
    }
    assert.equal(update.mock.callCount(), 0);
  });
}

test('login rejects malformed JSON and invalid bodies before querying employees', async t => {
  const { findEmployee } = modelMocks(t);
  const app = request(createApp(config));
  await app.post(path).type('json').send('{').expect('Cache-Control', 'no-store').expect(400);
  for (const body of [{ email: 'invalid' }, { ...credentials, password: 'é'.repeat(37) }]) {
    await app.post(path).send(body)
      .expect(400, { success: false, message: 'Invalid login request' });
  }
  assert.equal(findEmployee.mock.callCount(), 0);
});

test('login throttles requests from the same IP before password verification', async t => {
  const { findEmployee } = modelMocks(t);
  const app = request(createApp(config));
  for (let attempt = 0; attempt < 10; attempt++) {
    await app.post(path).send({}).expect(400);
  }
  await app.post(path).send(credentials).expect('Cache-Control', 'no-store')
    .expect(429, { success: false, message: 'Too many login attempts' });
  assert.equal(findEmployee.mock.callCount(), 0);
});

test('login is unavailable when authentication is disabled', async t => {
  const { findEmployee } = modelMocks(t);
  await request(createApp({ ...config, authEnabled: false })).post(path).send(credentials).expect(404);
  assert.equal(findEmployee.mock.callCount(), 0);
});
