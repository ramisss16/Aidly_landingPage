const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const express = require('express');
const request = require('supertest');
const createClient = require('../src/integrations/user-service/user-service.client');
const errorMiddleware = require('../src/middleware/error.middleware');

const config = { userIntegrationEnabled: true, userApiUrl: 'https://user.example.invalid/api', internalApiKey: 'test-key' };
const authorize = key => ({ 'X-Test-Contract': key });

test('the User-service client fails closed without the approved adapter, key or destination', async () => {
  assert.throws(() => createClient(config), /authentication contract/);
  assert.throws(() => createClient({ ...config, internalApiKey: '' }, { authorize }), /authentication contract/);
  for (const userApiUrl of ['file:///tmp/file', 'http://example.invalid', 'https://example.invalid/?key=no']) {
    assert.throws(() => createClient({ ...config, userApiUrl }, { authorize }), /base URL/);
  }
  let calls = 0;
  const client = createClient(config, { authorize, fetchImpl: () => { calls++; } });
  for (const path of ['../staff', '/staff', '//other.invalid', 'https://other.invalid', '%2e%2e/staff', 'staff?a=b']) {
    await assert.rejects(client(path), /relative path/);
  }
  assert.equal(calls, 0);
});

test('User-service outbound requests propagate correlation and credentials only to the configured base', async () => {
  const requestId = randomUUID();
  const client = createClient(config, {
    authorize,
    fetchImpl: async (url, options) => {
      assert.equal(url.href, 'https://user.example.invalid/api/example/resource');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.get('x-test-contract'), 'test-key');
      assert.equal(options.headers.get('x-request-id'), requestId);
      return Response.json({ ok: true });
    },
  });
  assert.deepEqual(await client('example/resource', { requestId }), { ok: true });
});

test('User-service errors and timeouts map safely through the existing error envelope', async () => {
  const logs = [];
  const logger = { warn: (...args) => logs.push(args) };
  const upstream = createClient(config, {
    authorize, logger, fetchImpl: async () => new Response('synthetic sensitive upstream body', { status: 503 }),
  });
  const timeout = createClient(config, {
    authorize, logger, timeoutMs: 10,
    fetchImpl: (_url, { signal }) => new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 1000);
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
    }),
  });
  const app = express();
  app.get('/failure', async () => upstream('resource'));
  app.get('/timeout', async () => timeout('resource'));
  app.use(errorMiddleware);
  await request(app).get('/failure').expect(502, { success: false, message: 'User service unavailable' });
  await request(app).get('/timeout').expect(504, { success: false, message: 'User service timed out' });
  assert.deepEqual(logs.map(args => args[0].statusCode), [502, 504]);
  assert.doesNotMatch(JSON.stringify(logs), /test-key|sensitive upstream body/);
});
