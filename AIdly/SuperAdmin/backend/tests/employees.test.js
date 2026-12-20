const assert = require('node:assert/strict');
const { test } = require('node:test');
const request = require('supertest');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const createApp = require('../src/app');
const Employee = require('../src/modules/employees/employee.model');
const Role = require('../src/modules/roles-permissions/role.model');
const Permission = require('../src/modules/roles-permissions/permission.model');
const Session = require('../src/modules/auth/session.model');
const AuditLog = require('../src/modules/audit-logs/audit-log.model');
const { permissionKeys } = require('../src/modules/roles-permissions/permissions.constants');
const { jwtScope } = require('../src/modules/auth/session.service');

const oid = number => number.toString(16).padStart(24, '0');
const [actorId, targetId, adminId, staffId, sessionId, otherId] = [1, 2, 3, 4, 5, 6].map(oid);
const config = {
  authEnabled: true, logLevel: 'silent', frontendUrl: 'http://localhost:5174',
  jwtAccessSecret: 'offline-employee-test-key-only-123456', jwtAccessExpiry: '15m',
};
const base = '/api/v1/employees';
const password = 'Unique test employee phrase';

function fixture(t) {
  const permissions = permissionKeys.map((key, index) => ({ key, _id: oid(100 + index) }));
  const ids = keys => permissions.filter(permission => keys.includes(permission.key)).map(permission => permission._id);
  const admin = { _id: adminId, name: 'Administrator', code: 'SUPER_ADMIN', status: 'ACTIVE', permissions: ids(permissionKeys) };
  const staff = { _id: staffId, name: 'Staff', code: 'STAFF', status: 'ACTIVE', permissions: ids(['dashboard.view']) };
  const roles = { [adminId]: admin, [staffId]: staff };
  const employee = (id, roleId, name, email) => ({ _id: id, roleId, status: 'ACTIVE', name, email });
  const actor = employee(actorId, adminId, 'Admin', 'admin@example.com');
  const target = employee(targetId, staffId, 'Test [Name]', 'staff@example.com');
  const employees = { [actorId]: actor, [targetId]: target };
  const transaction = {};
  let lock = false;
  let writes = Promise.resolve();
  const events = [];
  const audit = t.mock.method(AuditLog.prototype, 'save', async function (options) {
    if (this.outcome === 'success') assert.equal(options.session, transaction);
    events.push(['audit', this.action, this.metadata]);
  });
  let listQuery;
  function query(get) {
    let populated = false;
    return {
      select() { return this; },
      session(value) {
        if (value) assert.ok(value === transaction && lock);
        return this;
      },
      populate() { populated = true; return this; },
      sort(value) { events.push(['sort', value]); return this; },
      skip(value) { events.push(['skip', value]); return this; },
      limit(value) { events.push(['limit', value]); return this; },
      async lean() {
        const result = get();
        const populate = row => row && populated ? { ...row, roleId: roles[row.roleId] } : row;
        return structuredClone(Array.isArray(result) ? result.map(populate) : populate(result));
      },
      then(resolve, reject) { return this.lean().then(resolve, reject); },
    };
  }
  t.mock.method(mongoose.connection, 'transaction', work => {
    const run = writes.then(() => {
      lock = false;
      return work(transaction);
    });
    writes = run.catch(() => {});
    return run;
  });
  t.mock.method(Role, 'findOneAndUpdate', (filter, update, options) => {
    assert.deepEqual(filter, { code: 'SUPER_ADMIN', isSystemRole: true });
    assert.deepEqual(update, { $inc: { __v: 1 } });
    assert.equal(options.session, transaction);
    lock = true;
    return query(() => admin);
  });
  t.mock.method(Role, 'findById', id => query(() => roles[id]));
  t.mock.method(Role, 'findOne', ({ _id, status }) => query(() => roles[_id]?.status === status ? roles[_id] : null));
  t.mock.method(Role, 'find', () => query(() => [admin, staff]));
  t.mock.method(Permission, 'find', ({ _id }) => query(() => permissions.filter(permission => _id.$in.includes(permission._id))));
  t.mock.method(Employee, 'findOne', ({ _id, status }) => query(() => employees[_id]?.status === status ? employees[_id] : null));
  t.mock.method(Employee, 'findById', id => query(() => employees[id.toLowerCase()]));
  t.mock.method(Employee, 'find', filter => {
    listQuery = filter;
    return query(() => [target]);
  });
  t.mock.method(Employee, 'countDocuments', async () => 5);
  const others = t.mock.method(Employee, 'exists', filter => query(() =>
    Object.values(employees).find(row => row._id !== filter._id.$ne &&
      row.status === filter.status && row.roleId === filter.roleId)));
  function checkEmail(email, id) {
    if (Object.values(employees).some(row => row.email === email && row._id !== id)) {
      throw Object.assign(new Error('duplicate'), { code: 11000 });
    }
  }
  t.mock.method(Employee.prototype, 'save', async function ({ session }) {
    assert.ok(session === transaction && lock);
    checkEmail(this.email);
    Object.assign(employees, { [String(this._id)]: { ...this.toObject(), _id: String(this._id), roleId: String(this.roleId) } });
  });
  const update = t.mock.method(Employee, 'findByIdAndUpdate', (id, change, options) => query(() => {
    assert.ok(options.session === transaction && lock);
    checkEmail(change.$set.email, id);
    const row = employees[id];
    Object.assign(row, change.$set);
    if (change.$inc) row.authVersion = (row.authVersion ?? 0) + change.$inc.authVersion;
    return row;
  }));
  const revoke = t.mock.method(Session, 'updateMany', async (filter, update, options) => {
    assert.ok(options.session === transaction && lock);
    assert.equal(filter.revokedAt, null);
    assert.ok(update.$set.revokedAt instanceof Date);
  });
  t.mock.method(Session, 'exists', async filter => {
    // These requests carry sessions created before the security change.
    return filter._id === sessionId && filter.authVersion.$in?.includes(0) ? { _id: sessionId } : null;
  });
  t.mock.method(bcrypt, 'hash', async (_password, cost) => {
    assert.equal(cost, 12);
    return '$2b$12$' + '.'.repeat(53);
  });
  const app = request(createApp(config));
  function call(method, url = base, id = actorId) {
    const token = jwt.sign({ sid: sessionId }, config.jwtAccessSecret, { ...jwtScope, subject: id, expiresIn: '5m' });
    return app[method](url).auth(token, { type: 'bearer' });
  }
  return { app, call, employees, actor, target, staff, admin, ids, events, others, update, revoke, audit, listQuery: () => listQuery };
}

