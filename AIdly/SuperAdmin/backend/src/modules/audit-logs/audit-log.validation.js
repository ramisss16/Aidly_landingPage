const { z } = require('zod');
const { objectId, pagination } = require('../../utils/validation');
const identifier = z.string().max(80).regex(/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*){0,3}$/);
const outcome = z.enum(['success', 'failure', 'denied']);
const status = z.enum(['ACTIVE', 'SUSPENDED']);
const empty = z.strictObject({});
const metadataByAction = {
  'auth.login': empty,
  'auth.logout': empty,
  'auth.refresh-reuse': empty,
  'auth.sessions-revoked': z.strictObject({ reason: z.enum(['suspension', 'role-change', 'password-reset', 'recovery', 'rotation-limit']) }),
  'employees.create': z.strictObject({ roleId: objectId }),
  'employees.update': z.strictObject({ fields: z.array(z.enum(['name', 'email'])).min(1).max(2) }),
  'employees.suspend': z.strictObject({ previousStatus: status, status }),
  'employees.reactivate': z.strictObject({ previousStatus: status, status }),
  'employees.assign-role': z.strictObject({ previousRoleId: objectId, roleId: objectId }),
  'employees.reset-password': empty,
  'authorization.permission-denied': z.strictObject({ permission: identifier }),
  'authorization.employee-write-denied': z.strictObject({ operation: z.enum(['create', 'update', 'status', 'role', 'reset-password']) }),
};
const actions = Object.keys(metadataByAction);
const event = z.strictObject({
  action: z.enum(actions), outcome,
  actorId: objectId.nullable().default(null),
  actorRole: z.string().max(64).regex(/^[A-Z][A-Z0-9_]*$/).nullable().default(null),
  targetType: z.enum(['employee', 'session']).nullable().default(null),
  targetId: objectId.nullable().default(null),
  requestId: z.uuid().nullable().default(null),
  metadata: z.unknown().optional(),
});
const list = z.strictObject({
  page: pagination(10000, 1), limit: pagination(100, 20),
  module: identifier.optional(), action: z.enum(actions).optional(), outcome: outcome.optional(),
  actorId: objectId.optional(), targetId: objectId.optional(),
  from: z.iso.datetime().optional(), to: z.iso.datetime().optional(),
}).refine(value => !value.from || !value.to || Date.parse(value.from) <= Date.parse(value.to));

function parseEvent(input) {
  const record = event.parse(input);
  return {
    ...record,
    module: record.action.split('.')[0],
    metadata: metadataByAction[record.action].parse(record.metadata ?? {}),
  };
}

module.exports = { parseEvent, objectId, list };
