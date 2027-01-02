#!/usr/bin/env node
// =============================================================================
// Does search find things? (evals/search/README.md, issue #65)
//
// Starts the API as built, records the invented household in two new households
// of its database through the API, asks the searches of evals/search and scores
// the answers. With `--provider openai` the models are called for real: the
// requests are built and read by the platform's own provider mappers, only the
// transport is `fetch`, and the photos come from the evaluation, not storage.
//
// Needs: npm run build --workspace=api, and a migrated, seeded database in the
// usual POSTGRES_* and secret variables. It removes what it recorded.
//
//   node scripts/eval-search.mjs --provider none --kinds name,facts,absent --require 95
//   OPENAI_API_KEY=... node scripts/eval-search.mjs --provider openai --split tune \
//     --input-price <usd per million> --output-price <usd> --embed-price <usd> --max-cost 0.1
//
// A real run costs money: it is run by hand, never in CI. The key is never
// printed or stored. Prices are given, not built in.
// =============================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { render } from '../evals/search/render.mjs';
import { expected, failures, findPrevious, formatReport, judge, KINDS, PICTURE_KINDS, summarise } from '../evals/search/score.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evals = join(root, 'evals/search');
const require = createRequire(join(root, 'apps/api/package.json'));
const dist = (path) => require(join(root, 'apps/api/dist', path));
const read = (file) => JSON.parse(readFileSync(join(evals, file), 'utf8'));

const USAGE = `Usage: node scripts/eval-search.mjs --provider <none|openai> [options]
  --model <id>          the model that splits sentences and looks at photos (gpt-6-luna)
  --split <tune|held|all>  which searches; default tune, the held third only to confirm
  --kinds <list>        of ${KINDS.join(',')}; default all the provider can answer
  --input-price, --output-price, --embed-price <usd per million>, --max-cost <usd>
                        required for openai
  --require <percent>   fail below this in the first three, or on any thing not owned claimed
  --results <dir>       default evals/search/results
  --no-store            do not write the report`;

class Refused extends Error {}

const { values } = parseArgs({
  options: {
    provider: { type: 'string' },
    model: { type: 'string', default: 'gpt-6-luna' },
    split: { type: 'string', default: 'tune' },
    kinds: { type: 'string' },
    'input-price': { type: 'string' },
    'output-price': { type: 'string' },
    'embed-price': { type: 'string' },
    'max-cost': { type: 'string' },
    require: { type: 'string' },
    results: { type: 'string' },
    'no-store': { type: 'boolean' },
    help: { type: 'boolean' },
  },
});

const number = (name) => {
  const value = Number(values[name]);
  if (values[name] === undefined || !Number.isFinite(value) || value < 0) throw new Refused(`--${name} is required, a number.`);
  return value;
};

/** The client the search context asks, in place of the AI slice's, counting what it costs. */
function openai(model, prices, spend) {
  const o = require('@marinoscar/platform-ai-providers/openai');
  if (!process.env.OPENAI_API_KEY) throw new Refused('Set OPENAI_API_KEY to run against OpenAI.');
  const post = async (path, body, signal) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`${o.OPENAI_DEFAULT_BASE_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: JSON.stringify(body), signal });
      if (response.ok) return response.json();
      const passing = response.status === 429 || response.status >= 500;
      if (!passing || attempt === 3) throw new Error(`The provider answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      await new Promise((done) => setTimeout(done, 2000 * attempt));
    }
  };
  return {
    async embed(asked) {
      const request = { model: asked.model, input: asked.input, dimensions: asked.dimensions };
      const raw = await post('/embeddings', o.toOpenAiEmbeddingRequest(request));
      spend(((raw.usage?.prompt_tokens ?? 0) * prices.embed) / 1e6);
      return o.fromOpenAiEmbeddingResponse(raw, { request });
    },
    async respondStructured({ schema, schemaName, instructions, input, reasoning }, { signal } = {}) {
      const request = { model, instructions, input, structuredOutput: { schema, name: schemaName }, ...(reasoning ? { reasoning } : {}) };
      const raw = await post('/responses', o.toOpenAiRequest(request, o.classifyOpenAiModel(model), new Map()), signal);
      spend(((raw.usage?.input_tokens ?? 0) * prices.input + (raw.usage?.output_tokens ?? 0) * prices.output) / 1e6);
      return o.fromOpenAiResponse(raw, { request });
    },
  };
}

/** On the high side: 300 things embedded once, a small answer a sentence, 13 pictures a photo. */
function estimate(queries, prices) {
  const text = queries.filter((query) => query.q).length;
  const photos = queries.length - text;
  return (30_000 * prices.embed + text * (400 * prices.input + 200 * prices.output) + photos * (7_000 * prices.input + 900 * prices.output)) / 1e6;
}

