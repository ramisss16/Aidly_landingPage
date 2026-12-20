const mongoose = require('mongoose');

const connection = mongoose.connection;
let opened = false;
let online = false;
let hasError = false;
let opening;
let closing;

connection.on('connected', () => {
  online = true;
  hasError = false;
});
connection.on('disconnected', () => {
  online = false;
});
connection.on('error', () => {
  if (opened || opening) hasError = true;
});

function getDatabaseStatus() {
  let state = online ? 'connected' : 'disconnected';
  if (closing) state = 'disconnecting';
  else if (opening) state = 'connecting';
  return { state, connected: state === 'connected', hasError };
}

function connectDatabase(config) {
  if (closing) return Promise.reject(new Error('Database shutdown is in progress'));
  if (opening) return opening;
  // A previously opened client manages its own reconnection after a topology change.
  if (opened) return Promise.resolve(getDatabaseStatus());

  const { mongodbUri, mongodbDbName, nodeEnv } = config ?? {};
  if (typeof mongodbUri !== 'string' || !mongodbUri ||
      typeof mongodbDbName !== 'string' || !mongodbDbName.trim()) {
    return Promise.reject(new Error('Database URI and explicit database name are required'));
  }

  hasError = false;
  opening = Promise.resolve().then(async () => {
    try {
      await connection.openUri(mongodbUri, {
        dbName: mongodbDbName,
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 5000,
        minPoolSize: 0,
        maxPoolSize: 10,
        autoIndex: nodeEnv !== 'production',
        autoCreate: nodeEnv !== 'production',
      });
      opened = true;
    } catch {
      online = false;
      hasError = true;
      throw new Error('Database connection failed');
    }
  }).finally(() => {
    opening = undefined;
  }).then(getDatabaseStatus);

  return opening;
}

function disconnectDatabase() {
  if (closing) return closing;
  if (!opening && !opened) return Promise.resolve(getDatabaseStatus());

  const pendingConnection = opening;
  closing = Promise.resolve().then(async () => {
    if (pendingConnection) {
      // The connect caller receives its startup error. A failed open needs no close.
      await pendingConnection.catch(() => {});
    }
    if (!opened) return;
    try {
      await connection.close();
      opened = false;
      online = false;
      hasError = false;
    } catch {
      hasError = true;
      throw new Error('Database disconnection failed');
    }
  }).finally(() => {
    closing = undefined;
  }).then(getDatabaseStatus);

  return closing;
}

module.exports = { connectDatabase, disconnectDatabase, getDatabaseStatus };