test('creates normalized employees, records the actor, and rejects duplicate emails', async t => {
  const { call, events } = fixture(t);
  const input = { name: ' New Staff ', email: ' NEW@example.com ', password, roleId: staffId };
  const responses = await Promise.all([call('post').send(input), call('post').send(input)]);
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
  const result = responses.find(response => response.status === 201);
  assert.equal(result.body.data.name, 'New Staff');
  assert.equal(result.body.data.email, 'new@example.com');
  assert.equal(result.body.data.createdBy, actorId);
  assert.equal(result.body.data.status, 'ACTIVE');
  assert.equal(result.body.data.role.id, staffId);
  assert.equal(result.text.includes('password'), false);
  assert.ok(events.some(event => event[1] === 'employees.create' && event[2].roleId === staffId));
});

test('lists with literal search, status, role and deterministic pagination and returns role data', async t => {
  const { call, events, listQuery } = fixture(t);
  const result = await call('get').query({ search: '[Name]', page: 2, limit: 2, status: 'ACTIVE', roleId: staffId, sort: 'name', order: 'asc' }).expect(200);
  assert.deepEqual(result.body.data.pagination, { page: 2, limit: 2, total: 5, totalPages: 3 });
  assert.equal(listQuery().status, 'ACTIVE');
  assert.equal(listQuery().roleId, staffId);
  assert.equal(listQuery().$or[0].name.test('Test [Name]'), true);
  assert.equal(listQuery().$or[0].name.test('Test N'), false);
  assert.deepEqual(events.slice(0, 3), [['sort', { name: 1, _id: 1 }], ['skip', 2], ['limit', 2]]);
  const list = await call('get', '/api/v1/roles').expect(200);
  assert.ok(list.body.data.find(role => role.id === adminId).permissions.includes('employees.reset-password'));
  assert.equal(list.body.data.find(role => role.id === staffId).permissions.includes('employees.reset-password'), false);
});

test('returns employee details and updates only name and email', async t => {
  const { call } = fixture(t);
  const details = await call('get', `${base}/${targetId}`).expect(200);
  assert.equal(details.body.data.role.code, 'STAFF');
  await call('get', `${base}/${otherId}`).expect(404);
  const changed = await call('patch', `${base}/${targetId}`).send({ name: 'Updated', email: ' UPDATED@EXAMPLE.COM ' }).expect(200);
  assert.equal(changed.body.data.email, 'updated@example.com');
  await call('patch', `${base}/${targetId}`).send({ email: 'admin@example.com' }).expect(409);
});

