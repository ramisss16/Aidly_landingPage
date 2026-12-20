const { z } = require('zod');
const { email, strongPassword } = require('../auth/auth.validation');

const { objectId, pagination } = require('../../utils/validation');
const name = z.string().trim().min(1).max(120);
const status = z.enum(['ACTIVE', 'SUSPENDED']);
const role = z.strictObject({ roleId: objectId });
const create = role.extend({ name, email, password: strongPassword });
const update = z.strictObject({ name: name.optional(), email: email.optional() })
  .refine(value => Object.keys(value).length > 0);
const list = z.strictObject({
  page: pagination(100000, 1),
  limit: pagination(100, 20),
  search: z.string().trim().max(120).optional(),
  status: status.optional(),
  roleId: objectId.optional(),
  sort: z.enum(['name', 'email', 'createdAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

module.exports = {
  objectId, create, update, list, role,
  status: z.strictObject({ status }),
  password: z.strictObject({ password: strongPassword }),
};
