/**
 * The capture context's input and answer shapes. The answer schemas are the
 * contract the web app is built against; the types come from them.
 */
import { CATEGORIES, EXTRA_DETAIL_LIMITS, MAX_PHOTOS, MAX_PROPOSALS } from '@app/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { extraDetailsSchema } from '../catalog/categories';
import { amount, date, id, text } from '../catalog/fields';
import { regionSchema } from '../evidence/evidence.schemas';
import { PLACE_KINDS, createPlaceSchema } from '../places/places.schemas';
import { GROUP_STATUSES } from './group-state';
import { PROPOSAL_STATUSES } from './proposal-state';

export const CAPTURE_PURPOSES = ['items', 'place', 'invoice'] as const;
export type CapturePurpose = (typeof CAPTURE_PURPOSES)[number];
/** What the photos of an items capture are of: one thing, or several. */
export const CAPTURE_SUBJECTS = ['one', 'several'] as const;
export type CaptureSubject = (typeof CAPTURE_SUBJECTS)[number];
export const QUESTION_KINDS = ['choice', 'same_thing', 'stray_photo', 'no_photos'] as const;
export const CAPTURE_STATUSES = ['processing', 'ready', 'done', 'failed'] as const;
export type CaptureStatus = (typeof CAPTURE_STATUSES)[number];
export const TRACK_AS = ['stock', 'asset'] as const;
export const MATCH_OUTCOMES = ['match', 'likely', 'possible', 'none'] as const;
export const MATCH_RULES = ['barcode', 'model', 'attributes', 'name'] as const;
/** What a person does with something that is already here. */
export const ALREADY_HERE_ACTIONS = ['keep_photos', 'another', 'set_count', 'add_more', 'leave'] as const;
export type AlreadyHereAction = (typeof ALREADY_HERE_ACTIONS)[number];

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

const shownQuestion = {
  /** `choice`: a value to choose. The other three are about the photos. */
  kind: z.enum(QUESTION_KINDS).default('choice'),
  /** `stray_photo`: the photo asked about (`photos[].id`). */
  photoId: id.optional(),
  text: text(200),
  /** Why it is asked, in a sentence. */
  detail: text(300).nullable().default(null),
  /** The choices. "Something else" and "Photo of the label" are the screen's own. */
  options: z
    .array(z.strictObject({ id: text(40), label: text(100), values: valuesPatch.default({}) }))
    .max(3),
};

/** As the screens see it. */
export const questionViewSchema = z.object(shownQuestion);

/** As it is stored: with what answering needs, which is not shown. */
export const questionSchema = z.strictObject({
  ...shownQuestion,
  /** `same_thing`: the photos of the second one, and how many of it were seen. */
  split: z
    .strictObject({
      photoIds: z.array(id),
      quantity: z.number().positive(),
      countIsCertain: z.boolean(),
      /** The first one's own count, before both were shown as one. */
      kept: z.strictObject({ quantity: z.number().positive(), countIsCertain: z.boolean() }).optional(),
    })
    .optional(),
  /** `stray_photo`: the ones still to ask about, the first being asked. */
  strays: z.array(z.strictObject({ photoId: id, number: z.number().int(), looksLike: text(80) })).optional(),
});

export const photoSourceSchema = z.strictObject({ field: text(120), photoId: id });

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
  /** Every photo of it; left out, just `photoId` with `box`. */
  photos: z.array(z.strictObject({ photoId: id, box: regionSchema.nullable().default(null) })).default([]),
  /** Values read from a label, and the photo of each. */
  sources: z.array(photoSourceSchema).default([]),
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
export type ParsedProposal = z.output<typeof newProposalSchema>;

