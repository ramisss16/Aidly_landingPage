# Aidly SuperAdmin backend

See [AGENTS.md](AGENTS.md) for ownership and integration boundaries.

## Audit logs

The audit service appends to `audit_logs`. Records contain the event timestamp, module, action, outcome, optional actor employee ID and role code snapshot, optional target type and ID, server-generated request ID, and an action-specific metadata object. Identity snapshots and references are retained independently of subsequent role or employee changes. IP addresses and user agents are excluded to minimize collection.

Indexes support descending timestamp and ID order, with compound indexes for module, action, outcome, actor ID and target ID. Development uses the existing automatic index configuration. Provision the collection and indexes explicitly before deploying with automatic creation disabled. Audit records have no TTL. Application-level append-only behavior does not provide database-level immutability.

Actions use a module prefix and a kebab-case operation. Current actions are `auth.login`, `auth.logout`, `auth.refresh-reuse`, `auth.sessions-revoked`, `employees.create`, `employees.update`, `employees.suspend`, `employees.reactivate`, `employees.assign-role`, `employees.reset-password`, `authorization.permission-denied`, and `authorization.employee-write-denied`.

Employee transactions call `recordAudit(event, { session, logger })` after the mutation and before commit. Errors abort the operation, and MongoDB can retry labeled transaction errors. Repeated status or role requests without a change produce no audit record. Session revocations caused by employee mutations share their transaction. Login, logout, refresh-reuse, and denial observations are best effort and do not change the security response. The process permits four in-flight observations and up to 60 failed or denied observations per minute. It drops excess observations without queuing. Failed writes emit a static warning. Authentication cookies, passwords, hashes, tokens, request bodies, credential headers and medical data are excluded. Profile updates record only changed field names.

Future modules must register an action and a typed metadata schema before calling the service. Pass trusted actor IDs, stable role codes, IDs for targets and the request ID. Construct metadata from approved fields. Avoid forwarding complete objects or request data. Use the same transaction session when an audit record must commit with a mutation.

### API

Both endpoints require a current SuperAdmin employee session and `audit-logs.view`.

- `GET /api/v1/audit-logs` accepts `page`, `limit` (1–100), `module`, `action`, `outcome`, `actorId`, `targetId`, and inclusive UTC ISO timestamps `from` and `to`. Results are newest first and return `data.records` and `data.pagination`.
- `GET /api/v1/audit-logs/:id` returns one record in `data`. IDs are MongoDB ObjectIds. A missing record returns 404, invalid parameters return 400, and missing authentication or permission returns 401 or 403.

For example, request `GET /api/v1/audit-logs?action=employees.update&outcome=success&limit=10`. An example sanitized detail response follows.

```json
{
  "success": true,
  "message": "Audit record details",
  "data": {
    "_id": "000000000000000000000003",
    "actorId": "000000000000000000000001",
    "actorRole": "SUPER_ADMIN",
    "action": "employees.update",
    "module": "employees",
    "targetType": "employee",
    "targetId": "000000000000000000000002",
    "outcome": "success",
    "metadata": {"fields": ["name"]},
    "requestId": "6f065325-3439-4fbf-818d-9d7c1e1efee9",
    "timestamp": "2026-12-20T10:00:00.000Z"
  }
}
```

Compare the mutation response's `X-Request-Id` header with the stored audit request ID. Client-supplied IDs are ignored.

## User service

The User-service client is unmounted and disabled by default. It requires validated integration configuration and an approved authentication adapter. The User backend must confirm its route and authentication contracts before wiring the client. Requests use a configured base, safe relative paths, a bounded response size, an abort signal and no redirects. The client propagates a valid correlation ID and maps upstream errors to generic 502 or 504 responses. It does not expose the upstream body on failures. HTTP is limited to configured loopback development targets. Tests inject a fetch implementation.

## Postman smoke test

1. In an approved development environment, run `npm start` and log in using the existing account. Confirm the response carries `X-Request-Id`.
2. Change a dedicated test employee's display name, then filter audit records by `employees.update` and that employee's ID. Match request IDs and check that metadata contains the changed field name.
3. Fetch the returned audit ID and compare it with the list entry. Try an invalid ID and a valid missing ID to verify 400 and 404.
4. Send the audit GET without authentication and with a test employee that lacks `audit-logs.view`. Expect 401 and 403 respectively. Confirm the authenticated denial is visible to an authorized account.
5. Run `npm test` for the offline suite covering employee transactions and session audit events.

Production startup remains blocked. The offline suite uses mocked transactions. Live transaction verification and database-level audit integrity controls remain deployment work.


## Project and architecture

This Express and Mongoose service handles Aidly's internal SuperAdmin employees, roles, permissions, sessions, and audit records. In the `AIdly/` monorepo, `SuperAdmin/backend` serves `SuperAdmin/frontend`. The separate `User/backend` and `User/frontend` own the user-facing application. SuperAdmin models and credentials belong in a dedicated MongoDB database. User-owned data is available only through approved User-service APIs.

See the [frontend integration guide](docs/frontend-integration.md) for browser behavior and the [backend integration guide](docs/backend-integration.md) for module interfaces.

