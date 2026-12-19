const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = "verification-route-test-secret";

const service = require("./verification.service");
const verificationRoutes = require("./verification.routes");

const adminToken = jwt.sign(
  { id: "507f1f77bcf86cd799439011", role: "aidlyAdmin" },
  process.env.JWT_SECRET
);
const applicationId = "507f1f77bcf86cd799439012";
const app = express();
app.use(express.json());
app.use("/api/verification", verificationRoutes);

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

async function request(path, { method = "GET", body, authenticated = true } = {}) {
  const headers = {};
  if (authenticated) headers.authorization = `Bearer ${adminToken}`;
  if (body !== undefined) headers["content-type"] = "application/json";

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: await response.json(),
  };
}

function replaceServiceMethod(name, implementation) {
  const original = service[name];
  service[name] = implementation;
  return () => {
    service[name] = original;
  };
}

test("verification routes require an Aidly admin token", async () => {
  const response = await request("/api/verification/overview", {
    authenticated: false,
  });

  assert.equal(response.status, 401);
  assert.deepEqual(response.body, { error: "Token Not Found" });
});

test("overview and sync return service data in the standard envelope", async () => {
  const restoreOverview = replaceServiceMethod("getOverview", async () => ({
    totalApplications: 2,
  }));
  const restoreSync = replaceServiceMethod("syncExistingApplicants", async () => ({
    scanned: 11,
    created: 2,
  }));

  try {
    const overview = await request("/api/verification/overview");
    const sync = await request("/api/verification/sync", { method: "POST" });

    assert.equal(overview.status, 200);
    assert.deepEqual(overview.body, {
      success: true,
      data: { totalApplications: 2 },
    });
    assert.equal(sync.status, 200);
    assert.deepEqual(sync.body, {
      success: true,
      data: { scanned: 11, created: 2 },
    });
  } finally {
    restoreOverview();
    restoreSync();
  }
});

test("list route validates and forwards normalized filters", async () => {
  let receivedQuery;
  const restore = replaceServiceMethod("listApplications", async (query) => {
    receivedQuery = query;
    return { items: [], total: 0, page: query.page, limit: query.limit, totalPages: 0 };
  });

  try {
    const response = await request(
      "/api/verification/applications?page=2&limit=5&providerType=Online-Doctor&status=pending&search=abc"
    );

    assert.equal(response.status, 200);
    assert.deepEqual(receivedQuery, {
      page: 2,
      limit: 5,
      providerType: "online-doctor",
      status: "pending",
      search: "abc",
      fromDate: undefined,
      toDate: undefined,
    });
    assert.deepEqual(response.body, {
      success: true,
      data: { items: [], total: 0, page: 2, limit: 5, totalPages: 0 },
    });

    const invalid = await request(
      "/api/verification/applications?providerType=unknown"
    );
    assert.equal(invalid.status, 400);
    assert.equal(invalid.body.success, false);
  } finally {
    restore();
  }
});

test("detail and review routes return expected success and error envelopes", async () => {
  const record = { _id: applicationId, status: "pending" };
  let reviewArgs;
  const restoreFind = replaceServiceMethod("getApplication", async () => record);
  const restoreReview = replaceServiceMethod(
    "reviewApplication",
    async (...args) => {
      reviewArgs = args;
      return { ...record, status: args[1].status };
    }
  );

  try {
    const detail = await request(`/api/verification/applications/${applicationId}`);
    const review = await request(
      `/api/verification/applications/${applicationId}/review`,
      { method: "PATCH", body: { status: "verified", reviewNote: "Approved" } }
    );

    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body, { success: true, data: record });
    assert.equal(review.status, 200);
    assert.equal(review.body.message, "Application verified successfully.");
    assert.deepEqual(reviewArgs, [
      applicationId,
      { status: "verified", reviewNote: "Approved", rejectionReason: "" },
      "507f1f77bcf86cd799439011",
    ]);

    const invalidId = await request("/api/verification/applications/not-an-id");
    assert.equal(invalidId.status, 400);

    const invalidReview = await request(
      `/api/verification/applications/${applicationId}/review`,
      { method: "PATCH", body: { status: "rejected" } }
    );
    assert.equal(invalidReview.status, 400);
  } finally {
    restoreFind();
    restoreReview();
  }
});

test("service not-found and review-conflict errors preserve their status codes", async () => {
  const restoreFind = replaceServiceMethod("getApplication", async () => {
    const error = new Error("Verification application not found.");
    error.statusCode = 404;
    throw error;
  });
  const restoreReview = replaceServiceMethod("reviewApplication", async () => {
    const error = new Error("This application has already been verified.");
    error.statusCode = 409;
    throw error;
  });

  try {
    const detail = await request(`/api/verification/applications/${applicationId}`);
    const review = await request(
      `/api/verification/applications/${applicationId}/review`,
      { method: "PATCH", body: { status: "rejected", rejectionReason: "Not valid" } }
    );

    assert.equal(detail.status, 404);
    assert.deepEqual(detail.body, {
      success: false,
      message: "Verification application not found.",
    });
    assert.equal(review.status, 409);
    assert.equal(review.body.success, false);
  } finally {
    restoreFind();
    restoreReview();
  }
});
