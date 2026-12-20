# SuperAdmin backend integration

Place modules under `src/modules/<feature>/`. Use the existing CommonJS route, controller, service, model, and validation naming conventions as needed. Review ownership in [AGENTS.md](../AGENTS.md). Verification should mount its own routes in the integrating change and reuse the shared middleware, error envelope, correlation ID, and audit service.

## Route protection and request context

Compose `authenticate` before `authorize(permissionKey)`. For example, a verification router can register an approved handler using the existing permission catalog.

```js
const { authenticate } = require('../../middleware/auth.middleware');
const { authorize } = require('../../middleware/permission.middleware');

// router and handlers belong to the verification module.
router.post('/approve', authenticate, authorize('verification.approve'), handlers.approve);
```

The route above illustrates middleware composition. Its URL and handler belong to the verification module. Authentication resolves the current active employee, role, permissions and session. It exposes `req.auth.employee` with `id`, `name`, `email`, and `lastLoginAt`, `req.auth.role` as the role code, and `req.auth.permissions` as an array of permission keys. The separate `req.authVersion` is used internally for security-sensitive writes. Permission denials return `403` with no role bypass.

## Validation, errors, and correlation

`src/utils/validation.js` exports Zod `objectId` and `pagination(max, fallback)`. The latter parses positive decimal query strings, applies the maximum, and supplies a default. Use strict endpoint schemas and pass only parsed data to services. An internal controller can use the existing utilities as follows.

```js
const { objectId } = require('../../utils/validation');
const ApiError = require('../../utils/ApiError');
const apiResponse = require('../../utils/ApiResponse');

async function details(req, res) {
  const id = objectId.safeParse(req.params.id);
  if (!id.success) throw new ApiError(400, 'Invalid resource ID');
  const resource = await service.getDetails(id.data);
  return res.json(apiResponse('Details loaded', resource));
}
```

`service` in the example is the feature's own service. Express forwards rejected async handlers to shared error middleware. Use `ApiError` for safe 4xx messages. Unexpected errors receive a generic 500 envelope. Pino generates `req.id` and returns `X-Request-Id`. Use the server-generated ID for audit and approved upstream requests. Keep request bodies, credentials, and medical data out of logs.

## Audit events and transactions

`recordAudit(event, { session, logger })` is the mandatory write interface. Pass the same Mongoose transaction session used by the domain write. Await the audit write before the transaction callback can return. The existing employee update path follows this pattern.

```js
await recordAudit({
  action: 'employees.update',
  outcome: 'success',
  actorId: req.auth.employee.id,
  actorRole: req.auth.role,
  targetType: 'employee',
  targetId: employeeId,
  requestId: req.id,
  metadata: { fields: ['name'] },
}, { session, logger: req.log });
```

This example assumes an existing transaction and uses an already-registered employee action. Verification-specific events need an approved action, target type when required, and a typed metadata schema registered in audit validation before use. Use `requestAudit(req, event)` for bounded best-effort observations when losing an event is acceptable. It derives actor and request context from the authenticated request. Mandatory audit errors propagate to MongoDB's transaction driver. An external User-service HTTP call cannot share the MongoDB transaction.

## User-service boundary

SuperAdmin owns employee accounts, RBAC, sessions, and its own audit records. The User service owns its application data and business APIs. Verification work must use approved service interfaces for User-owned data. It must not import User models, connect to User collections directly, or duplicate identity, authentication, authorization, or audit logic.

`src/integrations/user-service/user-service.client.js` exports `createUserServiceClient(config, options)`. It requires `config.userIntegrationEnabled`, `config.userApiUrl`, `config.internalApiKey`, and an approved synchronous `options.authorize` adapter that supplies authentication headers. It returns an async GET function with a validated relative path and an optional `{ requestId, signal }` argument. Pass `req.id` for correlation and a caller abort signal when available. The client rejects redirects, bounds timeout and response size, and maps upstream errors through shared middleware to generic `502` or `504` responses.

The client is disabled by default. There is no approved User route or authentication adapter in this foundation. Review those contracts before wiring any verification call. Use injected `fetchImpl` in offline tests.
