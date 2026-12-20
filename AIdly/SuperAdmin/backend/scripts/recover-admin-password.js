const { z } = require('zod');
const { loadConfig } = require('../src/config/env');
const { connectDatabase, disconnectDatabase } = require('../src/config/database');
const { email, strongPassword } = require('../src/modules/auth/auth.validation');
const { recoverSuperAdmin } = require('../src/modules/employees/employee.service');
const ApiError = require('../src/utils/ApiError');
const { DevAdminError, assertDevDatabase, promptForCredentials } = require('./dev-admin');

async function main() {
  try {
    const config = loadConfig({ enableAuth: true });
    assertDevDatabase(config);
    const input = z.object({ email, password: strongPassword })
      .safeParse(await promptForCredentials({ includeName: false }));
    if (!input.success) {
      throw new DevAdminError('Enter a valid email and a password with at least 15 characters, 8 distinct non-whitespace characters, and at most 72 UTF-8 bytes.');
    }
    try {
      await connectDatabase(config);
      await recoverSuperAdmin(input.data.email, input.data.password);
    } finally {
      await disconnectDatabase();
    }
    console.log('SuperAdmin password replaced and sessions revoked.');
  } catch (error) {
    console.error(error instanceof DevAdminError || error instanceof ApiError ? error.message : 'Password recovery failed.');
    process.exitCode = 1;
  }
}

if (require.main === module) void main();
