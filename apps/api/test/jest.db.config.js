/**
 * The database tests (`*.db.spec.ts`), each worker on its own copy of the database (`db/worker-database.js`).
 * @type {import('jest').Config}
 */
module.exports = {
  ...require('./jest.config.js'),
  testRegex: '\\.db\\.spec\\.ts$',
  globalSetup: '<rootDir>/test/db/global-setup.js',
  globalTeardown: '<rootDir>/test/db/global-teardown.js',
  testSequencer: '<rootDir>/test/db/slowest-first.js',
  setupFiles: ['<rootDir>/test/db/use-copy.js'],
};
