const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const createApp = require('../src/app');
const AuditLog = require('../src/modules/audit-logs/audit-log.model');
const { recordAudit } = require('../src/modules/audit-logs/audit-log.service');
const Employee = require('../src/modules/employees/employee.model');
const Session = require('../src/modules/auth/session.model');
const Role = require('../src/modules/roles-permissions/role.model');
const Permission = require('../src/modules/roles-permissions/permission.model');

const id = '000000000000000000000001';
const config = {
  authEnabled: true, logLevel: 'silent', jwtAccessSecret: 'local-audit-tests-only-signing-value',
  frontendUrl: 'http://localhost:5174', jwtAccessExpiry: '15m',
};
const endpoint = '/api/v1/audit-logs';

function fixture(t, allowed = true) {
  const query = data => ({
    select() { return this; },
    async lean() { return data; },
  });
  t.mock.method(Employee, 'findOne', () => query({ _id: id, roleId: id, status: 'ACTIVE' }));
  t.mock.method(Session, 'exists', async () => ({ _id: id }));
  t.mock.method(Role, 'findOne', () => query({ code: 'SUPER_ADMIN', permissions: [id] }));
  t.mock.method(Permission, 'find', () => query([{ key: allowed ? 'audit-logs.view' : 'employees.view' }]));
  const token = jwt.sign({ sid: id }, config.jwtAccessSecret, {
    subject: id, issuer: 'aidly-superadmin', audience: 'aidly-superadmin-api', expiresIn: '5m',
  });
  const app = request(createApp(config));
  return { app, get: path => app.get(path).auth(token, { type: 'bearer' }) };
}

test('audit records use safe metadata and propagate the transaction session', async t => {
  const session = {};
  const event = { action: 'employees.update', outcome: 'success', actorId: id, metadata: { fields: ['email'] } };
  const save = t.mock.method(AuditLog.prototype, 'save', async function (options) {
    assert.equal(options.session, session);
    assert.deepEqual(this.metadata, { fields: ['email'] });
    assert.equal(this.module, 'employees');
    assert.equal(this.actorId.toString(), id);
  });
  await recordAudit(event, { session });
  await assert.rejects(recordAudit({ ...event, metadata: { fields: ['email'], password: 'synthetic' } }));
  await assert.rejects(recordAudit({ ...event, metadata: { fields: ['name', 'email', 'name'] } }));
  await assert.rejects(recordAudit({ ...event, metadata: { fields: ['x'.repeat(1000)] } }));
  assert.equal(save.mock.callCount(), 1);
});

test('audit list validates filters and uses stable bounded pagination', async t => {
  const { get } = fixture(t);
  const record = { _id: id, action: 'employees.update', metadata: { fields: ['name'] } };
  t.mock.method(AuditLog, 'find', filter => {
    assert.deepEqual(filter, {
      module: 'employees', action: 'employees.update', outcome: 'success', actorId: id, targetId: id,
      timestamp: { $gte: new Date('2026-12-01T00:00:00Z'), $lte: new Date('2026-12-21T00:00:00Z') },
    });
    return {
      select() { return this; },
      sort(value) { assert.deepEqual(value, { timestamp: -1, _id: -1 }); return this; },
      skip(value) { assert.equal(value, 2); return this; },
      limit(value) { assert.equal(value, 2); return this; },
      maxTimeMS(value) { assert.equal(value, 3000); return this; },
      async lean() { return [record]; },
    };
  });
  t.mock.method(AuditLog, 'countDocuments', () => ({ async maxTimeMS() { return 5; } }));
  const response = await get(endpoint).query({
    module: 'employees', action: 'employees.update', outcome: 'success', actorId: id, targetId: id,
    from: '2026-12-01T00:00:00Z', to: '2026-12-21T00:00:00Z', page: 2, limit: 2,
  }).expect(200).expect('Cache-Control', 'no-store');
  assert.deepEqual(response.body.data, { records: [record], pagination: { page: 2, limit: 2, total: 5, totalPages: 3 } });
  for (const query of [{ limit: 101 }, { 'actorId[$ne]': id }, { from: 'tomorrow' }, { action: 'unknown' }]) {
    await get(endpoint).query(query).expect(400);
  }
});

test('audit details require authentication and return 400 or 404 appropriately', async t => {
  const { app, get } = fixture(t);
  t.mock.method(AuditLog, 'findById', key => ({
    select() { return this; }, maxTimeMS() { return this; },
    async lean() { return key === id ? { _id: id } : null; },
  }));
  await app.get(endpoint).expect(401);
  await get(endpoint + '/bad-id').expect(400);
  await get(endpoint + '/000000000000000000000002').expect(404);
  await get(endpoint + '/' + id).expect(200, { success: true, message: 'Audit record details', data: { _id: id } });
});

test('denial keeps its 403 if the audit store fails and uses a server-generated request ID', async t => {
  const { get } = fixture(t, false);
  let attempted;
  t.mock.method(AuditLog.prototype, 'save', async function () {
    attempted = this;
    throw new Error('synthetic database error');
  });
  const supplied = randomUUID();
  const response = await get(endpoint).set('X-Request-Id', supplied)
    .expect(403, { success: false, message: 'Forbidden' });
  assert.notEqual(response.headers['x-request-id'], supplied);
  assert.equal(attempted.requestId, response.headers['x-request-id']);
  assert.equal(attempted.action, 'authorization.permission-denied');
  assert.deepEqual(attempted.metadata, { permission: 'audit-logs.view' });
});

test('invalid login records a credential-free failure and keeps its original response', async t => {
  let attempted;
  t.mock.method(AuditLog.prototype, 'save', async function () {
    attempted = this;
    throw new Error('synthetic database error');
  });
  const response = await request(createApp(config)).post('/api/v1/auth/login')
    .send({ email: 'invalid', password: 'synthetic' })
    .expect(400, { success: false, message: 'Invalid login request' });
  assert.equal(attempted.action, 'auth.login');
  assert.equal(attempted.outcome, 'failure');
  assert.equal(attempted.actorId, null);
  assert.equal(attempted.requestId, response.headers['x-request-id']);
  assert.deepEqual(attempted.metadata, {});
});
