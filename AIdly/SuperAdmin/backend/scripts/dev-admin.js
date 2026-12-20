const readline = require('node:readline');
const { Writable } = require('node:stream');
const Permission = require('../src/modules/roles-permissions/permission.model');

class DevAdminError extends Error {}

function assertDevDatabase(config) {
  if (config.nodeEnv !== 'development' || config.mongodbDbName !== 'aidly_superadmin_dev') {
    throw new DevAdminError('This command requires development mode and the aidly_superadmin_dev database.');
  }
}

function ask(terminal, prompt) {
  return new Promise((resolve, reject) => {
    const onClose = () => reject(new DevAdminError('Input cancelled.'));
    terminal.once('close', onClose);
    terminal.question(prompt, answer => {
      terminal.removeListener('close', onClose);
      resolve(answer);
    });
  });
}

async function promptForCredentials({ includeName = true } = {}) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new DevAdminError('This command requires an interactive terminal.');
  }
  let masked = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (masked) return done();
      process.stdout.write(chunk, done);
    },
  });
  const terminal = readline.createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  terminal.on('SIGINT', () => terminal.close());
  try {
    const name = includeName ? await ask(terminal, 'Administrator name: ') : undefined;
    const email = await ask(terminal, 'Administrator email: ');
    masked = true;
    process.stdout.write('Administrator password (hidden): ');
    const password = await ask(terminal, '');
    return { name, email, password };
  } finally {
    terminal.close();
    if (masked) process.stdout.write('\n');
  }
}

function ensurePermission(key, session = null) {
  const [module, action] = key.split('.');
  return Permission.findOneAndUpdate(
    { key },
    { $setOnInsert: { name: `${action.replaceAll('-', ' ')} ${module.replaceAll('-', ' ')}`, module } },
    { upsert: true, returnDocument: 'after', runValidators: true, session },
  );
}

module.exports = { DevAdminError, assertDevDatabase, promptForCredentials, ensurePermission };
