# SuperAdmin frontend integration

The API base is `http://127.0.0.1:5000/api/v1` for the default local backend port. Configure the browser app and API with a consistent hostname. For example, use `http://127.0.0.1:5174` for the app and the API base above, and set `FRONTEND_URL` to that exact app origin. Different ports are cross-origin, and mixing `localhost` and `127.0.0.1` can prevent the browser from sending a Strict cookie.

## Browser session

- Use `credentials: 'include'` for login, refresh, and logout. Login sets the `aidly_superadmin_refresh` cookie. Its scope is `/api/v1/auth`, with `HttpOnly` and `SameSite=Strict`. Production configuration uses `Secure`.
- Send `Authorization: Bearer <access-token>` on protected requests. Keep the access token in memory, restore the session with refresh on app reload, and never log tokens or passwords.
- Send `X-CSRF-Protection: 1` for refresh and logout. The browser origin must match the configured allowed origin. These endpoints use the cookie rather than the access token.
- Share one in-flight refresh promise across concurrent requests and coordinate refresh across tabs. Refresh rotates the cookie. A reused cookie can revoke the whole session. The cookie and session keep their original absolute expiry, while each access token lasts at most 15 minutes.
- On a protected `401`, refresh once, then retry the original request once. On a refresh `401`, clear local session state and return to login. On `403`, show an access-denied state. For refresh or logout, check the CSRF header and configured origin. Refreshing does not grant permissions.
- Load `/auth/me` for route guards and a shared sidebar. Hide links and actions whose permission keys are absent, and check permissions when navigating directly to a protected route. The API independently verifies current grants on every protected request, including requests made outside the UI.

## Response conventions and examples

Success uses `{ "success": true, "message": "...", "data": ... }`. Errors use `{ "success": false, "message": "..." }`. Examples below show the `data` value, use synthetic records, and omit live credentials. The `X-Request-Id` response header is available for support. All paths below are relative to `/api/v1`.

### Authentication

| Method and URL | Permission and request | Success data example | Expected errors |
| --- | --- | --- | --- |
| `POST /auth/login` | Employee email and password. JSON `{"email":"reviewer@example.invalid","password":"<entered-password>"}` | `200` with the identity example below plus `"accessToken":"<access-token>"`. Sets refresh cookie. | `400` invalid input, `401` invalid credentials or inactive access, `403` origin, `429` throttled |
| `GET /auth/me` | Bearer, no extra permission or body | `200` with the identity example below | `401` invalid or revoked authentication, `403` origin |
| `POST /auth/refresh` | Refresh cookie and CSRF header, empty body | `200` with `{"accessToken":"<access-token>"}`. Rotates cookie. | `401` invalid, expired, or revoked session, `403` CSRF or origin, `429` throttled |
| `POST /auth/logout` | CSRF header, refresh cookie if present, empty body | `200` with `{}`. Clears the cookie and revokes an active session if present. | `403` CSRF or origin |

The login and current-employee identity shape is illustrated below.

```json
{
  "employee": {"id":"000000000000000000000001","name":"Example Reviewer","email":"reviewer@example.invalid","lastLoginAt":"2026-01-01T09:00:00.000Z"},
  "role":"VERIFICATION_OFFICER",
  "permissions":["dashboard.view","verification.view","verification.approve","verification.reject","verification.request-correction"]
}
```

### Employees and roles

All routes require Bearer authentication. Across the table, `401` means authentication failed, and `403` covers missing permissions, an unapproved origin, or a protected operation. `:id` and `roleId` use 24-digit hexadecimal ObjectIds. Mutations with bodies use JSON.

