/**
 * The capture context's input and answer shapes. The answer schemas are the
 * contract the web app is built against; the types come from them.
 */
import { EXTRA_DETAIL_LIMITS } from '@app/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { CATEGORIES } from '@app/shared';

import { extraDetailsSchema } from '../catalog/categories';
import { amount, date, id, text } from '../catalog/fields';
import { regionSchema } from '../evidence/evidence.schemas';
import { PROPOSAL_STATUSES } from './proposal-state';

export const CAPTURE_PURPOSES = ['items', 'place'] as const;
export const CAPTURE_STATUSES = ['processing', 'ready', 'done', 'failed'] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];
export const TRACK_AS = ['stock', 'asset'] as const;
export const MATCH_OUTCOMES = ['match', 'likely', 'possible', 'none'] as const;
export const MATCH_RULES = ['barcode', 'model', 'attributes', 'name'] as const;

export const MAX_PHOTOS = 10;
export const MAX_PROPOSALS = 40;

const attributes = z
  .record(z.string().min(1).max(64), z.union([z.string().max(300), z.number(), z.boolean()]))
  .refine((value) => Object.keys(value).length <= 50, { message: 'At most 50 attributes' });

/** What a person can correct on a proposal; the same limits as a product's. */
const values = {
  name: text(200),
  description: text(2000).nullable(),
  looks: text(500).nullable(),
  usedFor: text(500).nullable(),
  alsoCalled: z.array(text(200)).max(8),
  labelText: text(1000).nullable(),
  brand: text(120).nullable(),
  model: text(120).nullable(),
  categoryId: z.enum(CATEGORIES.map((category) => category.id) as [string, ...string[]]).nullable(),
  attributes,
  extraDetails: extraDetailsSchema,
  quantity: amount.positive(),
  trackAs: z.enum(TRACK_AS),
  placeId: id.nullable(),
  expiresOn: date.nullable(),
  /** The known product to add to; null: a new one. */
  productId: id.nullable(),
};

export const EDITABLE_FIELDS = Object.keys(values) as Array<keyof typeof values>;

const optional = <T extends Record<string, z.ZodType>>(shape: T) =>
  Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, schema.optional()])) as {
    [K in keyof T]: z.ZodOptional<T[K]>;
  };

const valuesPatch = z.strictObject(optional(values));

export const questionSchema = z.strictObject({
  text: text(200),
  /** Why it is asked, in a sentence. */
  detail: text(300).nullable().default(null),
  /** The choices. "Something else" and "Photo of the label" are the screen's own. */
  options: z
    .array(z.strictObject({ id: text(40), label: text(100), values: valuesPatch.default({}) }))
    .max(3),
});

export const matchSchema = z.strictObject({
  outcome: z.enum(MATCH_OUTCOMES),
  /** The rule that decided, and why, in words ("Same base, power and color"). */
  rule: z.enum(MATCH_RULES).nullable(),
  reason: text(200).nullable(),
  candidates: z.array(z.strictObject({ productId: id, name: text(200), reason: text(200).nullable() })).max(10),
});

/** What identification (#33) hands over for one thing it saw. */
export const newProposalSchema = z.strictObject({
  photoId: id.nullable().default(null),
  name: values.name,
  description: values.description.default(null),
  looks: values.looks.default(null),
  usedFor: values.usedFor.default(null),
  alsoCalled: values.alsoCalled.default([]),
  labelText: values.labelText.default(null),
  brand: values.brand.default(null),
  model: values.model.default(null),
  categoryId: values.categoryId.default(null),
  attributes: attributes.default({}),
  extraDetails: extraDetailsSchema.default([]),
  quantity: values.quantity.default(1),
  countIsCertain: z.boolean().default(true),
  trackAs: values.trackAs.nullable().default(null),
  expiresOn: values.expiresOn.default(null),
  box: regionSchema.nullable().default(null),
  confidence: z.number().min(0).max(1).nullable().default(null),
  /** Set: the proposal starts as `needs_answer`. */
  question: questionSchema.nullable().default(null),
});
export type NewProposal = z.input<typeof newProposalSchema>;

