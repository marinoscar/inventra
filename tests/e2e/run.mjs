// Runs the end-to-end test: for each screen size, a fresh database, the built
// API (as a test, with the recorded AI) and the built web app, then Playwright.
//
// Needs: `npm run build` done, POSTGRES_* of a role that may create databases,
// and E2E_S3_ENDPOINT, an S3-compatible server that accepts any key.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createWriteStream, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { serve } from './fixtures/serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '../..');
const api = join(repo, 'apps/api');
const pg = createRequire(join(api, 'package.json'))('pg');

const s3 = process.env.E2E_S3_ENDPOINT;
if (!s3) throw new Error('Set E2E_S3_ENDPOINT to an S3-compatible server, for example http://127.0.0.1:4566');
const PORT = Number(process.env.E2E_PORT ?? 8480);
const API_PORT = Number(process.env.E2E_API_PORT ?? 3480);
const origin = `http://127.0.0.1:${PORT}`;
const bucket = 'inventra-e2e';
const admin = 'admin@example.test';
const results = join(here, 'test-results');
// `--project=phone` runs one size; anything else is passed to Playwright.
const argv = process.argv.slice(2);
const chosen = argv.filter((arg) => arg.startsWith('--project=')).map((arg) => arg.slice(10));
const rest = argv.filter((arg) => !arg.startsWith('--project='));
const projects = chosen.length ? chosen : ['desktop', 'phone'];

const run = (command, argv, options) => {
  const done = spawnSync(command, argv, { stdio: 'inherit', ...options });
  if (done.status !== 0) throw new Error(`${command} ${argv.join(' ')} failed`);
};

async function freshDatabase(name) {
  const client = new pg.Client({ host: process.env.POSTGRES_HOST, port: Number(process.env.POSTGRES_PORT ?? 5432), user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD, database: 'postgres' });
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await client.query(`CREATE DATABASE "${name}"`);
  await client.end();
}

/** The bucket the browser uploads to, and the CORS that lets it. */
async function prepareBucket() {
  const created = await fetch(`${s3}/${bucket}`, { method: 'PUT' });
  if (!created.ok && created.status !== 409) throw new Error(`bucket: ${created.status} ${await created.text()}`);
  const rules = `<CORSConfiguration><CORSRule><AllowedOrigin>${origin}</AllowedOrigin>${['GET', 'PUT', 'POST', 'HEAD'].map((m) => `<AllowedMethod>${m}</AllowedMethod>`).join('')}<AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader></CORSRule></CORSConfiguration>`;
  const cors = await fetch(`${s3}/${bucket}?cors`, { method: 'PUT', body: rules });
  if (!cors.ok) throw new Error(`bucket cors: ${cors.status} ${await cors.text()}`);
}

/** As the administrator: where files go, and AI on with the recorded provider. */
async function configure() {
  const signIn = await fetch(`${origin}/api/auth/test/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: admin, role: 'admin', displayName: 'Sam Example' }) });
  const location = signIn.headers.get('location');
  if (!location) throw new Error(`test sign-in: ${signIn.status} ${await signIn.text()}`);
  const token = new URL(location).searchParams.get('token');
  const call = async (method, path, body) => {
    const res = await fetch(`${origin}/api${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
    return text ? JSON.parse(text).data : undefined;
  };
  await call('PUT', '/admin/storage-config', { provider: 's3', bucket, region: 'us-east-1', endpoint: s3, accessKeyId: 'test', secretAccessKey: 'test-secret', forcePathStyle: true });
  await call('PUT', '/admin/ai/config', { enabled: true, keyPolicy: 'byok', logPromptContent: false, defaults: { allowBackgroundRuns: true }, providers: { recorded: { enabled: true } } });
  await call('POST', '/admin/ai/models/refresh', { provider: 'recorded' });
  // The catalogue is read by a job.
  for (let left = 100; ; left--) {
    const model = (await call('GET', '/admin/ai/models')).items.find((each) => each.modelId === 'recorded-model');
    if (model) return void (await call('PATCH', `/admin/ai/models/${model.id}`, { enabled: true }));
    if (!left) throw new Error('the recorded model did not appear');
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

async function ready(url, child) {
  for (let left = 300; left; left--) {
    if (child.exitCode !== null) throw new Error('the API stopped while starting');
    if (await fetch(url).then((res) => res.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no answer from ${url}`);
}

mkdirSync(results, { recursive: true });
await prepareBucket();
let failed = false;
for (const project of projects) {
  const database = `inventra_e2e_${project}`;
  await freshDatabase(database);
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    POSTGRES_DB: database,
    PORT: String(API_PORT),
    APP_URL: origin,
    GOOGLE_CALLBACK_URL: `${origin}/api/auth/google/callback`,
    INITIAL_ADMIN_EMAIL: admin,
    SECRETS_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    AI_RECORDED_FIXTURES: join(here, 'fixtures/ai'),
    JOBS_POLL_MS: '500',
    OTEL_ENABLED: 'false',
  };
  const npm = { cwd: api, env, stdio: ['ignore', 'ignore', 'inherit'] };
  run('npm', ['run', 'prisma:migrate'], npm);
  run('npm', ['run', 'prisma:seed'], npm);

  const log = createWriteStream(join(results, `api-${project}.log`));
  const server = spawn(process.execPath, ['dist/main.js'], { cwd: api, env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.pipe(log, { end: false });
  server.stderr.pipe(log, { end: false });
  const web = await serve(join(repo, 'apps/web/dist'), PORT, API_PORT);
  try {
    await ready(`${origin}/api/health/live`, server);
    await configure();
    const playwright = spawn(join(here, 'node_modules/.bin/playwright'), ['test', `--project=${project}`, ...rest], { cwd: here, stdio: 'inherit', env: { ...process.env, E2E_PROJECT: project, E2E_ORIGIN: origin, E2E_ADMIN: admin } });
    // Not spawnSync: this process serves the web app while the browser runs.
    const status = await new Promise((resolve) => playwright.on('exit', resolve));
    if (status !== 0) failed = true;
  } finally {
    web.closeAllConnections();
    web.close();
    if (server.exitCode === null) {
      const gone = new Promise((resolve) => server.on('exit', resolve));
      server.kill('SIGTERM');
      const timer = setTimeout(() => server.kill('SIGKILL'), 10_000);
      await gone;
      clearTimeout(timer);
    }
    log.end();
  }
}
process.exit(failed ? 1 : 0);
