/**
 * What the model is asked to answer. Pure (zod only), so a script outside Nest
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
import { z } from 'zod';

export const IDENTIFY_SCHEMA_NAME = 'capture_identify';
export const MAX_OBJECTS = 40;

const words = z.string().nullable();

export const identifiedObjectSchema = z.object({
  /** Which photo `box` is on, from 1. */
  photo: z.number().refine(Number.isInteger),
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
  box: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable(),
  confidence: z.number(),
});

export const identifyResultSchema = z.object({
  /** The photos are of a room or a piece of storage as a whole, not of particular things. */
  showsPlace: z.boolean(),
  objects: z.array(identifiedObjectSchema).refine((objects) => objects.length <= MAX_OBJECTS),
});

export type IdentifiedObject = z.infer<typeof identifiedObjectSchema>;
export type IdentifyResult = z.infer<typeof identifyResultSchema>;
