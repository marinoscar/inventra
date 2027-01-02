#!/usr/bin/env node
// =============================================================================
// How good is identification? (evals/capture/README.md, issue #37)
//
// Sends the evaluation pictures to a model with the same prompt, schema, mapping
// and matcher as the `capture.identify` job, and scores the answers. The request
// and the answer are built and read by the platform's own provider mappers, so
// they are what the job sends; only the transport is `fetch`.
//
// Build first: npm run build --workspace=api
//
//   ANTHROPIC_API_KEY=... node scripts/eval-capture.mjs --provider anthropic \
//     --model <id> --input-price <usd per million> --output-price <usd> --max-cost 2
//   node scripts/eval-capture.mjs --provider fake --cases 001-hammer --no-store
//
// A real run costs money: it is run by hand, never in CI. The key comes from
// ANTHROPIC_API_KEY or OPENAI_API_KEY and is never printed or stored. Prices are
// given, not built in: the platform ships none, and they change.
// =============================================================================
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { compareReports, findPrevious, formatReport, matchObjects, scoreRun } from '../evals/capture/score.mjs';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const evals = join(root, 'evals/capture');

/** Rough sizes for the estimate, on the high side. What a run really used is counted. */
const IMAGE_TOKENS = 1200;
const OUTPUT_TOKENS_PER_PHOTO = 600;
const OUTPUT_TOKENS_PER_OBJECT = 400;
const ATTEMPTS = 3;

export const USAGE = `Usage: node scripts/eval-capture.mjs --provider <anthropic|openai|fake> [options]
  --model <id>          the model (required for a real provider)
  --input-price <usd>   price per million input tokens (required for a real provider)
  --output-price <usd>  price per million output tokens (required for a real provider)
  --max-cost <usd>      stop before spending more (required for a real provider)
  --cases <ids>         comma-separated case ids; default all
  --results <dir>       where reports are kept; default evals/capture/results
  --no-store            do not write the report`;

class Refused extends Error {}

/** The job's own code, as built. */
function job() {
  const dist = join(root, 'apps/api/dist/domain/capture');
  if (!existsSync(join(dist, 'matcher.js'))) throw new Refused('Build the API first: npm run build --workspace=api');
  return {
    ...require(join(dist, 'identify.schema.js')),
    ...require(join(dist, 'identify.prompt.js')),
    ...require(join(dist, 'identify.map.js')),
    ...require(join(dist, 'matcher.js')),
  };
}

const imagesOf = (testCase) => testCase.images ?? [testCase.image];

const requestFor = (api, model, testCase, photos) => ({
  model,
  instructions: api.identifyInstructions(testCase.subject ?? 'several'),
  input: api.identifyInput(photos),
  structuredOutput: { schema: api.identifyResultSchema, name: api.IDENTIFY_SCHEMA_NAME },
});

async function post(url, headers, body) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    if (response.ok) return response.json();
    const text = (await response.text()).slice(0, 500);
    const passing = response.status === 429 || response.status >= 500;
    // A wrong key, model or request fails every picture alike: stop the run.
    if (!passing) throw new Refused(`The provider refused the request (${response.status}): ${text}`);
    if (attempt === ATTEMPTS) throw new Error(`${response.status} after ${ATTEMPTS} attempts`);
    const after = Number(response.headers.get('retry-after'));
    await new Promise((done) => setTimeout(done, (after > 0 ? Math.min(after, 60) : 2 ** attempt) * 1000));
  }
}

const keyFrom = (name, env) => {
  if (!env[name]) throw new Refused(`Set ${name} to run against this provider.`);
  return env[name];
};

