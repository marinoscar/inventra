// The database tests run in parallel, each Jest worker on its own copy of the
// migrated, seeded database, so no file sees another file's rows or locks.
// PostgreSQL copies a database in well under a second (CREATE DATABASE ... TEMPLATE).
const { buildDatabaseUrl } = require('@marinoscar/platform-api/core');
const { Client } = require('pg');

const sourceUrl = () => new URL(process.env.DATABASE_URL || buildDatabaseUrl(process.env));
const nameIn = (url) => decodeURIComponent(url.pathname.slice(1));
const copyOf = (name, worker) => `${name}_worker_${worker}`;

/** Runs `work` connected to the server's `postgres` database: a template may have no connections. */
async function onServer(work) {
  const url = sourceUrl();
  url.pathname = '/postgres';
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    await work(client, nameIn(sourceUrl()));
  } finally {
    await client.end();
  }
}

const dropCopy = (client, name, worker) => client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(copyOf(name, worker))} WITH (FORCE)`);

/** One copy per worker, replacing what an interrupted run left behind. */
async function createCopies(workers) {
  await onServer(async (client, name) => {
    for (let worker = 1; worker <= workers; worker += 1) {
      await dropCopy(client, name, worker);
      try {
        await client.query(`CREATE DATABASE ${client.escapeIdentifier(copyOf(name, worker))} TEMPLATE ${client.escapeIdentifier(name)}`);
      } catch (error) {
        // 55006 object_in_use: PostgreSQL copies a database only while nothing is connected to it.
        if (error.code === '55006') throw new Error(`The database "${name}" is in use. Stop what is connected to it (the API, psql), then run the tests again.`, { cause: error });
        throw error;
      }
    }
  });
}

async function dropCopies(workers) {
  await onServer(async (client, name) => {
    for (let worker = 1; worker <= workers; worker += 1) await dropCopy(client, name, worker);
  });
}

/** Points this worker's tests at its own copy. */
function useCopy() {
  const url = sourceUrl();
  const copy = copyOf(nameIn(url), process.env.JEST_WORKER_ID);
  url.pathname = `/${encodeURIComponent(copy)}`;
  process.env.POSTGRES_DB = copy;
  if (process.env.DATABASE_URL) process.env.DATABASE_URL = url.href;
}

module.exports = { createCopies, dropCopies, useCopy };
