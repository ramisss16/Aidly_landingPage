const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { loadConfig, validateEnv } = require('../../src/config/env');

const baseEnv = {
  NODE_ENV: 'development',
  PORT: '5000',
  MONGODB_URI: 'mongodb://superadmin.invalid:27017',
  MONGODB_DB_NAME: 'aidly_superadmin_test',
  FRONTEND_URL: 'http://localhost:5174/',
  JWT_ACCESS_SECRET: '',
  JWT_ACCESS_EXPIRY: '15m',
  REFRESH_TOKEN_TTL_DAYS: '7',
  USER_API_URL: 'http://localhost:3000/api',
  INTERNAL_API_KEY: '',
  LOG_LEVEL: 'debug',
};

test('validates and normalizes development configuration', () => {
  const config = validateEnv({ ...baseEnv, UNRELATED_VARIABLE: 'ignored' });
  assert.deepEqual(config, {
    nodeEnv: 'development',
    port: 5000,
    mongodbUri: baseEnv.MONGODB_URI,
    mongodbDbName: 'aidly_superadmin_test',
    frontendUrl: 'http://localhost:5174',
    authEnabled: false,
    jwtAccessSecret: undefined,
    jwtAccessExpiry: '15m',
    refreshTokenTtlDays: 7,
    userIntegrationEnabled: false,
    userApiUrl: 'http://localhost:3000/api',
    internalApiKey: undefined,
    logLevel: 'debug',
  });
});

test('accepts an Atlas-style URI and an HTTPS production origin without network access', () => {
  const config = validateEnv({
    ...baseEnv,
    NODE_ENV: 'production',
    MONGODB_URI: 'mongodb+srv://superadmin.example.invalid',
    FRONTEND_URL: 'https://admin.example.invalid',
  });
  assert.equal(config.frontendUrl, 'https://admin.example.invalid');
});

const invalidCases = [
  ['missing MongoDB URI', { MONGODB_URI: undefined }, 'MONGODB_URI'],
  ['invalid MongoDB URI scheme', { MONGODB_URI: 'https://example.invalid' }, 'MONGODB_URI'],
  ['malformed MongoDB URI', { MONGODB_URI: 'mongodb://' }, 'MONGODB_URI'],
  ['missing database name', { MONGODB_DB_NAME: undefined }, 'MONGODB_DB_NAME'],
  ['invalid database name', { MONGODB_DB_NAME: 'invalid/name' }, 'MONGODB_DB_NAME'],
  ['system database name', { MONGODB_DB_NAME: 'admin' }, 'MONGODB_DB_NAME'],
  ['out-of-range port', { PORT: '65536' }, 'PORT'],
  ['noninteger port', { PORT: '5e3' }, 'PORT'],
  ['invalid environment', { NODE_ENV: 'staging' }, 'NODE_ENV'],
  ['frontend path', { FRONTEND_URL: 'http://localhost:5174/dashboard/..' }, 'FRONTEND_URL'],
  ['frontend credentials', { FRONTEND_URL: 'http://synthetic:dummy@localhost:5174' }, 'FRONTEND_URL'],
  ['HTTP in production', { NODE_ENV: 'production' }, 'FRONTEND_URL must use HTTPS'],
  ['missing JWT secret with auth enabled', {}, 'JWT_ACCESS_SECRET is required', { enableAuth: true }],
  ['weak JWT secret', { JWT_ACCESS_SECRET: 'short' }, 'JWT_ACCESS_SECRET'],
  ['placeholder JWT secret', { JWT_ACCESS_SECRET: 'replace-me-with-your-jwt-access-secret' }, 'JWT_ACCESS_SECRET'],
  ['token expiry without a unit', { JWT_ACCESS_EXPIRY: '900' }, 'JWT_ACCESS_EXPIRY'],
  ['token expiry above one day', { JWT_ACCESS_EXPIRY: '25h' }, 'JWT_ACCESS_EXPIRY'],
  ['zero refresh token lifetime', { REFRESH_TOKEN_TTL_DAYS: '0' }, 'REFRESH_TOKEN_TTL_DAYS'],
  ['refresh token lifetime above limit', { REFRESH_TOKEN_TTL_DAYS: '91' }, 'REFRESH_TOKEN_TTL_DAYS'],
  ['invalid logging level', { LOG_LEVEL: 'verbose' }, 'LOG_LEVEL'],
  ['invalid User API URL', { USER_API_URL: 'ftp://example.invalid/api' }, 'USER_API_URL'],
  ['missing User API URL with integration enabled', { USER_API_URL: undefined }, 'USER_API_URL is required', { enableUserIntegration: true }],
  ['missing API key with integration enabled', {}, 'INTERNAL_API_KEY is required', { enableUserIntegration: true }],
  ['placeholder API key', { INTERNAL_API_KEY: 'example-internal-api-key-placeholder' }, 'INTERNAL_API_KEY'],
];

