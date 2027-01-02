// Run with `node --test scripts/trial-report.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readCaptures, report, totals } from './trial-report.mjs';

const proposal = (id, more = {}) => ({ id, status: 'accepted', name: 'Sample hammer', brand: 'Acme', model: null, quantity: 1, alsoCalled: [], attributes: {}, editedFields: [], ...more });
const capture = {
  purpose: 'items',
  createdAt: '2027-01-01T10:00:00.000Z',
  proposals: [proposal('a', { editedFields: ['brand', 'placeId'] }), proposal('b'), proposal('c', { status: 'rejected' })],
  accepts: [{ action: null, proposalIds: ['a', 'b'], createdAt: '2027-01-01T10:00:20.000Z', undoneAt: null }],
};

test('totals count saved items and corrected values', () => {
  const numbers = totals([capture, { ...capture, purpose: 'place' }, { ...capture, accepts: [{ ...capture.accepts[0], undoneAt: '2027-01-01T10:01:00.000Z' }] }]);
  assert.deepEqual(numbers, { captures: 1, items: 2, secondsPerItem: 10, itemsCorrected: 1, values: 6, valuesCorrected: 1 });
});

test('the report names nothing', () => {
  const text = report(totals([capture]));
  assert.doesNotMatch(text, /hammer|Acme/);
  assert.match(text, /16\.7% \(1 of 6\)/);
  assert.match(report(totals([])), /no data/);
});

test('reads every page, and an error says only the status', async () => {
  const asked = [];
  const pages = async (url) => {
    asked.push(url);
    return { ok: true, json: async () => ({ data: { items: [capture], totalPages: 2 } }) };
  };
  assert.equal((await readCaptures('http://example.test/api/', 't', pages)).length, 2);
  assert.equal(asked[1], 'http://example.test/api/captures?page=2&pageSize=100');
  await assert.rejects(readCaptures('http://example.test', 't', async () => ({ ok: false, status: 403 })), /^Error: The server answered 403\.$/);
});
