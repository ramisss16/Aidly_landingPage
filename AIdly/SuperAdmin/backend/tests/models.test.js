const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const Employee = require('../src/modules/employees/employee.model');
const Role = require('../src/modules/roles-permissions/role.model');
const Permission = require('../src/modules/roles-permissions/permission.model');

const passwordHash = '$2b$12$' + 'A'.repeat(53);
const roleId = new mongoose.Types.ObjectId();
const employeeFields = {
  name: '  Ada Example  ',
  email: '  Ada@EXAMPLE.com  ',
  passwordHash,
  roleId,
};
const roleFields = { name: 'Finance Reviewer', code: 'FINANCE_REVIEWER' };

test('models require their identity and credential fields', async () => {
  for (const [Model, fields] of [
    [Employee, ['email', 'name', 'passwordHash', 'roleId']],
    [Role, ['code', 'name']],
    [Permission, ['key', 'module', 'name']],
  ]) {
    await assert.rejects(new Model().validate(), error => {
      assert.deepEqual(Object.keys(error.errors).sort(), fields);
      return true;
    });
  }
});

test('employee trims its name and normalizes and validates its email', async () => {
  const employee = new Employee(employeeFields);
  await employee.validate();
  assert.equal(employee.name, 'Ada Example');
  assert.equal(employee.email, 'ada@example.com');
  employee.email = 'invalid';
  await assert.rejects(employee.validate(), { name: 'ValidationError', message: /Email must be valid/ });
});

test('models declare ObjectId references and reject invalid IDs', async () => {
  const employee = new Employee({ ...employeeFields, createdBy: new mongoose.Types.ObjectId() });
  const role = new Role({ ...roleFields, permissions: [new mongoose.Types.ObjectId()] });
  await employee.validate();
  await role.validate();
  assert.equal(employee.roleId, roleId);
  assert.equal(Employee.schema.path('roleId').options.ref, Role.modelName);
  assert.equal(Employee.schema.path('createdBy').options.ref, Employee.modelName);
  assert.equal(Role.schema.path('permissions').getEmbeddedSchemaType().options.ref, Permission.modelName);
  await assert.rejects(new Employee({ ...employeeFields, roleId: 'invalid' }).validate(), /Cast to ObjectId failed/);
  await assert.rejects(new Role({ ...roleFields, permissions: ['invalid'] }).validate(), error => {
    return error.errors['permissions.0']?.name === 'CastError';
  });
});

test('employee and role enforce their own status values', async () => {
  const employee = new Employee(employeeFields);
  const role = new Role(roleFields);
  assert.equal(employee.status, 'ACTIVE');
  assert.equal(role.status, 'ACTIVE');
  employee.status = 'SUSPENDED';
  role.status = 'INACTIVE';
  await employee.validate();
  await role.validate();
  employee.status = 'INACTIVE';
  role.status = 'SUSPENDED';
  await assert.rejects(employee.validate(), /status/);
  await assert.rejects(role.validate(), /status/);
});

test('employee rejects plaintext in passwordHash', async () => {
  const employee = new Employee({ ...employeeFields, passwordHash: 'plaintext' });
  await assert.rejects(employee.validate(), /Password hash must be a bcrypt hash/);
});

test('employee excludes the hash by default and strips it from serialized documents', () => {
  assert.equal(Employee.schema.path('passwordHash').options.select, false);
  // Hydrate a result containing the hash, as an explicit +passwordHash query would.
  const employee = Employee.hydrate(employeeFields);
  assert.equal(employee.passwordHash, passwordHash);
  assert.equal(Object.hasOwn(employee.toObject(), 'passwordHash'), false);
  assert.equal(Object.hasOwn(employee.toJSON(), 'passwordHash'), false);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(employee)), 'passwordHash'), false);
});

test('each model declares exactly one unique index on its lookup identifier', () => {
  for (const [Model, field, collection] of [
    [Employee, 'email', 'employees'],
    [Role, 'code', 'roles'],
    [Permission, 'key', 'permissions'],
  ]) {
    assert.equal(Model.collection.name, collection);
    assert.equal(Model.schema.options.timestamps, true);
    const indexes = Model.schema.indexes();
    assert.equal(indexes.length, 1);
    assert.deepEqual(indexes[0][0], { [field]: 1 });
    assert.equal(indexes[0][1].unique, true);
  }
});
