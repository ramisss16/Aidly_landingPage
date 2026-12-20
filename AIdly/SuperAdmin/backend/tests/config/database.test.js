const assert = require('node:assert/strict');
const { afterEach, beforeEach, mock, test } = require('node:test');
const { connection } = require('mongoose');

const config = {
  nodeEnv: 'development',
  mongodbUri: 'mongodb://synthetic:credential-marker@database.invalid/uri_default',
  mongodbDbName: 'aidly_superadmin_test',
};

const successfulOpen = async () => { connection.emit('connected'); };
const successfulClose = async () => { connection.emit('disconnected'); };
let openBehavior = successfulOpen;
let closeBehavior = successfulClose;

// Install the fakes before requiring the module so an import-time open cannot reach MongoDB.
const open = mock.method(connection, 'openUri', (...args) => openBehavior(...args));
const close = mock.method(connection, 'close', (...args) => closeBehavior(...args));
const { connectDatabase, disconnectDatabase, getDatabaseStatus } = require('../../src/config/database');
const importOpenCount = open.mock.callCount();

beforeEach(() => {
  open.mock.resetCalls();
  close.mock.resetCalls();
});

afterEach(async () => {
  openBehavior = successfulOpen;
  closeBehavior = successfulClose;
  await disconnectDatabase();
});

test('import does not open a connection', () => {
  assert.equal(importOpenCount, 0);
  assert.equal(getDatabaseStatus().state, 'disconnected');
});

test('opens one connection with an explicit database name, timeouts and a bounded pool', async () => {
  const status = await connectDatabase(config);
  assert.deepEqual(status, { state: 'connected', connected: true, hasError: false });
  assert.equal(open.mock.callCount(), 1);
  assert.deepEqual(open.mock.calls[0].arguments, [config.mongodbUri, {
    dbName: config.mongodbDbName,
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 5000,
    minPoolSize: 0,
    maxPoolSize: 10,
    autoIndex: true,
    autoCreate: true,
  }]);
});

test('requires an explicit database name before calling Mongoose', async () => {
  await assert.rejects(connectDatabase({ ...config, mongodbDbName: '' }), /explicit database name/);
  assert.equal(open.mock.callCount(), 0);
});

test('duplicate calls reuse the live connection', async () => {
  await connectDatabase(config);
  await connectDatabase(config);
  assert.equal(open.mock.callCount(), 1);
});

test('concurrent calls share a single startup promise', async () => {
  const first = connectDatabase(config);
  const second = connectDatabase(config);
  assert.equal(first, second);
  assert.equal(getDatabaseStatus().state, 'connecting');
  await first;
  assert.equal(open.mock.callCount(), 1);
});

test('failed startup reports a safe error and a subsequent call retries', async () => {
  openBehavior = async () => {
    connection.emit('error', new Error(config.mongodbUri));
    throw new Error(config.mongodbUri);
  };
  await assert.rejects(connectDatabase(config), error => {
    assert.equal(error.message, 'Database connection failed');
    assert.equal(error.cause, undefined);
    assert.ok(!error.stack.includes('credential-marker'));
    return true;
  });
  assert.deepEqual(getDatabaseStatus(), { state: 'disconnected', connected: false, hasError: true });
  assert.ok(!JSON.stringify(getDatabaseStatus()).includes('database.invalid'));
  openBehavior = successfulOpen;
  assert.deepEqual(await connectDatabase(config), { state: 'connected', connected: true, hasError: false });
  assert.equal(open.mock.callCount(), 2);
});

test('status follows errors and topology changes without opening a second client', async () => {
  await connectDatabase(config);
  connection.emit('error', new Error(config.mongodbUri));
  assert.equal(getDatabaseStatus().hasError, true);
  connection.emit('disconnected');
  assert.deepEqual(await connectDatabase(config), { state: 'disconnected', connected: false, hasError: true });
  assert.equal(open.mock.callCount(), 1);
  connection.emit('connected');
  assert.deepEqual(getDatabaseStatus(), { state: 'connected', connected: true, hasError: false });
});

test('disconnection is safe, idempotent and shares the in-flight close', async () => {
  await disconnectDatabase();
  assert.equal(close.mock.callCount(), 0);
  await connectDatabase(config);
  const first = disconnectDatabase();
  assert.equal(disconnectDatabase(), first);
  assert.equal(getDatabaseStatus().state, 'disconnecting');
  assert.deepEqual(await first, { state: 'disconnected', connected: false, hasError: false });
  await disconnectDatabase();
  assert.equal(close.mock.callCount(), 1);
});

test('shutdown waits for an in-flight connection and rejects new starts during close', async () => {
  let finishOpening;
  openBehavior = () => new Promise(resolve => {
    finishOpening = () => {
      connection.emit('connected');
      resolve();
    };
  });
  const startup = connectDatabase(config);
  await Promise.resolve();
  const shutdown = disconnectDatabase();
  await assert.rejects(connectDatabase(config), /shutdown is in progress/);
  assert.equal(close.mock.callCount(), 0);
  finishOpening();
  await startup;
  assert.equal((await shutdown).state, 'disconnected');
  assert.equal(close.mock.callCount(), 1);
});

test('failed close omits driver details and allows a close retry', async () => {
  await connectDatabase(config);
  closeBehavior = async () => { throw new Error(config.mongodbUri); };
  await assert.rejects(disconnectDatabase(), error => {
    assert.equal(error.message, 'Database disconnection failed');
    assert.equal(error.cause, undefined);
    return true;
  });
  closeBehavior = successfulClose;
  await disconnectDatabase();
  assert.equal(close.mock.callCount(), 2);
});

test('production disables automatic index and collection creation', async () => {
  await connectDatabase({ ...config, nodeEnv: 'production' });
  const [, options] = open.mock.calls[0].arguments;
  assert.equal(options.autoIndex, false);
  assert.equal(options.autoCreate, false);
});

test('reopening does not add another set of Mongoose event listeners', async () => {
  const events = ['connected', 'disconnected', 'error'];
  const before = events.map(event => connection.listenerCount(event));
  await connectDatabase(config);
  await disconnectDatabase();
  await connectDatabase(config);
  assert.deepEqual(events.map(event => connection.listenerCount(event)), before);
});
