const verificationPermissions = [
  'dashboard.view',
  'verification.view',
  'verification.approve',
  'verification.reject',
  'verification.request-correction',
];

const permissionKeys = [
  ...verificationPermissions,
  'employees.view',
  'employees.create',
  'employees.update',
  'employees.suspend',
  'employees.reset-password',
  'roles.view',
  'roles.assign',
  'financial.view',
  'audit-logs.view',
];

const superAdmin = { code: 'SUPER_ADMIN', name: 'Super Admin', permissionKeys };
const systemRoles = [
  superAdmin,
  {
    code: 'VERIFICATION_OFFICER',
    name: 'Verification Officer',
    permissionKeys: verificationPermissions,
  },
];

module.exports = { permissionKeys, superAdmin, systemRoles };
