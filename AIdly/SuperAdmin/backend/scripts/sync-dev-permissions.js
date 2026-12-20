const { loadConfig } = require('../src/config/env');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const Permission = require('../src/modules/roles-permissions/permission.model');
const Role = require('../src/modules/roles-permissions/role.model');
const { permissionKeys, systemRoles } = require('../src/modules/roles-permissions/permissions.constants');
const { withEmployeeWrite } = require('../src/modules/employees/employee.service');
const { DevAdminError, assertDevDatabase, ensurePermission } = require('./dev-admin');

async function main() {
  try {
    const config = loadConfig({ enableAuth: true });
    assertDevDatabase(config);
    try {
      await connectDatabase(config);
      await Promise.all([Permission.init(), Role.init()]);
      await withEmployeeWrite(async session => {
        const permissions = new Map();
        for (const key of permissionKeys) {
          const permission = await ensurePermission(key, session);
          permissions.set(key, permission._id);
        }
        for (const role of systemRoles) {
          const result = await Role.updateOne({ code: role.code, isSystemRole: true }, {
            $addToSet: { permissions: { $each: role.permissionKeys.map(key => permissions.get(key)) } },
          }, { session });
          if (result.matchedCount !== 1) throw new DevAdminError('An expected system role is missing.');
        }
      });
    } finally {
      await disconnectDatabase();
    }
    console.log('Development system role permissions synchronized.');
  } catch (error) {
    console.error(error instanceof DevAdminError ? error.message : 'Permission synchronization failed.');
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