test('suspension revokes sessions and reactivation leaves the previous version revoked', async t => {
  const { call, target, revoke } = fixture(t);
  const url = `${base}/${targetId}/status`;
  await call('patch', url).send({ status: 'SUSPENDED' }).expect(200);
  await call('patch', url).send({ status: 'SUSPENDED' }).expect(200);
  await call('patch', url).send({ status: 'ACTIVE' }).expect(200);
  assert.equal(revoke.mock.callCount(), 1);
  assert.equal(target.authVersion, 1);
  assert.equal(target.status, 'ACTIVE');
  await call('get', '/api/v1/auth/me', targetId).expect(401);
  await call('patch', `${base}/${actorId}/status`).send({ status: 'SUSPENDED' }).expect(403);
});

test('role change and password reset revoke sessions and reject self-service', async t => {
  const { call, target, revoke, update } = fixture(t);
  await call('patch', `${base}/${targetId}/role`).send({ roleId: adminId }).expect(200);
  await call('patch', `${base}/${targetId}/role`).send({ roleId: adminId }).expect(200);
  const response = await call('post', `${base}/${targetId}/reset-password`).send({ password }).expect(200);
  assert.deepEqual(response.body.data, {});
  assert.equal(target.authVersion, 2);
  assert.equal(revoke.mock.callCount(), 2);
  const [, change] = update.mock.calls.at(-1).arguments;
  assert.equal(bcrypt.getRounds(change.$set.passwordHash), 12);
  await call('post', `${base}/${actorId}/reset-password`).send({ password }).expect(403);
  await call('patch', `${base}/${actorId}/role`).send({ roleId: staffId }).expect(403);
});

test('rejects missing permissions, assigning above the actor, and managing a privileged employee', async t => {
  const { app, call, actor, target, staff, ids } = fixture(t);
  await app.get(base).expect(401);
  actor.roleId = staffId;
  staff.permissions = ids(['employees.create']);
  const input = { name: 'Other', email: 'other@example.com', password, roleId: adminId };
  await call('post').send(input).expect(403);
  staff.permissions = ids(['employees.create', 'roles.assign', 'employees.update', 'employees.reset-password']);
  await call('post').send(input).expect(403);
  await call('patch', `${base}/${targetId}/role`).send({ roleId: adminId }).expect(403);
  target.roleId = adminId;
  await call('patch', `${base}/${targetId}`).send({ name: 'Changed' }).expect(403);
  await call('post', `${base}/${targetId}/reset-password`).send({ password }).expect(403);
  await call('get', '/api/v1/roles').expect(403);
});

test('concurrent suspensions cannot take out both active system administrators', async t => {
  const { call, actor, target, employees, revoke } = fixture(t);
  target.roleId = adminId;
  const responses = await Promise.all([
    call('patch', `${base}/${targetId}/status`).send({ status: 'SUSPENDED' }),
    call('patch', `${base}/${actorId}/status`, targetId).send({ status: 'SUSPENDED' }),
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [200, 401]);
  assert.equal(Object.values(employees).filter(row => row.status === 'ACTIVE' && row.roleId === adminId).length, 1);
  assert.equal(revoke.mock.callCount(), 1);
});

test('last-admin check blocks removal when no other active administrator can be established', async t => {
  const { call, target, others, revoke } = fixture(t);
  target.roleId = adminId;
  others.mock.mockImplementation(() => ({ async session() { return null; } }));
  await call('patch', `${base}/${targetId}/role`).send({ roleId: staffId }).expect(409);
  assert.equal(revoke.mock.callCount(), 0);
});

test('a mandatory audit failure rejects the employee transaction and sanitizes the HTTP error', async t => {
  const { call, audit } = fixture(t);
  audit.mock.mockImplementation(async () => { throw new Error('Synthetic database diagnostic'); });
  await call('patch', base + '/' + targetId).send({ name: 'Changed' })
    .expect(500, { success: false, message: 'Internal server error' });
  assert.equal(audit.mock.callCount(), 1);
});

test('validates IDs, roles, passwords, and protected fields before writes', async t => {
  const { call, staff, update } = fixture(t);
  await call('get', `${base}/not-an-object-id`).expect(400);
  await call('get').query({ sort: 'passwordHash' }).expect(400);
  for (const body of [{ status: 'SUSPENDED' }, { roleId: adminId }, { password }, { $set: { name: 'bad' } }, {}]) {
    await call('patch', `${base}/${targetId}`).send(body).expect(400);
  }
  await call('post', `${base}/${targetId}/reset-password`).send({ password: 'short' }).expect(400);
  staff.status = 'INACTIVE';
  await call('post').send({ name: 'Other', email: 'other@example.com', password, roleId: staffId }).expect(400);
  assert.equal(update.mock.callCount(), 0);
});
