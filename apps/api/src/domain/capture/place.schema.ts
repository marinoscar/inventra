/**
 * What the model is asked to answer about a place. Pure (zod only). Every key is
 * required and "unknown" is `null`; lengths and kinds are checked by
 * `place.map.ts`, so a long sentence never costs a second call.
 */
import { z } from 'zod';

export const PLACE_SCHEMA_NAME = 'capture_place';

const words = z.string().nullable();

export const placeAnswerSchema = z.object({
  /** Three suggestions, best first; empty: the photos do not show a place. */
  names: z.array(z.string()),
  kind: z.string(),
  description: words,
  extraDetails: z.array(z.object({ label: z.string(), value: z.string() })),
  insideOf: words,
  storageSpots: z.array(
    z.object({
      name: z.string(),
      kind: z.string(),
      box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable(),
    }),
  ),
});

export type PlaceAnswer = z.infer<typeof placeAnswerSchema>;