for (const [name, overrides, message, options] of invalidCases) {
  test(`rejects ${name}`, () => {
    assert.throws(() => validateEnv({ ...baseEnv, ...overrides }, options), new RegExp(message));
  });
}

test('secrets alone do not enable features', () => {
  const environment = {
    ...baseEnv,
    JWT_ACCESS_SECRET: 'synthetic-jwt-material-Q8c9N2pL7R5v',
    INTERNAL_API_KEY: 'synthetic-api-material-X3v6F2bP8L4w',
  };
  const foundation = validateEnv(environment);
  assert.equal(foundation.authEnabled, false);
  assert.equal(foundation.userIntegrationEnabled, false);

  const enabled = validateEnv(environment, { enableAuth: true, enableUserIntegration: true });
  assert.equal(enabled.authEnabled, true);
  assert.equal(enabled.userIntegrationEnabled, true);
});

test('enabled authentication requires access tokens to expire within 15 minutes', () => {
  const environment = {
    ...baseEnv,
    JWT_ACCESS_SECRET: 'synthetic-jwt-material-Q8c9N2pL7R5v',
    JWT_ACCESS_EXPIRY: '901s',
  };
  assert.throws(() => validateEnv(environment, { enableAuth: true }), /JWT_ACCESS_EXPIRY must be at most 15 minutes/);
});

test('validation errors omit values, including embedded credentials', () => {
  const values = {
    MONGODB_URI: 'mongodb://synthetic:db-password-marker@',
    JWT_ACCESS_SECRET: 'jwt-secret-marker',
    INTERNAL_API_KEY: 'api-key-marker',
    LOG_LEVEL: 'log-level-marker',
  };
  assert.throws(() => validateEnv({ ...baseEnv, ...values }), error => {
    for (const name of Object.keys(values)) assert.ok(error.message.includes(name));
    for (const marker of ['db-password-marker', 'jwt-secret-marker', 'api-key-marker', 'log-level-marker']) {
      assert.ok(!String(error.stack).includes(marker));
    }
    assert.equal(error.cause, undefined);
    return true;
  });
});

test('loader reads the absolute backend path and gives external variables precedence', t => {
  const fileContents = Object.entries(baseEnv).map(([name, value]) => `${name}=${value}`).join('\n');
  const readFile = t.mock.method(fs, 'readFileSync', () => Buffer.from(fileContents));
  const external = { PORT: '5001' };
  const config = loadConfig(undefined, external);
  assert.equal(readFile.mock.callCount(), 1);
  assert.equal(readFile.mock.calls[0].arguments[0], path.resolve(__dirname, '../../.env'));
  assert.equal(config.port, 5001);
  assert.equal(config.mongodbUri, baseEnv.MONGODB_URI);
  assert.deepEqual(external, { PORT: '5001' });
});

test('loader accepts a missing file when the external environment is complete', t => {
  t.mock.method(fs, 'readFileSync', () => {
    throw Object.assign(new Error('synthetic missing file'), { code: 'ENOENT' });
  });
  assert.equal(loadConfig(undefined, baseEnv).port, 5000);
});
