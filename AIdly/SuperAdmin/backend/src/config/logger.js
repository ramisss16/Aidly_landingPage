const pino = require('pino');

const secretFields = [
  'authorization', 'cookie', 'cookies', 'signedCookies', '["set-cookie"]',
  '["x-api-key"]', 'password', 'passwordHash', 'token', 'accessToken',
  'refreshToken', 'tokenHashes', 'secret', 'jwtAccessSecret', 'internalApiKey', 'mongodbUri',
];

function createLogger(level, destination) {
  return pino({
    level,
    redact: {
      paths: secretFields.flatMap(field => {
        const separator = field.startsWith('[') ? '' : '.';
        return [field, `*${separator}${field}`, `*.*${separator}${field}`];
      }),
      remove: true,
    },
  }, destination);
}

module.exports = { createLogger };
