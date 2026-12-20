const assert = require('node:assert/strict');
const { test } = require('node:test');
const bcrypt = require('bcrypt');
const bootstrapAdmin = require('../../scripts/bootstrap-admin');
const database = require('../../src/config/database');
const Employee = require('../../src/modules/employees/employee.model');
const Role = require('../../src/modules/roles-permissions/role.model');
const Permission = require('../../src/modules/roles-permissions/permission.model');
const { permissionKeys, systemRoles } = require('../../src/modules/roles-permissions/permissions.constants');

const config = { nodeEnv: 'development', mongodbDbName: 'aidly_superadmin_dev' };
const credentials = { name: ' Test Admin ', email: ' ADMIN@EXAMPLE.COM ', password: 'sample test passphrase' };

function mockDatabase(t, existingAccount = false) {
  const connect = t.mock.method(database, 'connectDatabase', async () => ({ connected: true }));
  const close = t.mock.method(database, 'disconnectDatabase', async () => {});
  const ready = [Employee, Role, Permission].map(model => t.mock.method(model, 'init', async () => {}));
  t.mock.method(Role, 'findOne', () => ({
    select() { return this; },
    async lean() { return { _id: 'role-id' }; },
  }));
  t.mock.method(Employee, 'exists', async filter => {
    assert.deepEqual(filter, { roleId: 'role-id' });
    return existingAccount;
  });
  const seedPermission = t.mock.method(Permission, 'findOneAndUpdate', async ({ key }) => ({ _id: key }));
  const seedRole = t.mock.method(Role, 'findOneAndUpdate', async () => ({ _id: 'role-id', status: 'ACTIVE' }));
  const create = t.mock.method(Employee, 'create', async () => {
    assert.ok(ready.every(init => init.mock.callCount() > 0));
  });
  return { connect, close, seedPermission, seedRole, create };
}

test('bootstrap refuses an existing SuperAdmin account before writing anything', async t => {
  const { close, seedPermission, seedRole, create } = mockDatabase(t, true);
  await assert.rejects(bootstrapAdmin(config, async () => credentials), /already exists/);
  for (const write of [seedPermission, seedRole, create]) assert.equal(write.mock.callCount(), 0);
  assert.equal(close.mock.callCount(), 1);
});

test('bootstrap seeds role grants and hashes the first active account', async t => {
  const { close, seedPermission, seedRole, create } = mockDatabase(t);
  await bootstrapAdmin(config, async () => credentials);
  assert.deepEqual(seedPermission.mock.calls.map(call => call.arguments[0].key), permissionKeys);
  assert.deepEqual(seedRole.mock.calls.map(call => [
    call.arguments[0].code,
    call.arguments[1].$set.permissions,
  ]), systemRoles.map(role => [role.code, role.permissionKeys]));
  const [account] = create.mock.calls[0].arguments;
  assert.equal(account.name, 'Test Admin');
  assert.equal(account.email, 'admin@example.com');
  assert.equal(account.roleId, 'role-id');
  assert.equal(account.status, 'ACTIVE');
  assert.equal(Object.hasOwn(account, 'password'), false);
  assert.equal(bcrypt.getRounds(account.passwordHash), 12);
  assert.equal(await bcrypt.compare(credentials.password, account.passwordHash), true);
  assert.equal(close.mock.callCount(), 1);
});

test('bootstrap uses one unique account ID even when concurrent runs choose different emails', async t => {
  const { close } = mockDatabase(t);
  const ids = new Set();
  Employee.create.mock.restore();
  const create = t.mock.method(Employee, 'create', async account => {
    if (ids.has(account._id)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    ids.add(account._id);
  });
  const results = await Promise.allSettled([
    bootstrapAdmin(config, async () => credentials),
    bootstrapAdmin(config, async () => ({ ...credentials, email: 'other@example.com' })),
  ]);
  assert.equal(create.mock.callCount(), 2);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /already exists/);
  assert.equal(close.mock.callCount(), 2);
});

test('bootstrap refuses an unapproved target or invalid password without connecting', async t => {
  const { connect } = mockDatabase(t);
  const prompt = t.mock.fn(async () => credentials);
  await assert.rejects(bootstrapAdmin({ ...config, nodeEnv: 'production' }, prompt), /requires development/);
  await assert.rejects(bootstrapAdmin({ ...config, mongodbDbName: 'another_db' }, prompt), /requires development/);
  assert.equal(prompt.mock.callCount(), 0);
  for (const password of ['short', 'a'.repeat(20), '春夏秋冬東西南北'.repeat(4)]) {
    await assert.rejects(bootstrapAdmin(config, async () => ({ ...credentials, password })), /72 UTF-8 bytes/);
  }
  assert.equal(connect.mock.callCount(), 0);
});
