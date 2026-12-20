const { z } = require('zod');

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
const bcryptPassword = z.string().min(1).refine(value => Buffer.byteLength(value, 'utf8') <= 72);
const strongPassword = bcryptPassword.refine(value =>
  [...value].length >= 15 && new Set(value.toLowerCase().replace(/\s/g, '')).size >= 8);
const loginBody = z.strictObject({ email, password: bcryptPassword });

module.exports = { email, bcryptPassword, strongPassword, loginBody };
