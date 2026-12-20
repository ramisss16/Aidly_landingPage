const { once } = require('node:events');
const { createServer } = require('node:http');
const createApp = require('./app');
const { loadConfig } = require('./config/env');
const { connectDatabase, disconnectDatabase } = require('./config/database');
const { createLogger } = require('./config/logger');

const SHUTDOWN_TIMEOUT_MS = 15000;
const DEV_HOST = '127.0.0.1';

async function main() {
  let logger = createLogger('info');
  let server;
  let listening;
  let shuttingDown;
  let startupError = 'SuperAdmin configuration is invalid';

  function shutdown() {
    if (shuttingDown) return shuttingDown;
    shuttingDown = (async () => {
      const timeout = setTimeout(() => {
        logger.error('SuperAdmin shutdown timed out');
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);

      try {
        try {
          if (listening) await listening.catch(() => {});
          if (server?.listening) {
            await new Promise((resolve, reject) => {
              server.close(error => error ? reject(error) : resolve());
            });
          }
        } finally {
          await disconnectDatabase();
        }
        clearTimeout(timeout);
      } catch {
        process.exitCode = 1;
        logger.error('SuperAdmin shutdown failed');
        // If a failed close leaves a handle open, the deadline still applies.
        timeout.unref();
      } finally {
        process.removeListener('SIGINT', shutdown);
        process.removeListener('SIGTERM', shutdown);
      }
    })();
    return shuttingDown;
  }

  try {
    const config = loadConfig({ enableAuth: true });
    if (config.nodeEnv === 'production') {
      logger.fatal('Production startup requires complete SuperAdmin authentication and authorization');
      process.exitCode = 1;
      return;
    }

    logger = createLogger(config.logLevel);
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);

    startupError = 'SuperAdmin database startup failed';
    const status = await connectDatabase(config);
    if (shuttingDown) return;
    if (!status.connected) throw new Error(startupError);

    startupError = 'SuperAdmin HTTP startup failed';
    server = createServer(createApp(config, { logger }));
    server.listen(config.port, DEV_HOST);
    listening = once(server, 'listening');
    await listening;
    server.on('error', () => {
      process.exitCode = 1;
      logger.error('SuperAdmin HTTP server failed');
      void shutdown();
    });
    if (!shuttingDown) logger.info({ port: config.port }, 'SuperAdmin HTTP server listening');
  } catch {
    if (!shuttingDown) {
      process.exitCode = 1;
      logger.fatal(startupError);
    }
    await shutdown();
  }
}

if (require.main === module) void main();