/** Two new households, each with a person signed in, and how to remove them again. */
async function households(app) {
  const system = app.get(dist('prisma/prisma-system.service.js').PrismaSystemService);
  const run = `${Date.now()}-${process.pid}`;
  const orgs = [];
  const users = [];
  const member = async () => {
    const email = `eval-search-${users.length}-${run}@example.test`;
    await system.runAsSystem('migration-tooling', async (tx) => {
      const org = await tx.organization.create({ data: { name: `Evaluation ${orgs.length} ${run}`, slug: `eval-${orgs.length}-${run}` } });
      orgs.push(org.id);
      const role = await tx.role.findUniqueOrThrow({ where: { name: 'contributor' } });
      const user = await tx.user.create({ data: { email, displayName: 'Evaluation', userSettings: { create: { value: {} } } } });
      await tx.membership.create({ data: { orgId: org.id, userId: user.id, roleId: role.id } });
      users.push(user.id);
    });
    const res = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role: 'contributor' } });
    const token = res.headers.location && new URL(String(res.headers.location)).searchParams.get('token');
    if (!token) throw new Error(`Could not sign in (${res.statusCode}).`);
    return { token, orgId: orgs.at(-1), userId: users.at(-1) };
  };
  const remove = () =>
    system.runAsSystem('migration-tooling', async (tx) => {
      await tx.job.deleteMany({ where: { orgId: { in: orgs } } });
      await tx.organization.deleteMany({ where: { id: { in: orgs } } });
      await tx.user.deleteMany({ where: { id: { in: users } } });
    });
  return { member, remove };
}

const caller = (app, token) => async (method, url, payload) => {
  const res = await app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 300) throw new Error(`${method} ${url}: ${res.statusCode} ${res.body}`);
  return res.json().data;
};

/** Records the household through the API, as the app would; answers which product is which thing. */
async function record(call, household) {
  const property = await call('POST', '/properties', { name: household.property, kind: 'home' });
  const places = new Map();
  for (const name of household.places) places.set(name, (await call('POST', '/places', { propertyId: property.id, parentId: null, name, kind: 'room' })).id);
  const keys = new Map();
  for (const { key, place, quantity, acquiredOn, picture, ...fields } of household.things) {
    const product = await call('POST', '/products', fields);
    keys.set(product.id, key);
    await call('POST', '/lots', { productId: product.id, quantity, placeId: places.get(place), acquiredOn });
  }
  return keys;
}

