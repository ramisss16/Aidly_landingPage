const service = require('./employee.service');
const schemas = require('./employee.validation');
const ApiError = require('../../utils/ApiError');
const apiResponse = require('../../utils/ApiResponse');
const { requestAudit } = require('../audit-logs/audit-log.service');

function parse(schema, input) {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError(400, 'Invalid employee request');
  return result.data;
}

// Pass the verified actor to every write. These service calls are the integration
// points for audit events with actor ID, target ID and operation, omitting credentials.
function actor(req) {
  return { id: req.auth.employee.id, authVersion: req.authVersion, requestId: req.id, logger: req.log };
}

function target(req) {
  return parse(schemas.objectId, req.params.id);
}

async function create(req, res) {
  const employee = await service.createEmployee(actor(req), parse(schemas.create, req.body));
  return res.status(201).json(apiResponse('Employee created', employee));
}

async function list(req, res) {
  return res.json(apiResponse('Employees listed', await service.listEmployees(parse(schemas.list, req.query))));
}

async function details(req, res) {
  return res.json(apiResponse('Employee details', await service.getEmployee(target(req))));
}

async function update(req, res) {
  const employee = await service.updateEmployee(actor(req), target(req), parse(schemas.update, req.body));
  return res.json(apiResponse('Employee updated', employee));
}

async function status(req, res) {
  const employee = await service.setStatus(actor(req), target(req), parse(schemas.status, req.body).status);
  return res.json(apiResponse('Employee status updated', employee));
}

async function role(req, res) {
  const employee = await service.assignRole(actor(req), target(req), parse(schemas.role, req.body).roleId);
  return res.json(apiResponse('Employee role updated', employee));
}

async function resetPassword(req, res) {
  await service.resetPassword(actor(req), target(req), parse(schemas.password, req.body).password);
  return res.json(apiResponse('Employee password reset'));
}

function auditRejected(operation, handler) {
  return async (req, res) => {
    try {
      return await handler(req, res);
    } catch (error) {
      if (error instanceof ApiError && [403, 409].includes(error.statusCode)) {
        const id = schemas.objectId.safeParse(req.params.id);
        requestAudit(req, {
          action: 'authorization.employee-write-denied', outcome: 'denied',
          targetType: 'employee', targetId: id.success ? id.data : null, metadata: { operation },
        });
      }
      throw error;
    }
  };
}

module.exports = {
  list, details, create: auditRejected('create', create), update: auditRejected('update', update),
  status: auditRejected('status', status), role: auditRejected('role', role),
  resetPassword: auditRejected('reset-password', resetPassword),
};
