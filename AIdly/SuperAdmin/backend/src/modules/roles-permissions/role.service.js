const Role = require('./role.model');
const Permission = require('./permission.model');
const ApiError = require('../../utils/ApiError');

const roleFields = 'name code status permissions';

async function rolePermissions(roles, session = null) {
  const ids = [...new Set(roles.flatMap(role => role.permissions ?? []).map(String))];
  const permissions = await Permission.find({ _id: { $in: ids } }).select('key').session(session).lean();
  return new Map(permissions.map(permission => [String(permission._id), permission.key]));
}

function permissionKeys(role, byId) {
  if (!Array.isArray(role?.permissions)) throw new ApiError(403, 'Cannot establish role permissions');
  const keys = [...new Set(role.permissions.map(id => byId.get(String(id))))];
  if (keys.some(key => typeof key !== 'string' || !key)) {
    throw new ApiError(403, 'Cannot establish role permissions');
  }
  return keys.sort();
}

async function listRoles() {
  const roles = await Role.find().select(roleFields).sort({ name: 1, _id: 1 }).lean();
  const byId = await rolePermissions(roles);
  return roles.map(role => ({
    id: String(role._id), name: role.name, code: role.code, status: role.status,
    permissions: permissionKeys(role, byId),
  }));
}

module.exports = { roleFields, rolePermissions, permissionKeys, listRoles };