| Method and URL | Permission | Request | Success data example | Other expected errors |
| --- | --- | --- | --- | --- |
| `POST /employees` | `employees.create` and `roles.assign` | `{"name":"Example Reviewer","email":"reviewer@example.invalid","password":"<entered-password>","roleId":"000000000000000000000002"}` | `201` with the employee record below | `400` invalid body or role, `409` duplicate email or system role unavailable |
| `GET /employees` | `employees.view` | Optional `page`, `limit`, `search`, `status`, `roleId`, `sort`, `order` query values | `200` with `{"employees":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}` | `400` invalid query |
| `GET /employees/:id` | `employees.view` | Path ID | `200` with the employee record below | `400` invalid ID, `404` missing |
| `PATCH /employees/:id` | `employees.update` | `{"name":"Updated Reviewer"}` or `{"email":"updated@example.invalid"}`, or both | `200` with the employee record and changed fields | `400` invalid body/ID, `404` missing, `409` conflict |
| `PATCH /employees/:id/status` | `employees.suspend` | `{"status":"SUSPENDED"}` or `{"status":"ACTIVE"}` | `200` with the employee record and resulting status | `400` invalid body/ID, `404` missing, `409` last-admin or system role conflict |
| `PATCH /employees/:id/role` | `roles.assign` | `{"roleId":"000000000000000000000002"}` | `200` with the employee record and resulting role | `400` invalid body/ID or role, `404` employee missing, `409` last-admin or system role conflict |
| `POST /employees/:id/reset-password` | `employees.reset-password` | `{"password":"<new-password>"}` | `200` with `{}` | `400` invalid body/ID, `404` missing, `409` system role unavailable |
| `GET /roles` | `roles.view` | No body or required query | `200` with an array of roles. Each has `id`, `name`, `code`, `status`, and a string array `permissions`. Example entry below. | — |

Employee listing defaults to page 1 and limit 20, with a maximum limit of 100. Sort by `createdAt` (default), `name`, or `email`. Order is `desc` (default) or `asc`. Search is a literal name or email substring. Status accepts `ACTIVE` or `SUSPENDED`.

Employee example.

```json
{
  "id":"000000000000000000000001",
  "name":"Example Reviewer",
  "email":"reviewer@example.invalid",
  "status":"ACTIVE",
  "role":{"id":"000000000000000000000002","name":"Verification Officer","code":"VERIFICATION_OFFICER","status":"ACTIVE"},
  "lastLoginAt":null,
  "createdBy":"000000000000000000000003",
  "createdAt":"2026-01-01T09:00:00.000Z",
  "updatedAt":"2026-01-01T09:00:00.000Z"
}
```

Role listing example entry.

```json
{"id":"000000000000000000000002","name":"Verification Officer","code":"VERIFICATION_OFFICER","status":"ACTIVE","permissions":["dashboard.view","verification.approve","verification.reject","verification.request-correction","verification.view"]}
```

Suspension, effective reassignment, and password reset revoke the affected employee's sessions. Reactivation requires a fresh login. The API rejects self-suspension, self-role changes, and administrative self-reset.

### Audit logs

| Method and URL | Permission and request | Success data example | Expected errors |
| --- | --- | --- | --- |
| `GET /audit-logs` | Bearer and `audit-logs.view`. Optional `page`, `limit`, `module`, `action`, `outcome`, `actorId`, `targetId`, `from`, `to` | `200` with `{"records":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":0}}` | `400` invalid query, `401` authentication, `403` permission or origin |
| `GET /audit-logs/:id` | Bearer and `audit-logs.view`. Path ObjectId. | `200` with one audit record, as below | `400` invalid ID, `401` authentication, `403` permission or origin, `404` missing |

Lists are newest first and limit is capped at 100. Supported outcomes are `success`, `failure`, and `denied`. Date filters use inclusive UTC ISO timestamps. Example record.

```json
{"_id":"000000000000000000000004","actorId":"000000000000000000000003","actorRole":"SUPER_ADMIN","action":"employees.update","module":"employees","targetType":"employee","targetId":"000000000000000000000001","outcome":"success","metadata":{"fields":["name"]},"requestId":"6f065325-3439-4fbf-818d-9d7c1e1efee9","timestamp":"2026-01-01T09:00:00.000Z"}
```

Across endpoints, unexpected server errors use the generic `500` envelope. JSON parsing can also reject oversized or unsupported request bodies.