## Local setup

Use Node.js `^22.12.0`, npm, and a development MongoDB replica set or Atlas database that supports transactions. All commands in this README run from `AIdly/SuperAdmin/backend`.

```powershell
npm ci
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
npm start
```

Copy the example only for a new setup. Fill in the local configuration before starting. An existing `.env` can be used as-is once validated. Shell environment variables override the file. `npm run dev` uses Nodemon. With the default port, `GET http://127.0.0.1:5000/api/v1/health` reports MongoDB connectivity. The development server binds to IPv4 loopback.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Use `development` locally. `test` and `production` are recognized. Production startup is blocked. |
| `PORT` | HTTP port. The example uses `5000`. |
| `MONGODB_URI` | MongoDB connection URI for the approved development deployment. |
| `MONGODB_DB_NAME` | Explicit SuperAdmin database name. Development admin scripts require exactly `aidly_superadmin_dev`. |
| `FRONTEND_URL` | Exact HTTP(S) browser origin, including port when applicable, with no path. |
| `JWT_ACCESS_SECRET` | Unique signing secret of at least 32 UTF-8 bytes, required at startup. |
| `JWT_ACCESS_EXPIRY` | Access JWT lifetime from one second to 15 minutes with authentication enabled. The example uses `15m`. |
| `REFRESH_TOKEN_TTL_DAYS` | Absolute session lifetime in whole days from 1 to 90. The example uses 7. |
| `USER_API_URL` | Configured User-service base URL. The integration stays disabled pending the approved contract. |
| `INTERNAL_API_KEY` | Separate internal credential for the future approved User-service adapter. Leave unset for ordinary development. |
| `LOG_LEVEL` | Pino level. Valid values are `trace`, `debug`, `info`, `warn`, `error`, `fatal`, and `silent`. |

## Development account operations

All three commands validate development mode and the explicit `aidly_superadmin_dev` database. Each writes to the configured database and is intended for explicit invocation against an approved development target.

- `npm run bootstrap:admin` interactively seeds the system roles and permission catalog and creates the first active SuperAdmin. Enter a name, email, and masked password. The command refuses an existing SuperAdmin.
- `npm run sync:dev-permissions` adds missing catalog entries and grants to existing system roles while preserving existing grants. It can be rerun.
- `npm run recover:admin-password` prompts for the existing SuperAdmin's email and a masked replacement password. It updates the existing account and revokes its sessions.

Bootstrap and recovery passwords require at least 15 characters, at least eight distinct case-insensitive non-whitespace characters, and at most 72 UTF-8 bytes.

## Implemented API inventory

Paths are relative to `/api/v1`. The [frontend integration guide](docs/frontend-integration.md) contains the payloads and status codes.

| Method and path | Authentication and permission |
| --- | --- |
| `GET /health` | Public database connectivity check |
| `POST /auth/login` | Employee credentials |
| `POST /auth/refresh` | Refresh cookie and CSRF request header |
| `POST /auth/logout` | CSRF request header and refresh cookie when present |
| `GET /auth/me` | Bearer access token |
| `POST /employees` | `employees.create` and `roles.assign` |
| `GET /employees`, `GET /employees/:id` | `employees.view` |
| `PATCH /employees/:id` | `employees.update` |
| `PATCH /employees/:id/status` | `employees.suspend` |
| `PATCH /employees/:id/role` | `roles.assign` |
| `POST /employees/:id/reset-password` | `employees.reset-password` |
| `GET /roles` | `roles.view` |
| `GET /audit-logs`, `GET /audit-logs/:id` | `audit-logs.view` |

## System role and permission matrix

This is the bootstrap and sync catalog. Effective grants come from the database.

| Permission keys | SUPER_ADMIN | VERIFICATION_OFFICER |
| --- | --- | --- |
| `dashboard.view` | Yes | Yes |
| `verification.view`, `verification.approve`, `verification.reject`, `verification.request-correction` | Yes | Yes |
| `employees.view`, `employees.create`, `employees.update`, `employees.suspend`, `employees.reset-password` | Yes | — |
| `roles.view`, `roles.assign` | Yes | — |
| `financial.view`, `audit-logs.view` | Yes | — |

Dashboard, verification, and financial permissions are catalog entries. This backend foundation implements the routes listed above.

## Verification and release requirements

Use `npm test` for offline tests and `npm audit --omit=dev` for the production dependency audit. To check JavaScript syntax on PowerShell, run the following from the backend directory.

```powershell
Get-ChildItem src,scripts,tests -Recurse -Filter *.js -File | ForEach-Object {
  node --check $_.FullName
  if ($LASTEXITCODE -ne 0) { throw 'JavaScript syntax check failed.' }
}
```

Keep local credentials out of Git. Run write scripts only against the approved development database. Production release requires isolated MongoDB verification of transaction rollback, concurrent last-admin protection, refresh rotation and session invalidation, plus explicit index provisioning. Review rate limiting across instances and audit retention and integrity before lifting the production block. User-service activation requires an approved endpoint and internal authentication contract.
