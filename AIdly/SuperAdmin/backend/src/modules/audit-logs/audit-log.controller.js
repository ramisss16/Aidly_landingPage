const { list, objectId } = require('./audit-log.validation');
const { listAudit, getAudit } = require('./audit-log.service');
const apiResponse = require('../../utils/ApiResponse');
const ApiError = require('../../utils/ApiError');

function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(400, 'Invalid audit request');
  return result.data;
}

async function index(req, res) {
  res.json(apiResponse('Audit records listed', await listAudit(parse(list, req.query))));
}

async function details(req, res) {
  res.json(apiResponse('Audit record details', await getAudit(parse(objectId, req.params.id))));
}

module.exports = { index, details };
