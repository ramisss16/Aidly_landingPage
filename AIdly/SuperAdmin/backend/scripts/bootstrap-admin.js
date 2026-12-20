const bcrypt = require('bcrypt');
const { z } = require('zod');
const { loadConfig } = require('../src/config/env');
const database = require('../src/config/database');
const { BCRYPT_COST } = require('../src/modules/auth/auth.service');
const { email, strongPassword } = require('../src/modules/auth/auth.validation');
const Employee = require('../src/modules/employees/employee.model');
const Role = require('../src/modules/roles-permissions/role.model');
const Permission = require('../src/modules/roles-permissions/permission.model');
const { permissionKeys, superAdmin, systemRoles } = require('../src/modules/roles-permissions/permissions.constants');
const { DevAdminError, assertDevDatabase, promptForCredentials, ensurePermission } = require('./dev-admin');

// All bootstrap processes compete for the same MongoDB _id, even with different emails.
const FIRST_ADMIN_ID = '6169646c7900000000000001';
const credentialsSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email,
  password: strongPassword,
});

async function seedSystemRoles() {
  const permissions = new Map();
  for (const key of permissionKeys) {
    const permission = await ensurePermission(key);
    permissions.set(key, permission._id);
  }

  const roles = new Map();
  for (const { code, name, permissionKeys: keys } of systemRoles) {
    const role = await Role.findOneAndUpdate(
      { code, isSystemRole: true },
      {
        $set: { permissions: keys.map(key => permissions.get(key)) },
        $setOnInsert: { name, status: 'ACTIVE' },
      },
      { upsert: true, returnDocument: 'after', runValidators: true },
    );
    roles.set(code, role);
  }
  return roles.get(superAdmin.code);
}

async function bootstrapAdmin(config, readCredentials = promptForCredentials) {
  assertDevDatabase(config);

  const credentials = credentialsSchema.safeParse(await readCredentials());
  if (!credentials.success) {
    throw new DevAdminError('Enter a valid name and email and a password with at least 15 characters, 8 distinct non-whitespace characters, and at most 72 UTF-8 bytes.');
  }

  try {
    await database.connectDatabase(config);
    await Promise.all([Employee.init(), Role.init(), Permission.init()]);

    const existingRole = await Role.findOne({ code: superAdmin.code }).select('_id').lean();
    if (existingRole && await Employee.exists({ roleId: existingRole._id })) {
      throw new DevAdminError('A SuperAdmin account already exists.');
    }

    const { name, email: address, password } = credentials.data;
    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const role = await seedSystemRoles();
    if (role.status !== 'ACTIVE') throw new DevAdminError('The SuperAdmin role must be active.');

    try {
      await Employee.create({ _id: FIRST_ADMIN_ID, name, email: address, passwordHash, roleId: role._id, status: 'ACTIVE' });
    } catch (error) {
      if (error.code === 11000) throw new DevAdminError('The initial account or email already exists.');
      throw error;
    }
  } finally {
    await database.disconnectDatabase();
  }
}

async function main() {
  try {
    await bootstrapAdmin(loadConfig({ enableAuth: true }));
    console.log('Initial SuperAdmin account created.');
  } catch (error) {
    console.error(error instanceof DevAdminError ? error.message : 'SuperAdmin bootstrap failed.');
    process.exitCode = 1;
  }
}

if (require.main === module) void main();

module.exports = bootstrapAdmin;