/** `send(testCase, photos)` answers `{ usage, read() }`; `read` throws on an answer that does not fit. */
function providerFor(name, model, api, env) {
  if (name === 'openai') {
    const o = require('@marinoscar/platform-ai-providers/openai');
    const key = keyFrom('OPENAI_API_KEY', env);
    return async (testCase, photos) => {
      const request = requestFor(api, model, testCase, photos);
      const body = o.toOpenAiRequest(request, o.classifyOpenAiModel(model), new Map());
      const raw = await post(`${o.OPENAI_DEFAULT_BASE_URL}/responses`, { authorization: `Bearer ${key}` }, body);
      return { usage: raw.usage ?? {}, read: () => o.fromOpenAiResponse(raw, { request }).parsed };
    };
  }
  const a = require('@marinoscar/platform-ai-providers/anthropic');
  const key = name === 'fake' ? null : keyFrom('ANTHROPIC_API_KEY', env);
  return async (testCase, photos) => {
    const request = requestFor(api, model, testCase, photos);
    const { body, structuredToolName } = a.toAnthropicRequest(request, a.anthropicModelProfile(model), new Map());
    const raw =
      name === 'fake'
        ? fakeMessage(testCase, model, body)
        : await post(`${a.ANTHROPIC_DEFAULT_BASE_URL}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body);
    return { usage: raw.usage ?? {}, read: () => a.fromAnthropicMessage(raw, { request, structuredToolName }).parsed };
  };
}

const first = (value) => (Array.isArray(value) ? value[0] : value);

/** An answer made from the case itself, in the shape of the provider's: it tests the tool, not a model. */
export function fakeMessage(testCase, model, body) {
  if (!body.output_config?.format?.schema) throw new Error('The request carries no schema.');
  const objects = testCase.objects.map((want) => ({
    photo: want.photos?.[0] ?? 1,
    photos: (want.photos ?? [1]).map((photo) => ({ photo, box: null })),
    sources: [],
    maybeSameAs: null,
    name: want.names[0],
    description: null,
    brand: null,
    model: null,
    category: first(want.category),
    attributes: Object.entries(want.attributes ?? {}).map(([key, value]) => ({ key, value: String(first(value)) })),
    extraDetails: [],
    quantity: first(want.count) ?? 1,
    countIsCertain: want.count !== null,
    looks: null,
    usedFor: null,
    alsoCalled: [],
    labelText: null,
    expiresOn: want.expiresOn ?? null,
    box: null,
    confidence: want.shouldAsk === true ? 0.4 : 0.9,
  }));
  return {
    id: 'fake',
    model,
    content: [{ type: 'text', text: JSON.stringify({ showsPlace: false, showsDocument: false, objects, strayPhotos: strays(testCase) }) }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 2000, output_tokens: 100 + 100 * objects.length },
  };
}

/** Of one thing: the photos that its expected object does not list. */
const strays = (testCase) =>
  testCase.subject === 'one'
    ? imagesOf(testCase)
        .map((_, index) => index + 1)
        .filter((photo) => !testCase.objects[0].photos.includes(photo))
        .map((photo) => ({ photo, looksLike: 'something else' }))
    : [];

/** What the mapped proposals say, in the shape `score.mjs` reads. */
export function predictedFor(api, testCase, parsed) {
  const ids = imagesOf(testCase).map((_, index) => String(index + 1));
  const proposals = api.toProposals(parsed, ids, { subject: testCase.subject ?? 'several' });
  const predicted = proposals.map((proposal) => ({
    name: proposal.name,
    category: proposal.categoryId,
    attributes: proposal.attributes,
    quantity: proposal.quantity,
    countIsCertain: proposal.countIsCertain,
    confidence: proposal.confidence,
    expiresOn: proposal.expiresOn,
    needsAnswer: Boolean(proposal.question),
    // The numbers of the photos kept with it; a stray one still waits to be asked about.
    photos: proposal.photos.filter((photo) => !proposal.question?.strays?.some((stray) => stray.photoId === photo.photoId)).map((photo) => Number(photo.photoId)),
  }));
  // The matcher, as if the household already had exactly what is in the picture.
  const household = testCase.objects.map((want, index) => ({
    id: String(index),
    name: want.names[0],
    alsoCalled: want.names.slice(1),
    categoryId: first(want.category),
    attributes: Object.fromEntries(Object.entries(want.attributes ?? {}).map(([key, value]) => [key, first(value)])),
  }));
  const paired = matchObjects(testCase.objects, predicted);
  paired.forEach((index) => {
    if (index < 0) return;
    const { candidates } = api.matchThing(proposals[index], household);
    predicted[index].knownAs = candidates.map(({ productId }) => testCase.objects[Number(productId)].names[0]);
  });
  return predicted;
}

const cost = (input, output, prices) => (input * prices.input + output * prices.output) / 1e6;

export function estimate(cases, api, prices) {
  const text = Math.ceil((api.IDENTIFY_INSTRUCTIONS.length + 3000) / 3);
  const output = (testCase) => OUTPUT_TOKENS_PER_PHOTO + OUTPUT_TOKENS_PER_OBJECT * testCase.objects.length;
  const each = cases.map((testCase) => cost(text + IMAGE_TOKENS * imagesOf(testCase).length, output(testCase), prices));
  return { each, total: each.reduce((sum, value) => sum + value, 0) };
}

function loadCases(ids) {
  const all = readdirSync(join(evals, 'cases'))
    .sort()
    .map((file) => JSON.parse(readFileSync(join(evals, 'cases', file), 'utf8')));
  if (!ids) return all;
  return ids.split(',').map((id) => {
    const found = all.find((one) => one.id === id.trim());
    if (!found) throw new Refused(`No case "${id}".`);
    return found;
  });
}

const number = (values, name) => {
  const value = Number(values[name]);
  if (values[name] === undefined || !Number.isFinite(value) || value < 0) throw new Refused(`--${name} is required, a number of US dollars.`);
  return value;
};

/** The usage of either provider: Anthropic and OpenAI name the two counts alike. */
const tokens = (usage) => ({
  input: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
  output: usage.output_tokens ?? 0,
});

/** One picture; an answer that does not fit is asked for once more, as the job does. */
async function run(send, api, testCase, prices) {
  const photos = imagesOf(testCase).map((image) => ({ mimeType: 'image/jpeg', base64: readFileSync(join(evals, image)).toString('base64') }));
  const started = Date.now();
  let costUsd = 0;
  let error;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const answer = await send(testCase, photos);
      const used = tokens(answer.usage);
      costUsd += cost(used.input, used.output, prices);
      const objects = predictedFor(api, testCase, answer.read());
      return { caseId: testCase.id, objects, costUsd, seconds: (Date.now() - started) / 1000 };
    } catch (failure) {
      if (failure instanceof Refused) throw failure;
      error = failure.code ?? failure.message;
      if (failure.code !== 'AI_STRUCTURED_OUTPUT_INVALID') break;
    }
  }
  return { caseId: testCase.id, objects: [], costUsd, seconds: (Date.now() - started) / 1000, error };
}

function store(directory, report) {
  mkdirSync(directory, { recursive: true });
  const name = `${report.createdAt.slice(0, 10)}-${report.model.replace(/[^a-z0-9._-]+/gi, '-')}`;
  let path = join(directory, `${name}.json`);
  for (let again = 2; existsSync(path); again += 1) path = join(directory, `${name}-${again}.json`);
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
  return path;
}

const stored = (directory) =>
  existsSync(directory)
    ? readdirSync(directory)
        .filter((file) => file.endsWith('.json'))
        .map((file) => JSON.parse(readFileSync(join(directory, file), 'utf8')))
    : [];

/** Answers the exit code: 0 done, 1 a picture failed, 2 refused or stopped at the cost limit. */
export async function main(argv, { env = process.env, log = console.log, send: replaced } = {}) {
  try {
    const { values } = parseArgs({
      args: argv,
      options: {
        provider: { type: 'string' },
        model: { type: 'string' },
        'input-price': { type: 'string' },
        'output-price': { type: 'string' },
        'max-cost': { type: 'string' },
        cases: { type: 'string' },
        results: { type: 'string' },
        'no-store': { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
    if (values.help) {
      log(USAGE);
      return 0;
    }
    const provider = values.provider;
    if (!['anthropic', 'openai', 'fake'].includes(provider)) throw new Refused(USAGE);
    const fake = provider === 'fake';
    if (!fake && env.CI) throw new Refused('A real provider is never called from CI.');
    const model = values.model ?? (fake ? 'fake' : undefined);
    if (!model) throw new Refused('--model is required.');
    const given = (name) => (fake && values[name] === undefined ? 0 : number(values, name));
    const prices = { input: given('input-price'), output: given('output-price') };
    const maxCost = fake && values['max-cost'] === undefined ? Infinity : number(values, 'max-cost');

    const api = job();
    const cases = loadCases(values.cases);
    const send = replaced ?? providerFor(provider, model, api, env);
    const expected = estimate(cases, api, prices);
    log(`${cases.length} picture(s) with ${model}. Expected cost: about $${expected.total.toFixed(4)}, limit ${maxCost === Infinity ? 'none' : `$${maxCost}`}.`);
    if (expected.total > maxCost) throw new Refused('The expected cost is above --max-cost. Nothing was sent.');

    const outcomes = [];
    let spent = 0;
    for (const [index, testCase] of cases.entries()) {
      // Before a picture that may not fit, not after it.
      if (spent + expected.each[index] > maxCost) {
        log(`Stopped at the cost limit after ${outcomes.length} picture(s), $${spent.toFixed(4)} spent.`);
        break;
      }
      const outcome = await run(send, api, testCase, prices);
      spent += outcome.costUsd;
      outcomes.push(outcome);
      if (outcome.error) log(`${testCase.id}: ${outcome.error}`);
    }

    const stopped = outcomes.length < cases.length;
    const done = cases.slice(0, outcomes.length);
    const report = { provider, ...scoreRun(done, outcomes, { model, createdAt: new Date().toISOString() }) };
    const directory = resolve(values.results ?? join(evals, 'results'));
    const comparison = compareReports(report, findPrevious(stored(directory), model));
    log(formatReport(report, comparison));
    if (!values['no-store'] && done.length > 0) log(`Stored: ${store(directory, report)}`);
    if (stopped) return 2;
    return outcomes.some((one) => one.error) ? 1 : 0;
  } catch (error) {
    if (!(error instanceof Refused) && !error.code?.startsWith('ERR_PARSE_ARGS')) throw error;
    log(error.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
