const assert = require('node:assert/strict');
const { test } = require('node:test');
const request = require('supertest');
const createApp = require('../src/app');
const { createLogger } = require('../src/config/logger');

const config = { frontendUrl: 'http://localhost:5174', logLevel: 'silent' };
const healthy = () => ({ connected: true, state: 'connected', host: 'synthetic.internal' });
const healthPath = '/api/v1/health';

test('health returns a safe success response when the database is connected', async () => {
  const response = await request(createApp(config, { databaseStatus: healthy }))
    .get(healthPath)
    .expect(200)
    .expect('Cache-Control', 'no-store')
    .expect('X-Content-Type-Options', 'nosniff');
  assert.deepEqual(response.body, {
    success: true,
    message: 'SuperAdmin API is healthy',
    data: { service: 'aidly-superadmin-backend', database: 'connected' },
  });
  assert.equal(response.headers['x-powered-by'], undefined);
});

test('health returns 503 when MongoDB is unavailable', async () => {
  const databaseStatus = () => ({ connected: false, state: 'connecting' });
  await request(createApp(config, { databaseStatus }))
    .get(healthPath)
    .expect(503, { success: false, message: 'Database unavailable' });
});

test('unknown routes return the standard JSON 404', async () => {
  await request(createApp(config, { databaseStatus: healthy }))
    .get('/unknown')
    .expect(404, { success: false, message: 'Route not found' });
});

test('internal errors and sensitive request data stay out of responses and logs', async () => {
  const lines = [];
  const logger = createLogger('info', { write: line => lines.push(line) });
  const databaseStatus = () => { throw new Error('synthetic-driver-credential'); };
  const response = await request(createApp(config, { databaseStatus, logger }))
    .get(healthPath + '?token=synthetic-query-token')
    .set('Authorization', 'Bearer synthetic-auth-value')
    .set('Cookie', 'sid=synthetic-cookie-value')
    .send({ password: 'synthetic-body-password' })
    .expect(500, { success: false, message: 'Internal server error' });

  assert.equal(lines.length, 1);
  const log = JSON.parse(lines[0]);
  assert.match(response.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  assert.deepEqual(log.req, { method: 'GET', id: response.headers['x-request-id'] });
  assert.equal(log.res.statusCode, 500);
  assert.ok(!lines[0].includes('synthetic-'));
});

test('logger redacts sensitive fields in structured metadata', () => {
  const lines = [];
  const logger = createLogger('info', { write: line => lines.push(line) });
  logger.info({
    req: { headers: { authorization: 'synthetic-auth', cookie: 'synthetic-cookie' } },
    res: { headers: { 'set-cookie': 'synthetic-set-cookie' } },
    body: { password: 'synthetic-password', token: 'synthetic-token', secret: 'synthetic-secret' },
  }, 'Redaction probe');
  assert.equal(JSON.parse(lines[0]).msg, 'Redaction probe');
  assert.ok(!lines[0].includes('synthetic-'));
});

test('allows the configured browser origin and credentials on CORS preflight', async () => {
  await request(createApp(config, { databaseStatus: healthy }))
    .options(healthPath)
    .set('Origin', config.frontendUrl)
    .set('Access-Control-Request-Method', 'GET')
    .expect('Access-Control-Allow-Origin', config.frontendUrl)
    .expect('Access-Control-Allow-Credentials', 'true')
    .expect(204);
});

test('rejects a different browser origin without CORS headers', async () => {
  const response = await request(createApp(config, { databaseStatus: healthy }))
    .get(healthPath)
    .set('Origin', 'https://unapproved.invalid')
    .expect(403, { success: false, message: 'Origin not allowed' });
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.equal(response.headers['access-control-allow-credentials'], undefined);
});

test('malformed and oversized JSON return safe client errors', async () => {
  const api = request(createApp(config, { databaseStatus: healthy }));
  await api.post(healthPath)
    .type('json')
    .send('{"password":"synthetic-invalid-json"')
    .expect(400, { success: false, message: 'Invalid JSON body' });
  await api.post(healthPath)
    .send({ value: 'x'.repeat(100 * 1024) })
    .expect(413, { success: false, message: 'Request body too large' });
});
