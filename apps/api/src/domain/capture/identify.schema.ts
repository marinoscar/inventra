/**
 * What the model is asked to answer. Pure (zod and the shared limits only), so a script outside Nest
 * asks for exactly what the job asks for.
 *
 * Every key is required and "unknown" is `null`, as strict structured output
 * needs; there are no open records, so attributes are `{ key, value }` pairs.
 * Lengths are not limited here: `identify.map.ts` cuts them to what is stored,
 * so a long sentence never costs a second call. The limit on the list and the
 * whole photo number are checked here but not said in the JSON schema (`refine`):
 * a provider refuses `maxItems`, `minimum` and `maximum` (Anthropic answers
 * 400), which `.max()` and `.int()` would send.
 */
import { MAX_GROUP_PROPOSALS } from '@app/shared';
import { z } from 'zod';

export const IDENTIFY_SCHEMA_NAME = 'capture_identify';
/** One request is one group of photos. */
export const MAX_OBJECTS = MAX_GROUP_PROPOSALS;

const words = z.string().nullable();

const photoNumber = z.number().refine(Number.isInteger);
const box = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable();

export const identifiedObjectSchema = z.object({
  /** The clearest photo of it; `box` is on that one. From 1. */
  photo: photoNumber,
  name: z.string(),
  description: words,
  brand: words,
  model: words,
  category: words,
  attributes: z.array(z.object({ key: z.string(), value: z.string() })),
  extraDetails: z.array(z.object({ label: z.string(), value: z.string() })),
  quantity: z.number(),
  countIsCertain: z.boolean(),
  looks: words,
  usedFor: words,
  alsoCalled: z.array(z.string()),
  labelText: words,
  expiresOn: words,
  box,
  confidence: z.number(),
  /** Every photo that shows it, and where. */
  photos: z.array(z.object({ photo: photoNumber, box })),
  /** Which photo a value printed on a label, a box or the thing was read from. */
  sources: z.array(z.object({ field: z.string(), photo: photoNumber })),
  /** The number (from 1) of an earlier object that may be this same physical thing. */
  maybeSameAs: photoNumber.nullable(),
});

export const identifyResultSchema = z.object({
  /** The photos are of a room or a piece of storage as a whole, not of particular things. */
  showsPlace: z.boolean(),
  /** The pictures are of a receipt, invoice or order, not of things. */
  showsDocument: z.boolean(),
  objects: z.array(identifiedObjectSchema).refine((objects) => objects.length <= MAX_OBJECTS),
  /** Only when the person says the photos are of one thing: those that show something else. */
  strayPhotos: z.array(z.object({ photo: photoNumber, looksLike: z.string() })),
});

export type IdentifiedObject = z.infer<typeof identifiedObjectSchema>;
export type IdentifyResult = z.infer<typeof identifyResultSchema>;
