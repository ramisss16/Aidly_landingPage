const { z } = require('zod');

const objectId = z.string().length(24).regex(/^[a-f0-9]{24}$/i);

function pagination(max, fallback) {
  return z.string().regex(/^[1-9][0-9]{0,5}$/).transform(Number)
    .pipe(z.number().max(max)).optional().transform(value => value ?? fallback);
}

module.exports = { objectId, pagination };
