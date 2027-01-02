/**
 * What an entry means, as vectors (ADR 0005): which of its texts are embedded,
 * how a vector is stored, and the comparison. Pure.
 */
import { createHash } from 'node:crypto';

import type { EntryField } from './search-index';

/** A change here rebuilds every vector in the background; the old ones serve until then. */
export const EMBEDDING = { provider: 'openai', model: 'text-embedding-3-small', dimensions: 512 } as const;
export const embeddingKey = (model: string = EMBEDDING.model, dimensions: number = EMBEDDING.dimensions) => `${model}:${dimensions}`;
/** Below this, two texts are not about the same thing (measured: unrelated searches reach about 0.3). */
export const SIMILARITY_MIN = 0.3;
/**
 * Meaning alone claims a Best match only when something is this near; below it,
 * what is near is listed as related. Measured with evals/search: a thing not
 * owned ("chainsaw" beside a hand saw) reaches just under it.
 */
export const SIMILARITY_BEST = 0.6;

export const PARTS = ['what', 'use', 'looks'] as const;
export type Part = (typeof PARTS)[number];

const LABELS: Record<Part, readonly string[]> = {
  // Several vectors per item, so that one strong match is not averaged away.
  what: ['Name', 'Description', 'Also called', 'Category', 'Brand', 'Model'],
  use: ['Used for'],
  looks: ['Looks', 'Label text'],
};

/** The texts of an entry that are embedded; a part with nothing to say is left out. */
export function partsOf(fields: readonly EntryField[]): { part: Part; text: string }[] {
  return PARTS.flatMap((part) => {
    const text = [...new Set(fields.filter((field) => LABELS[part].includes(field.label)).map((field) => field.value))].join('. ').slice(0, 1_000);
    return text ? [{ part, text }] : [];
  });
}

export const hashText = (text: string) => createHash('sha256').update(text).digest('hex');
export const partsHash = (fields: readonly EntryField[]) => hashText(JSON.stringify(partsOf(fields)));

/** Little-endian float32, scaled to length 1 so that a dot product is the cosine. */
export function encodeVector(values: readonly number[]): Uint8Array<ArrayBuffer> {
  const length = Math.hypot(...values) || 1;
  const view = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((value, at) => view.setFloat32(at * 4, value / length, true));
  return new Uint8Array(view.buffer);
}

export function decodeVector(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return Float32Array.from({ length: bytes.byteLength / 4 }, (_, at) => view.getFloat32(at * 4, true));
}

export interface Near {
  entryId: string;
  part: Part;
  score: number;
}

/** The entries nearest to the query, each by its best part, above the threshold. */
export function nearest(
  query: Float32Array,
  rows: readonly { entryId: string; part: string; vector: Uint8Array }[],
  limit: number,
  threshold: number = SIMILARITY_MIN,
): Near[] {
  const best = new Map<string, Near>();
  for (const row of rows) {
    const vector = decodeVector(row.vector);
    if (vector.length !== query.length) continue;
    let score = 0;
    for (let at = 0; at < query.length; at += 1) score += query[at]! * vector[at]!;
    if (score >= threshold && score > (best.get(row.entryId)?.score ?? -Infinity)) {
      best.set(row.entryId, { entryId: row.entryId, part: row.part as Part, score });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.entryId.localeCompare(b.entryId)).slice(0, limit);
}
