const bcrypt = require('bcrypt');
const Employee = require('../employees/employee.model');
const Role = require('../roles-permissions/role.model');
const Permission = require('../roles-permissions/permission.model');
const ApiError = require('../../utils/ApiError');
const { createSession, rotateSession, unauthorized } = require('./session.service');

const BCRYPT_COST = 12;
// A valid bcrypt encoding with the same cost as bootstrap passwords.
const DUMMY_HASH = '$2b$12$' + '.'.repeat(53);

function invalidCredentials() {
  return new ApiError(401, 'Invalid email or password');
}

async function employeeContext(employee, reject) {
  if (!employee || employee.status !== 'ACTIVE') throw reject();
  const role = await Role.findOne({ _id: employee.roleId, status: 'ACTIVE' })
    .select('code permissions').lean();
  if (!Array.isArray(role?.permissions)) throw reject();

  const permissionIds = [...new Set(role.permissions.map(String))];
  const permissions = await Permission.find({ _id: { $in: permissionIds } })
    .select('key').lean();
  if (permissions.length !== permissionIds.length) throw reject();

  return {
    employee: {
      id: String(employee._id),
      name: employee.name,
      email: employee.email,
      lastLoginAt: employee.lastLoginAt ?? null,
    },
    role: role.code,
    permissions: permissions.map(permission => permission.key),
  };
}

async function getAuthenticatedEmployee(employeeId) {
  const employee = await Employee.findOne({ _id: employeeId, status: 'ACTIVE' })
    .select('name email status roleId lastLoginAt authVersion').lean();
  const context = await employeeContext(employee, unauthorized);
  return { context, authVersion: employee.authVersion ?? 0 };
}

async function login({ email, password }, config) {
  const employee = await Employee.findOne({ email }).select('+passwordHash').lean();
  const passwordMatches = await bcrypt.compare(password, employee?.passwordHash ?? DUMMY_HASH);
  if (!passwordMatches || !employee?.passwordHash) throw invalidCredentials();
  const context = await employeeContext(employee, invalidCredentials);
  const lastLoginAt = new Date();
  const result = await Employee.updateOne(
    { _id: employee._id, status: 'ACTIVE', roleId: employee.roleId },
    { $max: { lastLoginAt } },
  );
  if (result.matchedCount !== 1) throw invalidCredentials();

  context.employee.lastLoginAt = lastLoginAt;
  return { context, ...await createSession(employee._id, config, employee.authVersion ?? 0) };
}

function refresh(token, config, onRevocation) {
  return rotateSession(token, config, async (employeeId, sessionVersion) => {
    const { authVersion } = await getAuthenticatedEmployee(employeeId);
    if (authVersion !== sessionVersion) throw unauthorized();
  }, onRevocation);
}

module.exports = { login, refresh, getAuthenticatedEmployee, BCRYPT_COST };