export const createCaptureSchema = z.strictObject({
  evidenceIds: z
    .array(id)
    .min(1)
    .max(MAX_PHOTOS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same photo twice' }),
  placeId: id.nullable().optional(),
});

export const updateCaptureSchema = z.strictObject({ placeId: id.nullable() });

export const listCapturesQuerySchema = z.object({
  status: z.enum(CAPTURE_STATUSES).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * Correct any value, or answer the question: `answer: { optionId }` takes a
 * choice, `answer: { other: true }` says the values in the same request are it.
 */
export const updateProposalSchema = z
  .strictObject({
    ...optional(values),
    answer: z.union([z.strictObject({ optionId: text(40) }), z.strictObject({ other: z.literal(true) })]).optional(),
  })
  .refine((patch) => Object.values(patch).some((value) => value !== undefined), { message: 'Nothing to update' });

export const acceptSchema = z.strictObject({
  proposalIds: z
    .array(id)
    .min(1)
    .max(MAX_PROPOSALS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same proposal twice' }),
  /** For the proposals without a place of their own; left out, the capture's. */
  placeId: id.nullable().optional(),
});

export type CreateCaptureInput = z.infer<typeof createCaptureSchema>;
export type UpdateCaptureInput = z.infer<typeof updateCaptureSchema>;
export type ListCapturesQuery = z.infer<typeof listCapturesQuerySchema>;
export type UpdateProposalInput = z.infer<typeof updateProposalSchema>;
export type AcceptInput = z.infer<typeof acceptSchema>;
export type Question = z.infer<typeof questionSchema>;
export type Match = z.infer<typeof matchSchema>;

export class CreateCaptureDto extends createZodDto(createCaptureSchema) {}
export class UpdateCaptureDto extends createZodDto(updateCaptureSchema) {}
export class ListCapturesQueryDto extends createZodDto(listCapturesQuerySchema) {}
export class UpdateProposalDto extends createZodDto(updateProposalSchema) {}
export class AcceptDto extends createZodDto(acceptSchema) {}

// ---------------------------------------------------------------------------
// Answers (dates as the JSON holds them: ISO strings)
// ---------------------------------------------------------------------------

const timestamp = z.iso.datetime();
const fraction = z.number();
const region = z.object({ x: fraction, y: fraction, w: fraction, h: fraction });

export const pictureViewSchema = z.object({
  evidenceId: z.uuid(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  color: z.string().nullable(),
  backdrop: z.enum(['photo', 'white']).nullable(),
  focus: region.nullable(),
  urls: z.object({ '320': z.string().nullable(), '960': z.string().nullable(), '1920': z.string().nullable() }),
});

export const placeRefSchema = z.object({ id: z.uuid(), propertyId: z.uuid(), propertyName: z.string(), path: z.array(z.string()) });

export const proposalViewSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  /** The photo it was seen on (`photos[].id`), and where on it. */
  photoId: z.uuid().nullable(),
  box: region.nullable(),
  /** The number on the photo and in the list. */
  position: z.number().int(),
  status: z.enum(PROPOSAL_STATUSES),
  name: z.string(),
  description: z.string().nullable(),
  looks: z.string().nullable(),
  usedFor: z.string().nullable(),
  alsoCalled: z.array(z.string()),
  labelText: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  categoryId: z.string().nullable(),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  extraDetails: z.array(z.object({ label: z.string().max(EXTRA_DETAIL_LIMITS.label), value: z.string() })),
  quantity: z.number(),
  countIsCertain: z.boolean(),
  /** How accepting stores it: the proposal's own choice, else the category's. */
  trackAs: z.enum(TRACK_AS),
  /** Its own place; null: the capture's (`capture.place`). */
  placeId: z.uuid().nullable(),
  place: placeRefSchema.nullable(),
  expiresOn: z.string().nullable(),
  confidence: z.number().nullable(),
  match: matchSchema.nullable(),
  /** The known product accepting adds to; `held` is the stock there now. */
  productId: z.uuid().nullable(),
  product: z.object({ id: z.uuid(), name: z.string(), held: z.number(), archived: z.boolean() }).nullable(),
  question: questionSchema.nullable(),
  /** The fields a person changed; `attributes.<key>` for one attribute. */
  editedFields: z.array(z.string()),
  accepted: z
    .object({
      acceptId: z.uuid(),
      productId: z.uuid(),
      lotId: z.uuid().nullable(),
      assetIds: z.array(z.uuid()),
      movementId: z.uuid().nullable(),
    })
    .nullable(),
  decidedBy: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  decidedAt: timestamp.nullable(),
});

export const captureViewSchema = z.object({
  id: z.uuid(),
  purpose: z.enum(CAPTURE_PURPOSES),
  status: z.enum(CAPTURE_STATUSES),
  failureCode: z.string().nullable(),
  placeId: z.uuid().nullable(),
  place: placeRefSchema.nullable(),
  createdBy: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  model: z.string().nullable(),
  costUsd: z.number().nullable(),
  createdAt: timestamp,
  finishedAt: timestamp.nullable(),
  photos: z.array(z.object({ id: z.uuid(), evidenceId: z.uuid(), position: z.number().int(), picture: pictureViewSchema.nullable() })),
  proposals: z.array(proposalViewSchema),
  accepts: z.array(z.object({ id: z.uuid(), proposalIds: z.array(z.uuid()), createdAt: timestamp, undoneAt: timestamp.nullable() })),
});

export const acceptedItemSchema = z.object({
  proposalId: z.uuid(),
  productId: z.uuid(),
  lotId: z.uuid().nullable(),
  assetIds: z.array(z.uuid()),
  movementId: z.uuid().nullable(),
  createdProduct: z.boolean(),
});

export const acceptViewSchema = z.object({
  accept: z.object({ id: z.uuid(), items: z.array(acceptedItemSchema) }),
  capture: captureViewSchema,
});

export type AcceptedItem = z.infer<typeof acceptedItemSchema>;
