#!/usr/bin/env node
// =============================================================================
// The owner's trial numbers (issue #51), as totals from the public API.
//
//   INVENTRA_SERVER_URL=https://... INVENTRA_TOKEN=... node scripts/trial-report.mjs
//
// The token needs `capture:use`. Only counts, times and shares are printed:
// no names, places, photos, ids or response bodies.
// =============================================================================
import { pathToFileURL } from 'node:url';

/** A value read from the photos. Choosing a place, a product or how to track it is not a correction. */
const VALUES = ['name', 'description', 'looks', 'usedFor', 'alsoCalled', 'labelText', 'brand', 'model', 'categoryId', 'extraDetails', 'quantity', 'expiresOn'];

const filled = (value) => (Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== '');

const median = (numbers) => {
  if (!numbers.length) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

/** Totals over captures of things: what was saved and not undone. */
export function totals(captures) {
  const result = { captures: 0, items: 0, secondsPerItem: null, itemsCorrected: 0, values: 0, valuesCorrected: 0 };
  const seconds = [];
  for (const capture of captures) {
    if (capture.purpose !== 'items') continue;
    const saves = capture.accepts.filter((accept) => !accept.undoneAt && !accept.action && accept.proposalIds.length);
    const saved = new Set(saves.flatMap((accept) => accept.proposalIds));
    const proposals = capture.proposals.filter((proposal) => proposal.status === 'accepted' && saved.has(proposal.id));
    if (!proposals.length) continue;
    result.captures += 1;
    for (const accept of saves) {
      // From the capture's start to this save, shared between the things saved so far.
      const elapsed = (Date.parse(accept.createdAt) - Date.parse(capture.createdAt)) / 1000;
      for (let n = 0; n < accept.proposalIds.length; n += 1) seconds.push(elapsed / saved.size);
    }
    for (const proposal of proposals) {
      const fields = new Set([
        ...VALUES.filter((field) => filled(proposal[field])),
        ...Object.keys(proposal.attributes ?? {}).map((key) => `attributes.${key}`),
      ]);
      const edited = proposal.editedFields.filter((field) => VALUES.includes(field) || field.startsWith('attributes.'));
      for (const field of edited) fields.add(field);
      result.items += 1;
      result.values += fields.size;
      result.valuesCorrected += edited.length;
      if (edited.length) result.itemsCorrected += 1;
    }
  }
  result.secondsPerItem = median(seconds);
  return result;
}

const share = (part, whole) => (whole ? `${((100 * part) / whole).toFixed(1)}% (${part} of ${whole})` : 'no data');

export function report(numbers) {
  return [
    `Captures with something saved: ${numbers.captures}`,
    `Items saved from photos: ${numbers.items}`,
    `Median seconds per item, capture to save (target under 15): ${numbers.secondsPerItem === null ? 'no data' : numbers.secondsPerItem.toFixed(1)}`,
    `  Includes any time the capture waited before you reviewed it.`,
    `Values corrected before saving (target under 20%): ${share(numbers.valuesCorrected, numbers.values)}`,
    `Items with at least one correction: ${share(numbers.itemsCorrected, numbers.items)}`,
    `Invoice read right the first time: not measured, reading invoices is not built (#60)`,
  ].join('\n');
}

/** Every capture, a page at a time. An error carries a status code and nothing else. */
export async function readCaptures(serverUrl, token, request = fetch) {
  const base = serverUrl.replace(/\/+$/, '').replace(/\/api$/, '');
  const captures = [];
  for (let page = 1; ; page += 1) {
    const response = await request(`${base}/api/captures?page=${page}&pageSize=100`, { headers: { authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`The server answered ${response.status}.`);
    const { data } = await response.json();
    captures.push(...data.items);
    if (page >= data.totalPages) return captures;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { INVENTRA_SERVER_URL: url, INVENTRA_TOKEN: token } = process.env;
  if (!url || !token) {
    console.error('Set INVENTRA_SERVER_URL and INVENTRA_TOKEN.');
    process.exit(2);
  }
  try {
    console.log(report(totals(await readCaptures(url, token))));
  } catch (error) {
    // Never the error's own text: it may quote what the server sent.
    console.error(error.message.startsWith('The server answered') ? error.message : 'Could not read the captures from the server.');
    process.exit(1);
  }
}
