const assert = require("node:assert/strict");
const { test } = require("node:test");
const repository = require("../../src/modules/users/user.repository");
const userServiceModule = require("../../src/modules/users/user.service");
const controllerModule = require("../../src/modules/users/user.controller");
const createUserRoutes = require("../../src/modules/users/user.routes");
const {
  USER_ROLES,
  validateListQuery,
  validateUserId,
} = require("../../src/modules/users/user.validation");

const service = userServiceModule.createUserService(repository);
const controller = controllerModule.createUserController(service);

function createResponse() {
  return {
    statusCode: 200,
    body: undefined,
    finished: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      this.finished = true;
      return this;
    },
  };
}

async function callController(handler, req = {}) {
  const res = createResponse();
  await handler(req, res);
  return res;
}

function createFakeExpress() {
  const routes = [];
  const middleware = [];
  const router = {
    use(...handlers) {
      middleware.push(...handlers);
      return this;
    },
    get(path, ...handlers) {
      routes.push({ method: "GET", path, handlers });
      return this;
    },
  };

  return {
    express: { Router: () => router },
    middleware,
    routes,
  };
}

async function runHandlers(handlers, req, res, index = 0) {
  if (index >= handlers.length || res.finished) return;

  let nextCalled = false;
  await new Promise((resolve, reject) => {
    const next = () => {
      nextCalled = true;
      resolve();
    };
    Promise.resolve(handlers[index](req, res, next)).then(resolve, reject);
  });
  if (nextCalled && !res.finished) {
    await runHandlers(handlers, req, res, index + 1);
  }
}

test("overview returns counts consistent with the synthetic dataset", async () => {
  const result = await service.getOverview();
  assert.deepEqual(result, {
    totalUsers: 8,
    activeUsers: 6,
    verifiedUsers: 5,
    pendingVerification: 3,
  });
});

test("listing returns graphic-approved fields and pagination metadata", async () => {
  const query = validateListQuery({ page: "2", limit: "3" });
  const result = await service.listUsers(query.value);

  assert.equal(result.users.length, 3);
  assert.deepEqual(result.pagination, {
    totalRecords: 8,
    totalPages: 3,
    currentPage: 2,
    limit: 3,
  });
  assert.deepEqual(Object.keys(result.users[0]), [
    "userId",
    "name",
    "email",
    "role",
    "organization",
    "status",
  ]);
});

test("search matches partial name and email without interpreting query syntax", async () => {
  const byName = await service.listUsers(
    validateListQuery({ search: "mira kap" }).value
  );
  const byEmail = await service.listUsers(
    validateListQuery({ search: "EXAMPLE.TEST" }).value
  );
  const queryLikeText = await service.listUsers(
    validateListQuery({ search: ".*" }).value
  );

  assert.deepEqual(byName.users.map((user) => user.userId), ["user_1002"]);
  assert.equal(byEmail.pagination.totalRecords, 8);
  assert.equal(queryLikeText.pagination.totalRecords, 0);
});

test("empty search is safe and role filtering can be combined with search", async () => {
  const emptySearch = await service.listUsers(
    validateListQuery({ search: "  " }).value
  );
  const combined = await service.listUsers(
    validateListQuery({ role: "Doctor", search: "rohan" }).value
  );

  assert.equal(emptySearch.pagination.totalRecords, 8);
  assert.deepEqual(combined.users.map((user) => user.userId), [
    "user_1005",
  ]);
});

test("role filtering accepts only roles represented in the existing UI", async () => {
  assert.deepEqual(USER_ROLES, ["Admin", "Doctor", "Patient", "Nurse"]);
  const result = await service.listUsers(
    validateListQuery({ role: "Nurse" }).value
  );
  assert.deepEqual(result.users.map((user) => user.userId), [
    "user_1004",
    "user_1008",
  ]);
});

test("pagination and role query values are validated", () => {
  assert.ok(validateListQuery({ page: "0" }).errors.length > 0);
  assert.ok(validateListQuery({ page: "1.5" }).errors.length > 0);
  assert.ok(validateListQuery({ limit: "101" }).errors.length > 0);
  assert.ok(validateListQuery({ limit: ["2", "3"] }).errors.length > 0);
  assert.ok(validateListQuery({ role: "Root" }).errors.length > 0);
  assert.equal(validateListQuery({ role: "All" }).value.role, undefined);
  assert.ok(validateListQuery({ search: "x".repeat(101) }).errors.length > 0);
});

test("individual details are returned without internal or sensitive fields", async () => {
  const result = await service.getUserDetails("user_1001");
  assert.deepEqual(result, {
    userId: "user_1001",
    name: "Aarav Sharma",
    email: "aarav.sharma@example.test",
    role: "Admin",
    organization: "Aidly Platform",
    status: "Active",
  });

  const injectedService = userServiceModule.createUserService({
    findAll: async () => [],
    findById: async () => ({
      userId: "user_1001",
      name: "Aarav Sharma",
      email: "aarav.sharma@example.test",
      role: "Admin",
      organization: "Aidly Platform",
      status: "Active",
      password: "must-not-escape",
      token: "must-not-escape",
      verified: true,
    }),
  });
  const sanitized = await injectedService.getUserDetails("user_1001");
  assert.equal("password" in sanitized, false);
  assert.equal("token" in sanitized, false);
  assert.equal("verified" in sanitized, false);
});

test("invalid IDs are rejected and missing users return 404", async () => {
  assert.equal(validateUserId("../secrets"), false);
  const invalid = await callController(controller.getUserDetails, {
    params: { id: "../secrets" },
  });
  const missing = await callController(controller.getUserDetails, {
    params: { id: "user_9999" },
  });

  assert.equal(invalid.statusCode, 400);
  assert.equal(missing.statusCode, 404);
});

test("routes require both injected authentication and read authorization", async () => {
  const fake = createFakeExpress();
  const authenticate = (req, res, next) =>
    req.authenticated
      ? next()
      : res.status(401).json({ success: false, message: "Unauthorized." });
  const authorizeRead = (req, res, next) =>
    req.canRead
      ? next()
      : res.status(403).json({ success: false, message: "Forbidden." });

  const router = createUserRoutes({
    express: fake.express,
    authenticate,
    authorizeRead,
    controller,
  });

  assert.equal(router, fake.express.Router());
  assert.deepEqual(fake.routes.map(({ path }) => path), [
    "/users/overview",
    "/users",
    "/users/:id",
  ]);

  const overviewRoute = fake.routes[0];
  const unauthenticated = createResponse();
  await runHandlers(
    [...fake.middleware, ...overviewRoute.handlers],
    { authenticated: false, canRead: false },
    unauthenticated
  );
  assert.equal(unauthenticated.statusCode, 401);

  const unauthorized = createResponse();
  await runHandlers(
    [...fake.middleware, ...overviewRoute.handlers],
    { authenticated: true, canRead: false },
    unauthorized
  );
  assert.equal(unauthorized.statusCode, 403);

  const allowed = createResponse();
  await runHandlers(
    [...fake.middleware, ...overviewRoute.handlers],
    { authenticated: true, canRead: true },
    allowed
  );
  assert.equal(allowed.statusCode, 200);
});

test("routes fail closed when existing middleware is not supplied", () => {
  const fake = createFakeExpress();
  assert.throws(
    () => createUserRoutes({ express: fake.express, authenticate: () => {} }),
    /authentication and User & Access read-permission middleware are required/
  );
});
