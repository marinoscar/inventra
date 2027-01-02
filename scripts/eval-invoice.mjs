#!/usr/bin/env node
// How well are receipts read? (evals/capture/invoices/README.md, issue #60)
// Draws the invented documents, sends each with the `capture.invoice` job's own
// prompt, schema, mapping and count (apps/api/dist), and scores the answers.
//   npm run build --workspace=api
//   OPENAI_API_KEY=... node scripts/eval-invoice.mjs --model gpt-6-luna \
//     --input-price 0.1 --output-price 0.5 --max-cost 0.3
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { CASES } from '../evals/capture/invoices/cases.mjs';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'apps/api/dist/domain/capture');
const { values } = parseArgs({ options: { model: { type: 'string' }, 'input-price': { type: 'string' }, 'output-price': { type: 'string' }, 'max-cost': { type: 'string' }, cases: { type: 'string' } } });
const key = process.env.OPENAI_API_KEY;
if (process.env.CI || !key || !values.model || !values['max-cost']) throw new Error('Run by hand with OPENAI_API_KEY, --model, --input-price, --output-price and --max-cost.');

const { invoiceResultSchema, INVOICE_SCHEMA_NAME } = require(join(dist, 'invoice.schema.js'));
const { INVOICE_INSTRUCTIONS, invoiceInput } = require(join(dist, 'invoice.prompt.js'));
const { readPart, partsOf } = require(join(dist, 'invoice.map.js'));
const { pdfPages } = require(join(dist, 'invoice.pages.js'));
const openai = require('@marinoscar/platform-ai-providers/openai');
const sharp = require('sharp');
const { PDFDocument, StandardFonts } = require('pdf-lib');

const rowsOf = ({ header, lines, extra, after }) => [
  header.seller,
  header.invoiceNumber && `Receipt ${header.invoiceNumber}`,
  header.orderNumber && `Order ${header.orderNumber}`,
  header.purchasedOn && `Date ${header.purchasedOn}`,
  ...lines.map(([text, amount]) => [text, amount.toFixed(2)]),
  ...extra.map(([text, amount]) => [text, amount.toFixed(2)]),
  header.total && ['TOTAL', header.total.toFixed(2)],
  ...after,
].filter(Boolean);
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

async function picture(testCase) {
  const rows = rowsOf(testCase);
  const text = rows.map((row, i) => {
    const [left, right] = Array.isArray(row) ? row : [row];
    return `<text x="40" y="${60 + i * 44}">${escape(left)}</text>${right ? `<text x="860" y="${60 + i * 44}" text-anchor="end">${right}</text>` : ''}`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${100 + rows.length * 44}"><rect width="100%" height="100%" fill="#f4f1e8"/><g font-family="monospace" font-size="24" fill="#222">${text.join('')}</g></svg>`;
  return sharp(Buffer.from(svg)).jpeg().toBuffer();
}

async function pdf(testCase) {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  const rows = rowsOf(testCase);
  for (let from = 0; from < rows.length; from += testCase.pageLines) {
    const page = document.addPage([600, 800]);
    rows.slice(from, from + testCase.pageLines).forEach((row, i) => {
      const [left, right] = Array.isArray(row) ? row : [row];
      page.drawText(left, { x: 40, y: 750 - i * 22, size: 12, font });
      if (right) page.drawText(right, { x: 500, y: 750 - i * 22, size: 12, font });
    });
  }
  return { bytes: Buffer.from(await document.save()), pages: document.getPageCount() };
}

let spent = 0;
const usage = { input: 0, output: 0 };
async function ask(files) {
  const request = { model: values.model, instructions: INVOICE_INSTRUCTIONS, input: invoiceInput(files), structuredOutput: { schema: invoiceResultSchema, name: INVOICE_SCHEMA_NAME } };
  const body = openai.toOpenAiRequest(request, openai.classifyOpenAiModel(values.model), new Map());
  const response = await fetch(`${openai.OPENAI_DEFAULT_BASE_URL}/responses`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${response.status}: ${(await response.text()).slice(0, 300)}`);
  const raw = await response.json();
  usage.input += raw.usage.input_tokens;
  usage.output += raw.usage.output_tokens;
  spent = (usage.input * Number(values['input-price']) + usage.output * Number(values['output-price'])) / 1e6;
  return openai.fromOpenAiResponse(raw, { request }).parsed;
}

const score = { header: [0, 0], lines: [0, 0], counts: [0, 0], extra: 0, leaked: 0 };
const failures = [];
const chosen = values.cases ? CASES.filter((one) => values.cases.split(',').includes(one.id)) : CASES;
for (const testCase of chosen) {
  if (spent > Number(values['max-cost']) * 0.9) throw new Error(`Stopped at the cost limit, $${spent.toFixed(4)} spent.`);
  const document = testCase.format === 'pdf' ? await pdf(testCase) : null;
  const parts = partsOf([{ photoId: 'file', pages: document?.pages ?? null }]);
  const results = [];
  const lines = [];
  for (const part of parts) {
    const files = document
      ? [{ mimeType: 'application/pdf', base64: (await pdfPages(document.bytes, part.pageFrom, part.pageTo)).toString('base64') }]
      : [{ mimeType: 'image/jpeg', base64: (await picture(testCase)).toString('base64') }];
    const read = readPart(await ask(files), part);
    results.push(read.result);
    lines.push(...read.lines);
  }
  const wrong = [];
  for (const [field, want] of Object.entries(testCase.header)) {
    const got = results.map((result) => result.header[field]).find((value) => value !== null) ?? null;
    score.header[1] += 1;
    if (typeof want === 'string' ? got?.toLowerCase() === want.toLowerCase() : got === want) score.header[0] += 1;
    else wrong.push(`${field}: ${got} (want ${want})`);
  }
  const left = lines.filter((each) => each.line.kind === 'item');
  for (const [text, amount, count] of testCase.lines) {
    score.lines[1] += 1;
    const at = left.findIndex((each) => each.line.amount === amount && each.line.text.slice(0, 6).toLowerCase() === text.slice(0, 6).toLowerCase());
    if (at < 0) {
      wrong.push(`line missing: ${text}`);
      continue;
    }
    const [found] = left.splice(at, 1);
    score.lines[0] += 1;
    score.counts[1] += 1;
    if (found.proposal.quantity === count) score.counts[0] += 1;
    else wrong.push(`count of ${text}: ${found.proposal.quantity} (want ${count})${found.proposal.question ? ', asked' : ''}`);
  }
  score.extra += left.length;
  if (left.length) wrong.push(`extra lines: ${left.map((each) => each.line.text).join(' | ')}`);
  if (/4242|010-2000/.test(JSON.stringify([results, lines]))) score.leaked += 1;
  if (wrong.length) failures.push({ case: testCase.id, wrong });
  console.log(testCase.id, wrong.length ? wrong.join('; ') : 'ok');
}

const report = { createdAt: new Date().toISOString(), model: values.model, cases: chosen.length, ...score, ...usage, costUsd: Number(spent.toFixed(4)), failures };
console.log(JSON.stringify({ ...report, failures: failures.length }));
if (!values.cases) {
  const directory = join(root, 'evals/capture/invoices/results');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, `${report.createdAt.slice(0, 10)}-${values.model}.json`), `${JSON.stringify(report, null, 2)}\n`);
}