export const createCaptureSchema = z.strictObject({
  evidenceIds: z
    .array(id)
    .min(1)
    .max(MAX_PHOTOS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same photo twice' }),
  placeId: id.nullable().optional(),
  /** `place`: the photos are of a room or a piece of storage to record. */
  purpose: z.enum(CAPTURE_PURPOSES).default('items'),
  /** `one`: every photo shows the same thing. Ignored for a place. */
  subject: z.enum(CAPTURE_SUBJECTS).default('several'),
  /** The place is where the person started from, so a receipt keeps it too (#121). */
  placeFromHere: z.boolean().optional(),
  /** False: these are not looked up on the web. */
  lookUp: z.boolean().default(true),
});

/** At most this many pages of documents in one capture. */
export const MAX_INVOICE_PAGES = 20;

const money = z.number().nonnegative().max(9_999_999_999.99);
const words = (max: number) => text(max).nullable().optional();

/** What a person puts right about the purchase that was read. */
export const updateInvoiceSchema = z
  .strictObject({
    seller: words(200),
    orderNumber: words(80),
    invoiceNumber: words(80),
    purchasedOn: date.nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).nullable().optional(),
    total: money.nullable().optional(),
    returnBy: date.nullable().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Nothing to update' });

/** A line: "Yes, same one" (`true`) or "No, add another" (`false`). */
export const updateLineSchema = z.strictObject({ same: z.boolean().nullable() });

export const acceptInvoiceSchema = z.strictObject({
  /** The lines to add; none records the purchase and its document only. */
  proposalIds: z
    .array(id)
    .max(MAX_PROPOSALS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same proposal twice' }),
  placeId: id.nullable().optional(),
  /** Add to this recorded purchase (the one a 409 named) instead of making one. */
  purchaseId: id.optional(),
});
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;
export type UpdateLineInput = z.infer<typeof updateLineSchema>;
export type AcceptInvoiceInput = z.infer<typeof acceptInvoiceSchema>;
export class UpdateInvoiceDto extends createZodDto(updateInvoiceSchema) {}
export class UpdateLineDto extends createZodDto(updateLineSchema) {}
export class AcceptInvoiceDto extends createZodDto(acceptInvoiceSchema) {}



/** Which of two products the web found, and the details ticked or unticked. */
export const proposalWebSchema = z
  .strictObject({
    choice: z.number().int().min(0).max(1).optional(),
    picks: z.record(z.string().max(80), z.boolean()).refine((value) => Object.keys(value).length <= 100).optional(),
  });
export class ProposalWebDto extends createZodDto(proposalWebSchema) {}
export type ProposalWebInput = z.infer<typeof proposalWebSchema>;

export const updateCaptureSchema = z
  .strictObject({ placeId: id.nullable().optional(), purpose: z.enum(CAPTURE_PURPOSES).optional() })
  .refine((patch) => patch.placeId !== undefined || patch.purpose !== undefined, { message: 'Nothing to update' });

export const MAX_SPOTS = 12;

/**
 * Save the place. Either a new one (`propertyId`, `name`, `kind`) or the photo
 * and spots added to `existingPlaceId`, which ignores the other place fields.
 */
export const acceptPlaceSchema = z
  .strictObject({
    existingPlaceId: id.optional(),
    propertyId: id.optional(),
    /** What it is in; left out or null: the top of the property. */
    parentId: id.nullable().optional(),
    name: createPlaceSchema.shape.name.optional(),
    kind: z.enum(PLACE_KINDS).optional(),
    description: createPlaceSchema.shape.description,
    extraDetails: createPlaceSchema.shape.extraDetails,
    /** The ticked ones. */
    spots: z
      .array(z.strictObject({ name: createPlaceSchema.shape.name, kind: z.enum(PLACE_KINDS) }))
      .max(MAX_SPOTS)
      .refine((list) => new Set(list.map((spot) => spot.name.toLowerCase())).size === list.length, { message: 'The same name twice' })
      .default([]),
    /** Create it although the property has a place of that name somewhere else. */
    createAnyway: z.boolean().default(false),
  })
  .refine((body) => body.existingPlaceId || (body.propertyId && body.name && body.kind), {
    message: 'Give existingPlaceId, or propertyId, name and kind',
  });

export const labelPhotoSchema = z.strictObject({ evidenceId: id });

/** The open proposals that show one photo; `somethingElse` also makes a new item from it. Neither: the photo is removed. */
export const movePhotoSchema = z.strictObject({
  proposalIds: z
    .array(id)
    .max(MAX_PROPOSALS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same proposal twice' }),
  somethingElse: z.boolean().default(false),
});

/** The full list of one proposal's photos (`photos[].id` of the capture). */
export const proposalPhotosSchema = z.strictObject({
  photoIds: z
    .array(id)
    .max(2 * MAX_PHOTOS)
    .refine((list) => new Set(list).size === list.length, { message: 'The same photo twice' }),
});

export const listCapturesQuerySchema = z.object({
  /** `open`: still waiting for the system or a person. */
  status: z.enum([...CAPTURE_STATUSES, 'open']).optional(),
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

const chosenProposals = z
  .array(id)
  .min(1)
  .max(MAX_PROPOSALS)
  .refine((list) => new Set(list).size === list.length, { message: 'The same proposal twice' });

export const acceptSchema = z.strictObject({
  proposalIds: chosenProposals,
  /** For the proposals without a place of their own; left out, the capture's. */
  placeId: id.nullable().optional(),
});

export const alreadyHereSchema = z
  .strictObject({
    action: z.enum(ALREADY_HERE_ACTIONS),
    /** For `set_count` and `add_more`: the number the person was shown. */
    quantity: z.number().min(0).max(1_000_000_000).optional(),
  })
  .refine((body) => (body.action === 'set_count' || body.action === 'add_more') === (body.quantity !== undefined), {
    message: 'Give quantity with set_count and add_more only',
    path: ['quantity'],
  });

/** One change to many proposals: where they go, what they are, or "do not add". */
export const bulkSchema = z.strictObject({
  proposalIds: chosenProposals,
  change: z.union([
    z.strictObject({ placeId: values.placeId }),
    z.strictObject({ categoryId: values.categoryId }),
    z.strictObject({ reject: z.literal(true) }),
  ]),
});

/** The answer to "Are these the ones you bought?". */
export const BOUGHT_ANSWERS = ['here', 'more'] as const;
export const boughtBeforeSchema = z.strictObject({
  answer: z.enum(BOUGHT_ANSWERS),
  /** The number the person was shown: how many "yes" moves, or how many "no" adds. */
  quantity: z.number().positive().max(1_000_000_000),
  /** For "yes", with several purchases: which one to take from first (null: none names it). */
  purchaseId: id.nullable().optional(),
});
export type BoughtBeforeInput = z.infer<typeof boughtBeforeSchema>;
export class BoughtBeforeDto extends createZodDto(boughtBeforeSchema) {}

export const toReviewQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** Only the captures of things going to this place. */
  placeId: id.optional(),
});

export type AlreadyHereInput = z.infer<typeof alreadyHereSchema>;
export class AlreadyHereDto extends createZodDto(alreadyHereSchema) {}
export type BulkInput = z.infer<typeof bulkSchema>;
export type ToReviewQuery = z.infer<typeof toReviewQuerySchema>;
export type CreateCaptureInput = z.infer<typeof createCaptureSchema>;
export type UpdateCaptureInput = z.infer<typeof updateCaptureSchema>;
export type ListCapturesQuery = z.infer<typeof listCapturesQuerySchema>;
export type UpdateProposalInput = z.infer<typeof updateProposalSchema>;
export type LabelPhotoInput = z.infer<typeof labelPhotoSchema>;
export type MovePhotoInput = z.infer<typeof movePhotoSchema>;
export type ProposalPhotosInput = z.infer<typeof proposalPhotosSchema>;
export type AcceptInput = z.infer<typeof acceptSchema>;
export type AcceptPlaceInput = z.infer<typeof acceptPlaceSchema>;
export type Question = z.infer<typeof questionSchema>;
export type Match = z.infer<typeof matchSchema>;

export class CreateCaptureDto extends createZodDto(createCaptureSchema) {}
export class UpdateCaptureDto extends createZodDto(updateCaptureSchema) {}
export class ListCapturesQueryDto extends createZodDto(listCapturesQuerySchema) {}
export class UpdateProposalDto extends createZodDto(updateProposalSchema) {}
export class LabelPhotoDto extends createZodDto(labelPhotoSchema) {}
export class MovePhotoDto extends createZodDto(movePhotoSchema) {}
export class ProposalPhotosDto extends createZodDto(proposalPhotosSchema) {}
export class AcceptDto extends createZodDto(acceptSchema) {}
export class AcceptPlaceDto extends createZodDto(acceptPlaceSchema) {}
export class BulkDto extends createZodDto(bulkSchema) {}
export class ToReviewQueryDto extends createZodDto(toReviewQuerySchema) {}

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

/** What was seen of a place, and where it would go. All of it a suggestion. */
export const placeSuggestionSchema = z.object({
  /** Best first. `existing`: the place of that name in `inside`'s property. */
  names: z.array(z.object({ name: z.string(), existing: placeRefSchema.nullable() })),
  kind: z.enum(PLACE_KINDS),
  description: z.string().nullable(),
  extraDetails: z.array(z.object({ label: z.string(), value: z.string() })),
  /** What the model thinks it is in, in its words. */
  insideOf: z.string().nullable(),
  /** The property, and the place in it, to preselect. `parentId` null: the top. */
  inside: z
    .object({ propertyId: z.uuid(), propertyName: z.string(), parentId: z.uuid().nullable(), path: z.array(z.string()) })
    .nullable(),
  /** Numbered on the photo in this order, from 1. */
  storageSpots: z.array(z.object({ name: z.string(), kind: z.enum(PLACE_KINDS), box: region.nullable() })),
});

export const proposalViewSchema = z.object({
  id: z.uuid(),
  sessionId: z.uuid(),
  /** The photo it was seen on (`photos[].id`), and where on it. */
  photoId: z.uuid().nullable(),
  box: region.nullable(),
  /** Every photo of it, the main one first. */
  photos: z.array(z.object({ photoId: z.uuid(), box: region.nullable() })),
  /** Values read from a label: name, brand, model, expiresOn, `attr:<key>` or `extra:<label>`. */
  sources: z.array(z.object({ field: z.string(), photoId: z.uuid() })),
  /** It is being read again after its photos changed, or that failed. */
  photoReading: z.enum(['reading', 'failed']).nullable(),
  /** The number on the photo and in the list, from 1. */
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
  question: questionViewSchema.nullable(),
  /**
   * The product is recorded in the capture's place or inside it (for a proposal
   * sent outside it: in its own). `held` is what is there, `seen` what the photos show.
   */
  alreadyHere: z
    .object({
      productId: z.uuid(),
      productName: z.string(),
      held: z.number(),
      counted: z.boolean(),
      seen: z.number(),
      toAdd: z.number(),
      blocked: z.enum(['looking', 'question']).nullable(),
      scopePlaceId: z.uuid(),
    })
    .nullable(),
  /** The same product outside that place; 0 when none. */
  heldElsewhere: z.number(),
  /** Some of it has no place: "are these the ones you bought?" is asked before it is added. */
  boughtBefore: z
    .object({
      waiting: z.number(),
      move: z.number(),
      add: z.number(),
      purchases: z.array(z.object({ purchaseId: z.uuid().nullable(), seller: z.string().nullable(), purchasedOn: z.string().nullable(), quantity: z.number() })),
    })
    .nullable(),
  /** A label photo being read, or that could not be. */
  labelReading: z.enum(['reading', 'failed']).nullable(),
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

const progress = z.object({
  donePhotos: z.number().int(),
  totalPhotos: z.number().int(),
  /** Things found so far. */
  found: z.number().int(),
});

export const captureViewSchema = z.object({
  id: z.uuid(),
  purpose: z.enum(CAPTURE_PURPOSES),
  subject: z.enum(CAPTURE_SUBJECTS),
  suggestedPurpose: z.enum(CAPTURE_PURPOSES).nullable(),
  placeSuggestion: placeSuggestionSchema.nullable(),
  status: z.enum(CAPTURE_STATUSES),
  failureCode: z.string().nullable(),
  placeId: z.uuid().nullable(),
  place: placeRefSchema.nullable(),
  createdBy: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
  model: z.string().nullable(),
  costUsd: z.number().nullable(),
  createdAt: timestamp,
  finishedAt: timestamp.nullable(),
  photos: z.array(z.object({
      id: z.uuid(),
      evidenceId: z.uuid(),
      position: z.number().int(),
      /** A close photo of one proposal's label. */
      isLabel: z.boolean(),
      picture: pictureViewSchema.nullable(),
    })),
  proposals: z.array(proposalViewSchema),
  /** The photos looked at together; none for a place. */
  groups: z.array(
    z.object({
      id: z.uuid(),
      position: z.number().int(),
      status: z.enum(GROUP_STATUSES),
      failureCode: z.string().nullable(),
      /** `photos[].id`. */
      photoIds: z.array(z.uuid()),
    }),
  ),
  progress,
  /** Things found over the capture's limit, which are not listed. */
  notShown: z.number().int(),
  accepts: z.array(
    z.object({
      id: z.uuid(),
      /** What was done with something already here; null: an add. */
      action: z.enum([...ALREADY_HERE_ACTIONS, 'bought_here', 'bought_more']).nullable(),
      /** The number set (`set_count`), added (`add_more`, `bought_more`) or moved (`bought_here`); null otherwise. */
      quantity: z.number().nullable(),
      proposalIds: z.array(z.uuid()),
      /** Set when it saved a place. */
      placeId: z.uuid().nullable(),
      createdAt: timestamp,
      undoneAt: timestamp.nullable(),
    }),
  ),
});

/** One open batch in "To review", in the order of the sections. */
export const REVIEW_SECTIONS = ['ready', 'working', 'needs_hand'] as const;
export type ReviewSection = (typeof REVIEW_SECTIONS)[number];

export const toReviewItemSchema = z.object({
  id: z.uuid(),
  section: z.enum(REVIEW_SECTIONS),
  purpose: z.enum(CAPTURE_PURPOSES),
  subject: z.enum(CAPTURE_SUBJECTS),
  createdAt: timestamp,
  place: placeRefSchema.nullable(),
  photoCount: z.number().int(),
  cover: pictureViewSchema.nullable(),
  /** The first item's name. */
  title: z.string().nullable(),
  counts: z.object({
    total: z.number().int(),
    open: z.number().int(),
    /** Without the ones already here. */
    ready: z.number().int(),
    alreadyHere: z.number().int(),
    questions: z.number().int(),
    accepted: z.number().int(),
  }),
  progress,
  /** What could not be looked at. */
  failed: z.object({ photos: z.number().int(), code: z.string().nullable() }).nullable(),
  /** No group has been started: it waits its turn. */
  waiting: z.boolean(),
});

export const toReviewViewSchema = z.object({
  items: z.array(toReviewItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  totalPages: z.number().int(),
  readyCount: z.number().int(),
});

export type ToReviewItem = z.infer<typeof toReviewItemSchema>;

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

export const acceptedPlaceSchema = z.object({
  placeId: z.uuid(),
  /** False: the photo was added to a place that was there. */
  createdPlace: z.boolean(),
  /** `created` false: the place already had one of that name. */
  spots: z.array(z.object({ placeId: z.uuid(), name: z.string(), created: z.boolean() })),
});

export const acceptPlaceViewSchema = z.object({
  accept: acceptedPlaceSchema.extend({ id: z.uuid() }),
  capture: captureViewSchema,
});

export type AcceptedPlace = z.infer<typeof acceptedPlaceSchema>;
export type AcceptedItem = z.infer<typeof acceptedItemSchema>;
