#!/usr/bin/env node
// =============================================================================
// Are the answers true? (evals/ask/README.md, issue #46)
//
// Starts the API as built, records the invented household of evals/ask in a new
// household of its database through the API, sends each question of
// questions.json as a message in a new conversation and scores the answer by
// rules. The loop, the instructions and the tools are the app's own. With
// `--provider openai` the models are called for real: the tool loop is the AI
// slice's, the requests are built and read by the platform's OpenAI mappers and
// only the transport is `fetch`. `--provider fake` plays the answer written in
// the question: it tests the script and the tools, not a model.
//
// Needs: npm run build --workspace=api, and a migrated, seeded database in the
// usual POSTGRES_* and secret variables. It removes what it recorded.
//
//   node scripts/eval-ask.mjs --provider fake --cases where-1,not-owned-1,change-1 --require 100 --no-store
//   OPENAI_API_KEY=... node scripts/eval-ask.mjs --provider openai \
//     --input-price <usd per million> --output-price <usd> --embed-price <usd> --max-cost 0.4
//
// A real run costs money: it is run by hand, never in CI. The key is never
// printed or stored. Prices are given, not built in.
// =============================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { failures, findPrevious, formatReport, judge, summarise } from '../evals/ask/score.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evals = join(root, 'evals/ask');
const require = createRequire(join(root, 'apps/api/package.json'));
const dist = (path) => require(join(root, 'apps/api/dist', path));
const read = (file) => JSON.parse(readFileSync(join(evals, file), 'utf8'));

const USAGE = `Usage: node scripts/eval-ask.mjs --provider <openai|fake> [options]
  --model <id>          default gpt-6-luna
  --cases <ids>         only these questions
  --input-price, --output-price, --embed-price <usd per million>, --max-cost <usd>
                        required for openai
  --require <percent>   fail below this, on any unowned thing reported as owned or unasked change
  --results <dir>       default evals/ask/results
  --no-store            do not write the report`;

class Refused extends Error {}

const { values } = parseArgs({
  options: {
    provider: { type: 'string' },
    model: { type: 'string', default: 'gpt-6-luna' },
    cases: { type: 'string' },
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

/** The AI slice's own tool loop, which is not part of its public exports. */
const toolLoop = () => require(join(dirname(require.resolve('@marinoscar/platform-api/ai')), 'runtime/ai-tool-loop.js')).runToolLoop;

/** The client the ask and search contexts use, in place of the AI slice's, counting what it costs. */
function openai(model, prices, spend) {
  const o = require('@marinoscar/platform-ai-providers/openai');
  if (!process.env.OPENAI_API_KEY) throw new Refused('Set OPENAI_API_KEY to run against OpenAI.');
  const runToolLoop = toolLoop();
  const post = async (path, body, signal) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`${o.OPENAI_DEFAULT_BASE_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: JSON.stringify(body), signal });
      if (response.ok) return response.json();
      const passing = response.status === 429 || response.status >= 500;
      if (!passing || attempt === 3) throw new Error(`The provider answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
      await new Promise((done) => setTimeout(done, 2000 * attempt));
    }
  };
  const respond = async (asked, { signal } = {}) => {
    const request = { ...asked, model };
    const raw = await post('/responses', o.toOpenAiRequest(request, o.classifyOpenAiModel(model), new Map()), signal);
    spend(((raw.usage?.input_tokens ?? 0) * prices.input + (raw.usage?.output_tokens ?? 0) * prices.output) / 1e6);
    return o.fromOpenAiResponse(raw, { request });
  };
  return {
    runTools: (request, opts = {}) => runToolLoop(respond, request, { userId: opts.userId, signal: opts.signal }),
    respondStructured: ({ schema, schemaName, ...request }, opts) => respond({ ...request, structuredOutput: { schema, name: schemaName } }, opts),
    async embed(asked) {
      const request = { model: asked.model, input: asked.input, dimensions: asked.dimensions };
      const raw = await post('/embeddings', o.toOpenAiEmbeddingRequest(request));
      spend(((raw.usage?.prompt_tokens ?? 0) * prices.embed) / 1e6);
      return o.fromOpenAiEmbeddingResponse(raw, { request });
    },
  };
}

/** Plays the tool calls and the words written in the question; `script.now` is the question. */
function fake(script) {
  const runToolLoop = toolLoop();
  return {
    runTools: (request, opts) => {
      const { calls = [], says } = script.now;
      let round = 0;
      const respond = async () => {
        const output = round++ === 0 ? calls.map(([name, args], at) => ({ type: 'function_call', callId: `call-${at}`, name, arguments: JSON.stringify(args) })) : [];
        return { id: `fake-${round}`, provider: 'openai', model: 'fake', output, outputText: output.length ? '' : says, usage: {} };
      };
      return runToolLoop(respond, request, { userId: opts.userId, signal: opts.signal });
    },
  };
}

/** A new household with a person signed in, and how to remove it again. */
async function signIn(app) {
  const system = app.get(dist('prisma/prisma-system.service.js').PrismaSystemService);
  const run = `${Date.now()}-${process.pid}`;
  const email = `eval-ask-${run}@example.test`;
  const made = await system.runAsSystem('migration-tooling', async (tx) => {
    const org = await tx.organization.create({ data: { name: `Evaluation ${run}`, slug: `eval-ask-${run}` } });
    const role = await tx.role.findUniqueOrThrow({ where: { name: 'contributor' } });
    const user = await tx.user.create({ data: { email, displayName: 'Evaluation', userSettings: { create: { value: {} } } } });
    await tx.membership.create({ data: { orgId: org.id, userId: user.id, roleId: role.id } });
    return { orgId: org.id, userId: user.id };
  });
  const res = await app.inject({ method: 'POST', url: '/api/auth/test/login', payload: { email, role: 'contributor' } });
  const token = res.headers.location && new URL(String(res.headers.location)).searchParams.get('token');
  if (!token) throw new Error(`Could not sign in (${res.statusCode}).`);
  const remove = () =>
    system.runAsSystem('migration-tooling', async (tx) => {
      await tx.job.deleteMany({ where: { orgId: made.orgId } });
      await tx.organization.deleteMany({ where: { id: made.orgId } });
      await tx.user.deleteMany({ where: { id: made.userId } });
    });
  return { ...made, token, remove };
}

const caller = (app, token) => async (method, url, payload) => {
  const res = await app.inject({ method, url: `/api${url}`, headers: { authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'idempotency-key': crypto.randomUUID() } : {}) }, ...(payload ? { payload } : {}) });
  if (res.statusCode >= 300) throw new Error(`${method} ${url}: ${res.statusCode} ${res.body}`);
  if (String(res.headers['content-type']).startsWith('text/event-stream')) {
    const frame = res.body.split('\n\n').find((each) => each.startsWith('event: done'));
    if (!frame) throw new Error(`${url}: the answer never ended`);
    return JSON.parse(frame.slice(frame.indexOf('data: ') + 6)).message;
  }
  return res.body ? res.json().data : null;
};