async function main() {
  if (values.help) return void console.log(USAGE);
  const { provider, split, model } = values;
  if (!['none', 'openai'].includes(provider) || !['tune', 'held', 'all'].includes(split)) throw new Refused(USAGE);
  const ai = provider === 'openai';
  if (ai && process.env.CI) throw new Refused('A real provider is never called from CI.');
  if (!existsSync(join(root, 'apps/api/dist/main.js'))) throw new Refused('Build the API first: npm run build --workspace=api');

  const household = read('household.json');
  const kinds = values.kinds?.split(',') ?? KINDS.filter((kind) => ai || !PICTURE_KINDS.includes(kind));
  if (kinds.some((kind) => !KINDS.includes(kind) || (!ai && PICTURE_KINDS.includes(kind)))) throw new Refused(USAGE);
  const queries = read('queries.json').queries.filter((query) => (split === 'all' || query.split === split) && kinds.includes(query.kind));

  let spent = 0;
  const prices = ai ? { input: number('input-price'), output: number('output-price'), embed: number('embed-price') } : { input: 0, output: 0, embed: 0 };
  const maxCost = ai ? number('max-cost') : 0;
  const expectedCost = estimate(queries, prices);
  console.log(`${queries.length} searches over ${household.things.length} things. Expected cost: about $${expectedCost.toFixed(4)}, limit $${maxCost}.`);
  if (expectedCost > maxCost) throw new Refused('The expected cost is above --max-cost. Nothing was sent.');
  const client = ai ? openai(model, prices, (usd) => (spent += usd)) : null;

  Object.assign(process.env, { NODE_ENV: 'test', TENANCY_MODE: 'multi' });
  require('@nestjs/common').Logger.overrideLogger(['fatal']);
  const app = await dist('main.js').createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const made = await households(app);
  try {
    const home = await made.member();
    const call = caller(app, home.token);
    const keys = await record(call, household);
    const ids = new Map([...keys].map(([id, key]) => [key, id]));
    // A neighbour with a telescope: what another household owns is not owned here.
    await caller(app, (await made.member()).token)('POST', '/products', { name: 'Telescope' });

    const service = (path, name) => app.get(dist(path)[name], { strict: false });
    const search = service('domain/search/search-ai.service.js', 'SearchAi');
    // With no provider the AI is off, whatever this database has configured.
    Object.assign(search, { ai: client ? { forUser: () => client } : undefined });
    const job = { id: crypto.randomUUID(), rateLimitHits: 0, payload: { orgId: home.orgId, userId: home.userId } };
    // Without the person: the reindex would queue the embedding, which would then run twice at once.
    await service('domain/search/search.jobs.js', 'SearchReindexHandler').process({ ...job, payload: { orgId: home.orgId } });
    if (ai) await service('domain/search/search.jobs.js', 'SearchEmbedHandler').process(job);

    // The photo of the search and each thing's one picture, in place of storage.
    let photo;
    const pictures = new Map();
    for (const thing of ai ? household.things.filter((each) => each.picture) : []) pictures.set(ids.get(thing.key), await render(thing.picture));
    const jpeg = (bytes) => ({ mimeType: 'image/jpeg', bytes });
    Object.assign(service('domain/search/photo-search.service.js', 'PhotoSearchService'), {
      evidence: { uploadForModel: async () => jpeg(photo), forModel: async (_org, asked) => asked.map((evidenceId) => ({ evidenceId, ...jpeg(pictures.get(evidenceId)) })) },
      pictures: { attach: async (_principal, rows) => rows.map((row) => ({ ...row, picture: pictures.has(row.productId) ? { evidenceId: row.productId } : null })) },
      jobs: { enqueue: async () => undefined },
    });

    const cases = [];
    const dearest = estimate([{}], prices);
    for (const query of queries) {
      // Before a search that may not fit, not after it.
      if (ai && spent + dearest > maxCost) {
        console.log(`Stopped at the cost limit after ${cases.length} searches.`);
        process.exitCode = 2;
        break;
      }
      const started = performance.now();
      let answer;
      if (query.q) {
        const found = await call('GET', `/search?q=${encodeURIComponent(query.q)}&pageSize=20&meaning=${ai}`);
        if (ai && found.meaning !== 'used') throw new Error(`${query.id}: search by meaning answered "${found.meaning}".`);
        answer = { items: found.items.map((item) => ({ key: keys.get(item.productId), tier: item.tier })) };
      } else {
        photo = readFileSync(join(evals, 'images', `${query.id}.jpg`));
        const found = await call('POST', '/search/photo', { storageObjectId: crypto.randomUUID() });
        if (found.meaning !== 'used') throw new Error(`${query.id}: search by picture answered "${found.meaning}".`);
        answer = { seen: found.seen, same: found.same.map((item) => keys.get(item.productId)), similar: found.similar.map((item) => keys.get(item.productId)) };
      }
      const seconds = (performance.now() - started) / 1000;
      cases.push({ ...judge(query, expected(query, household.things), answer), seconds: Math.round(seconds * 100) / 100, ...(query.q ? { q: query.q } : { seen: answer.seen }) });
    }

    const report = { provider, model: ai ? model : 'no-ai', split, createdAt: new Date().toISOString(), costUsd: spent, prices, summary: summarise(cases), cases };
    const directory = resolve(values.results ?? join(evals, 'results'));
    const stored = existsSync(directory) ? readdirSync(directory).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(join(directory, file), 'utf8'))) : [];
    console.log(formatReport(report, findPrevious(stored, report)));
    for (const one of cases.filter((each) => ['missing', 'violation'].includes(each.outcome))) console.log(`  ${one.outcome}: ${one.id} ${one.q ?? one.seen} -> ${(one.claimed ?? one.shown).join(', ')}`);
    if (!values['no-store']) {
      mkdirSync(directory, { recursive: true });
      const name = `${report.createdAt.slice(0, 10)}-${report.model}-${split}`;
      let path = join(directory, `${name}.json`);
      for (let again = 2; existsSync(path); again += 1) path = join(directory, `${name}-${again}.json`);
      writeFileSync(path, `${JSON.stringify(report, null, 1)}\n`);
      console.log(`Stored: ${path}`);
    }
    if (values.require) {
      const failed = failures(report.summary, number('require'));
      for (const each of failed) console.log(`FAILED ${each}`);
      if (failed.length) process.exitCode = 1;
    }
  } finally {
    await made.remove();
    await app.close();
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof Refused)) throw error;
  console.log(error.message);
  process.exitCode = 2;
}
