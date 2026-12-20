const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { mongo } = require('mongoose');
const { z } = require('zod');

const envPath = path.resolve(__dirname, '..', '..', '.env');
const durationUnits = { s: 1, m: 60, h: 3600, d: 86400 };
const systemDatabases = new Set(['admin', 'config', 'local']);

function durationSeconds(value) {
  const duration = /^([1-9][0-9]{0,4})([smhd])$/.exec(value);
  return duration ? Number(duration[1]) * durationUnits[duration[2]] : Infinity;
}

function integerBetween(min, max) {
  return z.string().regex(/^[0-9]+$/).transform(Number).pipe(z.int().min(min).max(max));
}

function isMongoUri(value) {
  if (!/^mongodb(?:\+srv)?:\/\//.test(value) || /\s/.test(value)) return false;
  try {
    // The driver's constructor validates the URI without connecting or resolving DNS.
    new mongo.MongoClient(value);
    return true;
  } catch {
    return false;
  }
}

function isDatabaseName(value) {
  return Buffer.byteLength(value, 'utf8') <= 63 &&
    !/[\s/\\."$<>:|?*\x00-\x1f\x7f]/.test(value) &&
    !systemDatabases.has(value.toLowerCase());
}

function httpUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return null;
  const url = URL.parse(value);
  return url?.hostname && !url.username && !url.password ? url : null;
}

function isSecret(value) {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return Buffer.byteLength(value, 'utf8') >= 32 &&
    value === value.trim() && !/[\x00-\x1f\x7f]/.test(value) &&
    normalized.length > 0 && !/^(.)\1+$/.test(normalized) &&
    !/^(?:change(?:me|this)|replace(?:me|this)|your(?:jwt|secret|apikey|internal)|placeholder|example|sample|dummy|secret|password|todo|notareal|insert(?:secret|key))/.test(normalized);
}

function optionalValue(schema) {
  return z.preprocess(value => value === '' ? undefined : value, schema.optional());
}

const secret = optionalValue(z.string().refine(isSecret));
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: integerBetween(1, 65535),
  MONGODB_URI: z.string().refine(isMongoUri),
  MONGODB_DB_NAME: z.string().min(1).refine(isDatabaseName),
  FRONTEND_URL: z.string().refine(value => {
    const url = httpUrl(value);
    return url !== null && /^https?:\/\/[^/?#]+\/?$/i.test(value);
  }).transform(value => new URL(value).origin),
  JWT_ACCESS_SECRET: secret,
  JWT_ACCESS_EXPIRY: z.string().refine(value => durationSeconds(value) <= 86400),
  REFRESH_TOKEN_TTL_DAYS: integerBetween(1, 90),
  USER_API_URL: optionalValue(z.string().refine(value => {
    const url = httpUrl(value);
    return url !== null && !url.href.includes('#');
  }).transform(value => new URL(value).href)),
  INTERNAL_API_KEY: secret,
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']),
});

const descriptions = {
  NODE_ENV: 'must be development, test, or production',
  PORT: 'must be an integer from 1 to 65535',
  MONGODB_URI: 'must be a valid mongodb:// or mongodb+srv:// URI',
  MONGODB_DB_NAME: 'must be a valid non-system MongoDB database name of at most 63 UTF-8 bytes',
  FRONTEND_URL: 'must be an HTTP or HTTPS origin without credentials, a path, a query, or a fragment',
  JWT_ACCESS_SECRET: 'must be at least 32 UTF-8 bytes and must not be an obvious placeholder',
  JWT_ACCESS_EXPIRY: 'must be a whole number followed by s, m, h, or d, from 1s through 24h',
  REFRESH_TOKEN_TTL_DAYS: 'must be an integer from 1 to 90',
  USER_API_URL: 'must be an HTTP or HTTPS URL without credentials or a fragment',
  INTERNAL_API_KEY: 'must be at least 32 UTF-8 bytes and must not be an obvious placeholder',
  LOG_LEVEL: 'must be trace, debug, info, warn, error, fatal, or silent',
};

function validateEnv(environment, { enableAuth = false, enableUserIntegration = false } = {}) {
  const parsed = schema.safeParse(environment);
  const errors = new Map();
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const name = issue.path[0];
      if (Object.hasOwn(descriptions, name)) errors.set(name, descriptions[name]);
    }
  }

  if (environment?.NODE_ENV === 'production' && httpUrl(environment.FRONTEND_URL)?.protocol === 'http:' &&
      !errors.has('FRONTEND_URL')) {
    errors.set('FRONTEND_URL', 'must use HTTPS in production');
  }
  if (enableAuth === true && !environment?.JWT_ACCESS_SECRET) {
    errors.set('JWT_ACCESS_SECRET', 'is required when authentication is enabled');
  }
  if (enableAuth === true && parsed.success && durationSeconds(parsed.data.JWT_ACCESS_EXPIRY) > 900) {
    errors.set('JWT_ACCESS_EXPIRY', 'must be at most 15 minutes when authentication is enabled');
  }
  if (enableUserIntegration === true) {
    if (!environment?.USER_API_URL) errors.set('USER_API_URL', 'is required when User integration is enabled');
    if (!environment?.INTERNAL_API_KEY) errors.set('INTERNAL_API_KEY', 'is required when User integration is enabled');
  }
  if (!parsed.success || errors.size > 0) {
    const details = [...errors].map(([name, description]) => `${name} ${description}`).join('; ');
    throw new Error(details || 'Environment configuration must be an object');
  }

  const env = parsed.data;
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    mongodbUri: env.MONGODB_URI,
    mongodbDbName: env.MONGODB_DB_NAME,
    frontendUrl: env.FRONTEND_URL,
    authEnabled: enableAuth === true,
    jwtAccessSecret: env.JWT_ACCESS_SECRET,
    jwtAccessExpiry: env.JWT_ACCESS_EXPIRY,
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    userIntegrationEnabled: enableUserIntegration === true,
    userApiUrl: env.USER_API_URL,
    internalApiKey: env.INTERNAL_API_KEY,
    logLevel: env.LOG_LEVEL,
  };
}

function loadConfig(options, externalEnv = process.env) {
  let fileEnv = {};
  try {
    fileEnv = dotenv.parse(fs.readFileSync(envPath));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('SuperAdmin .env could not be read');
  }
  return validateEnv({ ...fileEnv, ...externalEnv }, options);
}

module.exports = { validateEnv, loadConfig };