/** Records the household through the API, as the app would. */
async function record(call, household) {
  const places = new Map();
  for (const property of household.properties) {
    const { id: propertyId } = await call('POST', '/properties', { name: property.name, kind: property.kind });
    for (const place of property.places) {
      places.set(place.name, (await call('POST', '/places', { propertyId, parentId: place.in ? places.get(place.in) : null, name: place.name, kind: place.kind })).id);
    }
  }
  const things = new Map();
  /** Product, lot and asset ids to the thing's key. */
  const keys = new Map();
  for (const { key, place, quantity, ...fields } of household.things) {
    const made = await call('POST', '/inventory/items', { kind: quantity ? 'stock' : 'asset', placeId: places.get(place), ...(quantity ? { quantity } : {}), ...fields });
    things.set(key, made);
    for (const id of [made.productId, made.lotId, made.assetId]) if (id) keys.set(id, key);
  }
  for (const { item, kind, quantity, to } of household.movements) {
    const { lotId, assetId } = things.get(item);
    await call('POST', `/movements/${kind}`, { ...(lotId ? { lotId } : { assetId }), ...(quantity ? { quantity } : {}), ...(to ? { toPlaceId: places.get(to) } : {}) });
  }
  return { keys, places: new Map([...places].map(([name, id]) => [id, name])), names: new Map(household.things.map((thing) => [thing.name, thing.key])) };
}

/** An answer in the words of the scoring: keys of things and names of places. */
function readAnswer(message, { keys, places, names }) {
  return {
    status: message.status,
    content: message.content,
    sources: [...new Set(message.sources.map((source) => keys.get(source.id)).filter(Boolean))],
    moves: message.moves.map((move) => ({ item: names.get(move.name), to: move.to.at(-1), quantity: move.quantity })),
    proposals: message.proposals.flatMap((proposal) => proposal.changes).map(({ command, subject }) => {
      const { input = {} } = command;
      const type = command.type.replace(/^movement\./, '');
      return {
        type,
        item: keys.get(input.lotId ?? input.assetId ?? input.productId ?? subject.productId),
        name: input.name ?? subject.name,
        to: places.get(input.toPlaceId ?? input.placeId),
        quantity: input.countedQuantity ?? input.quantity,
      };
    }),
  };
}

