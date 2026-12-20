const bcrypt = require('bcrypt');
const mongoose = require('mongoose');
const Employee = require('./employee.model');
const Role = require('../roles-permissions/role.model');
const { roleFields, rolePermissions, permissionKeys } = require('../roles-permissions/role.service');
const { superAdmin } = require('../roles-permissions/permissions.constants');
const { BCRYPT_COST } = require('../auth/auth.service');
const { revokeEmployeeSessions } = require('../auth/session.service');
const ApiError = require('../../utils/ApiError');
const { recordAudit } = require('../audit-logs/audit-log.service');

const fields = 'name email status roleId lastLoginAt createdBy createdAt updatedAt';
const roleProjection = { path: 'roleId', select: 'name code status' };

function safeEmployee(employee, role = employee.roleId) {
  return {
    id: String(employee._id), name: employee.name, email: employee.email, status: employee.status,
    role: role ? { id: String(role._id), name: role.name, code: role.code, status: role.status } : null,
    lastLoginAt: employee.lastLoginAt ?? null, createdBy: employee.createdBy ? String(employee.createdBy) : null,
    createdAt: employee.createdAt, updatedAt: employee.updatedAt,
  };
}

async function listEmployees({ page, limit, search, status, roleId, sort, order }) {
  const filter = {};
  if (status) filter.status = status;
  if (roleId) filter.roleId = roleId;
  if (search) {
    const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(literal, 'i');
    filter.$or = [{ name: match }, { email: match }];
  }
  const direction = order === 'asc' ? 1 : -1;
  const [employees, total] = await Promise.all([
    Employee.find(filter).select(fields).populate(roleProjection)
      .sort({ [sort]: direction, _id: direction }).skip((page - 1) * limit).limit(limit).lean(),
    Employee.countDocuments(filter),
  ]);
  return { employees: employees.map(employee => safeEmployee(employee)), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

async function getEmployee(id) {
  const employee = await Employee.findById(id).select(fields).populate(roleProjection).lean();
  if (!employee) throw new ApiError(404, 'Employee not found');
  return safeEmployee(employee);
}

// All employee writes acquire the same database lock before reading authorization
// or counting administrators. MongoDB retries conflicting transactions.
async function withEmployeeWrite(work) {
  try {
    return await mongoose.connection.transaction(async session => {
      const adminRole = await Role.findOneAndUpdate({ code: superAdmin.code, isSystemRole: true }, {
        $inc: { __v: 1 },
      }, { session, timestamps: false }).select('_id').lean();
      if (!adminRole) throw new ApiError(409, 'System administrator role is unavailable');
      return work(session, adminRole._id);
    });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'Employee email already exists');
    throw error;
  }
}

async function readRole(id, session, activeOnly = false) {
  const role = await Role.findById(id).select(roleFields).session(session).lean();
  if (!role || (activeOnly && role.status !== 'ACTIVE')) {
    throw new ApiError(activeOnly ? 400 : 403, activeOnly ? 'An active role is required' : 'Cannot establish role permissions');
  }
  return role;
}

async function withActor(actor, required, work) {
  return withEmployeeWrite(async (session, adminRoleId) => {
    const employee = await Employee.findById(actor.id).select('status roleId authVersion').session(session).lean();
    if (employee?.status !== 'ACTIVE' || (employee.authVersion ?? 0) !== actor.authVersion) {
      throw new ApiError(401, 'Authentication required');
    }
    const role = await readRole(employee.roleId, session);
    const grants = new Set(permissionKeys(role, await rolePermissions([role], session)));
    if (role.status !== 'ACTIVE' || !required.every(key => grants.has(key))) throw new ApiError(403, 'Forbidden');
    const audit = (action, targetId, metadata) => recordAudit({
      action, outcome: 'success', actorId: actor.id, actorRole: role.code,
      targetType: 'employee', targetId: String(targetId), requestId: actor.requestId, metadata,
    }, { session, logger: actor.logger });
    return work(session, adminRoleId, { role, grants, audit });
  });
}

async function assertManageable(actor, role, session) {
  const keys = permissionKeys(role, await rolePermissions([role], session));
  if ((role.code === superAdmin.code && actor.role.code !== superAdmin.code) ||
      keys.some(key => !actor.grants.has(key))) {
    throw new ApiError(403, 'Cannot manage an employee with this role');
  }
}

async function targetEmployee(id, actor, session) {
  const employee = await Employee.findById(id).select(fields).session(session).lean();
  if (!employee) throw new ApiError(404, 'Employee not found');
  const role = await readRole(employee.roleId, session);
  await assertManageable(actor, role, session);
  return { employee, role };
}

async function protectLastAdmin(employee, adminRoleId, session) {
  if (employee.status !== 'ACTIVE' || String(employee.roleId) !== String(adminRoleId)) return;
  const other = await Employee.exists({ _id: { $ne: employee._id }, roleId: adminRoleId, status: 'ACTIVE' })
    .session(session);
  if (!other) throw new ApiError(409, 'Cannot remove the last active SuperAdmin');
}

async function changeEmployee(employee, changes, session, revoke = false) {
  const update = { $set: changes };
  if (revoke) update.$inc = { authVersion: 1 };
  const changed = await Employee.findByIdAndUpdate(employee._id, update, {
    session, returnDocument: 'after', runValidators: true,
  }).select(fields).lean();
  if (revoke) await revokeEmployeeSessions(employee._id, session);
  return changed;
}

function createEmployee(actor, { name, email, password, roleId }) {
  return withActor(actor, ['employees.create', 'roles.assign'], async (session, _adminRoleId, privileges) => {
    const role = await readRole(roleId, session, true);
    await assertManageable(privileges, role, session);
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const employee = new Employee({ name, email, passwordHash, roleId, createdBy: actor.id });
    await employee.save({ session });
    await privileges.audit('employees.create', employee._id, { roleId: String(role._id) });
    return safeEmployee(employee, role);
  });
}

function updateEmployee(actor, id, changes) {
  return withActor(actor, ['employees.update'], async (session, _adminRoleId, privileges) => {
    const { employee, role } = await targetEmployee(id, privileges, session);
    const { name, email } = changes;
    const profile = { ...(name === undefined ? {} : { name }), ...(email === undefined ? {} : { email }) };
    const changedFields = Object.keys(profile).filter(key => profile[key] !== employee[key]);
    if (!changedFields.length) return safeEmployee(employee, role);
    const changed = await changeEmployee(employee, profile, session);
    await privileges.audit('employees.update', id, { fields: changedFields });
    return safeEmployee(changed, role);
  });
}

function setStatus(actor, id, status) {
  if (status === 'SUSPENDED' && actor.id === id.toLowerCase()) throw new ApiError(403, 'Cannot suspend your own account');
  return withActor(actor, ['employees.suspend'], async (session, adminRoleId, privileges) => {
    const { employee, role } = await targetEmployee(id, privileges, session);
    if (employee.status === status) return safeEmployee(employee, role);
    if (status === 'SUSPENDED') await protectLastAdmin(employee, adminRoleId, session);
    const suspending = status === 'SUSPENDED';
    const changed = await changeEmployee(employee, { status }, session, suspending);
    await privileges.audit(suspending ? 'employees.suspend' : 'employees.reactivate', id, {
      previousStatus: employee.status, status,
    });
    if (suspending) await privileges.audit('auth.sessions-revoked', id, { reason: 'suspension' });
    return safeEmployee(changed, role);
  });
}

function assignRole(actor, id, roleId) {
  if (actor.id === id.toLowerCase()) throw new ApiError(403, 'Cannot change your own role');
  return withActor(actor, ['roles.assign'], async (session, adminRoleId, privileges) => {
    const { employee, role } = await targetEmployee(id, privileges, session);
    const nextRole = await readRole(roleId, session, true);
    await assertManageable(privileges, nextRole, session);
    if (String(role._id) === String(nextRole._id)) return safeEmployee(employee, role);
    await protectLastAdmin(employee, adminRoleId, session);
    const changed = await changeEmployee(employee, { roleId: nextRole._id }, session, true);
    await privileges.audit('employees.assign-role', id, { previousRoleId: String(role._id), roleId: String(nextRole._id) });
    await privileges.audit('auth.sessions-revoked', id, { reason: 'role-change' });
    return safeEmployee(changed, nextRole);
  });
}

function resetPassword(actor, id, password) {
  if (actor.id === id.toLowerCase()) throw new ApiError(403, 'Cannot reset your own password here');
  return withActor(actor, ['employees.reset-password'], async (session, _adminRoleId, privileges) => {
    const { employee } = await targetEmployee(id, privileges, session);
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await changeEmployee(employee, { passwordHash }, session, true);
    await privileges.audit('employees.reset-password', id);
    await privileges.audit('auth.sessions-revoked', id, { reason: 'password-reset' });
  });
}

function recoverSuperAdmin(email, password) {
  return withEmployeeWrite(async (session, adminRoleId) => {
    const employee = await Employee.findOne({ email, roleId: adminRoleId }).select('_id').session(session).lean();
    if (!employee) throw new ApiError(404, 'SuperAdmin account not found');
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    await changeEmployee(employee, { passwordHash }, session, true);
    const target = { outcome: 'success', targetType: 'employee', targetId: String(employee._id) };
    await recordAudit({ ...target, action: 'employees.reset-password' }, { session });
    await recordAudit({ ...target, action: 'auth.sessions-revoked', metadata: { reason: 'recovery' } }, { session });
  });
}

module.exports = { listEmployees, getEmployee, createEmployee, updateEmployee, setStatus, assignRole, resetPassword, recoverSuperAdmin, withEmployeeWrite };
