const { z } = require('zod');

const relativePath = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/;
const MAX_BYTES = 1024 * 1024;

async function readJson(response) {
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error('Upstream response limit exceeded');
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

function createUserServiceClient(config, {
  authorize, fetchImpl = globalThis.fetch, logger, timeoutMs = 5000,
} = {}) {
  if (config.userIntegrationEnabled !== true || !config.internalApiKey || typeof authorize !== 'function') {
    throw new Error('User-service integration requires an approved authentication contract');
  }
  const base = URL.parse(config.userApiUrl);
  if (!base || !['http:', 'https:'].includes(base.protocol) ||
      base.username || base.password || base.search || base.hash ||
      (base.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))) {
    throw new Error('Invalid User-service base URL');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) {
    throw new Error('Invalid User-service timeout');
  }
  base.pathname = base.pathname.replace(/\/?$/, '/');

  return async function get(path, { requestId, signal } = {}) {
    if (typeof path !== 'string' || !relativePath.test(path) || path.length > 256) {
      throw new Error('Invalid User-service relative path');
    }
    const correlation = z.uuid().safeParse(requestId);
    const deadline = AbortSignal.timeout(timeoutMs);
    const requestSignal = signal ? AbortSignal.any([deadline, signal]) : deadline;
    try {
      requestSignal.throwIfAborted();
      // The adapter belongs to the approved service contract. No default header is assumed.
      const auth = authorize(config.internalApiKey);
      const headers = new Headers(auth);
      if (![...headers].length ||
          [...headers].some(([name]) => name !== 'authorization' && !/^x-[a-z0-9-]+$/.test(name))) {
        throw new Error('Invalid User-service authentication headers');
      }
      headers.set('Accept', 'application/json');
      if (correlation.success) headers.set('X-Request-Id', correlation.data);
      const response = await fetchImpl(new URL(path, base), { headers, signal: requestSignal, redirect: 'error' });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error('User-service rejected the request');
      }
      return await readJson(response);
    } catch {
      const timedOut = deadline.aborted && !signal?.aborted;
      logger?.warn({ statusCode: timedOut ? 504 : 502 }, 'User-service request failed');
      const error = new Error(timedOut ? 'User service timed out' : 'User service unavailable');
      error.type = timedOut ? 'user-service.timeout' : 'user-service.unavailable';
      throw error;
    }
  };
}

module.exports = createUserServiceClient;