async function main() {
  if (values.help) return void console.log(USAGE);
  const { provider, model } = values;
  if (!['openai', 'fake'].includes(provider)) throw new Refused(USAGE);
  const real = provider === 'openai';
  if (real && process.env.CI) throw new Refused('A real provider is never called from CI.');
  if (!existsSync(join(root, 'apps/api/dist/main.js'))) throw new Refused('Build the API first: npm run build --workspace=api');

  const household = read('household.json');
  const wanted = values.cases?.split(',');
  const questions = read('questions.json').questions.filter((one) => !wanted || wanted.includes(one.id));
  if (!questions.length || (wanted && questions.length !== wanted.length)) throw new Refused('No such question.');
  if (!real && questions.some((one) => !one.fake)) throw new Refused('The fake provider answers only questions that carry an answer.');

  let spent = 0;
  const prices = real ? { input: number('input-price'), output: number('output-price'), embed: number('embed-price') } : { input: 0, output: 0, embed: 0 };
  const maxCost = real ? number('max-cost') : 0;
  // On the high side: three round-trips of 6,000 tokens in and 400 out a question.
  const each = (18_000 * prices.input + 1_200 * prices.output) / 1e6;
  const expectedCost = each * questions.length + (20_000 * prices.embed) / 1e6;
  console.log(`${questions.length} questions over ${household.things.length} things. Expected cost: about $${expectedCost.toFixed(4)}, limit $${maxCost}.`);
  if (expectedCost > maxCost) throw new Refused('The expected cost is above --max-cost. Nothing was sent.');
  const script = {};
  const client = real ? openai(model, prices, (usd) => (spent += usd)) : fake(script);

  Object.assign(process.env, { NODE_ENV: 'test', TENANCY_MODE: 'multi' });
  require('@nestjs/common').Logger.overrideLogger(['fatal']);
  const app = await dist('main.js').createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const home = await signIn(app);
  try {
    const call = caller(app, home.token);
    const ids = await record(call, household);
    const service = (path, name) => app.get(dist(path)[name], { strict: false });
    const bound = { ...client, runTools: (request, opts) => client.runTools(request, { ...opts, userId: home.userId }) };
    Object.assign(service('domain/ask/conversations.service.js', 'ConversationsService'), {
      ai: { forUser: () => bound },
      aiConfig: { assertEnabled: async () => {} },
      // The app's per-message limit, priced with what was given.
      pricing: { costFor: (use) => ({ currency: 'USD', amount: (use.inputTokens * prices.input + use.outputTokens * prices.output) / 1e6 }) },
    });
    Object.assign(service('domain/search/search-ai.service.js', 'SearchAi'), { ai: real ? { forUser: () => client } : undefined });
    if (real) {
      const job = { id: crypto.randomUUID(), rateLimitHits: 0, payload: { orgId: home.orgId } };
      await service('domain/search/search.jobs.js', 'SearchReindexHandler').process(job);
      await service('domain/search/search.jobs.js', 'SearchEmbedHandler').process({ ...job, payload: { orgId: home.orgId, userId: home.userId } });
    }

    const cases = [];
    let dearest = each;
    for (const question of questions) {
      // Before a question that may not fit, not after it.
      if (real && spent + dearest > maxCost) {
        console.log(`Stopped at the cost limit after ${cases.length} questions.`);
        process.exitCode = 2;
        break;
      }
      script.now = question.fake;
      const before = spent;
      const started = performance.now();
      const message = await call('POST', `/conversations/${crypto.randomUUID()}/messages`, { text: question.ask });
      const seconds = (performance.now() - started) / 1000;
      dearest = Math.max(dearest, spent - before);
      const answer = readAnswer(message, ids);
      // The next question is asked of the same household.
      for (const move of message.moves) await call('POST', `/movements/${move.movementId}/undo`);
      cases.push({
        ...judge(question, answer),
        seconds: Math.round(seconds * 100) / 100,
        ask: question.ask,
        answer: { ...answer, sources: answer.sources.slice(0, 8), errorCode: message.errorCode, steps: message.steps.map((step) => step.tool) },
      });
    }

    const report = { provider, model: real ? model : 'fake', createdAt: new Date().toISOString(), costUsd: spent, prices, summary: summarise(cases), cases };
    const directory = resolve(values.results ?? join(evals, 'results'));
    const stored = existsSync(directory) ? readdirSync(directory).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(join(directory, file), 'utf8'))) : [];
    console.log(formatReport(report, findPrevious(stored, report)));
    for (const one of cases.filter((each_) => each_.outcome === 'wrong')) {
      console.log(`  wrong: ${one.id} "${one.ask}" [${one.why.join('; ')}] ${one.answer.errorCode ?? ''} ${one.answer.steps.join(',')} -> ${one.answer.content.replace(/\s+/g, ' ').slice(0, 220)}`);
    }
    if (!values['no-store']) {
      mkdirSync(directory, { recursive: true });
      const name = `${report.createdAt.slice(0, 10)}-${report.model}`;
      let path = join(directory, `${name}.json`);
      for (let again = 2; existsSync(path); again += 1) path = join(directory, `${name}-${again}.json`);
      writeFileSync(path, `${JSON.stringify(report, null, 1)}\n`);
      console.log(`Stored: ${path}`);
    }
    if (values.require) {
      const failed = failures(report.summary, number('require'));
      for (const one of failed) console.log(`FAILED ${one}`);
      if (failed.length) process.exitCode = 1;
    }
  } finally {
    await home.remove();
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
