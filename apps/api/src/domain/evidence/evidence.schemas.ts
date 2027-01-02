import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const EVIDENCE_KINDS = ['photo', 'invoice', 'manual', 'warranty', 'other'] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/** The columns of a link's target, and what each is called when it is missing. */
export const LINK_TARGETS = {
  productId: 'Product',
  assetId: 'Asset',
  lotId: 'Lot',
  placeId: 'Place',
  movementId: 'Movement',
  purchaseId: 'Purchase',
} as const;
export type LinkTargetKey = keyof typeof LINK_TARGETS;
export const LINK_TARGET_KEYS = Object.keys(LINK_TARGETS) as LinkTargetKey[];

const target = {
  productId: z.uuid().optional(),
  assetId: z.uuid().optional(),
  lotId: z.uuid().optional(),
  placeId: z.uuid().optional(),
  movementId: z.uuid().optional(),
  purchaseId: z.uuid().optional(),
};
const targetsGiven = (value: Partial<Record<LinkTargetKey, string>>) => LINK_TARGET_KEYS.filter((key) => value[key] !== undefined).length;

const fraction = z.number().min(0).max(1);
export const regionSchema = z
  .strictObject({ x: fraction, y: fraction, w: fraction.gt(0), h: fraction.gt(0) })
  // A little slack for rounding in the caller's arithmetic.
  .refine(({ x, y, w, h }) => x + w <= 1.000001 && y + h <= 1.000001, { message: 'The region must lie inside the page' });

export const createEvidenceSchema = z.strictObject({
  storageObjectId: z.uuid(),
  kind: z.enum(EVIDENCE_KINDS),
  title: z.string().trim().min(1).max(200).optional(),
  takenOn: z.iso.date().optional(),
});

export const createLinkSchema = z
  .strictObject({
    ...target,
    page: z.number().int().min(1).max(100_000).optional(),
    region: regionSchema.optional(),
    field: z.string().trim().min(1).max(80).optional(),
  })
  .refine((value) => targetsGiven(value) === 1, { message: 'Give exactly one of productId, assetId, lotId, placeId, movementId or purchaseId' });

export const pdfPreviewSchema = z.strictObject({ storageObjectId: z.uuid() });
export const focusSchema = z.strictObject({ focus: regionSchema.nullable() });
export const mainPictureSchema = z.strictObject({ evidenceId: z.uuid() });

export const listEvidenceQuerySchema = z
  .object({
    ...target,
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((value) => targetsGiven(value) <= 1, { message: 'Filter by at most one record' });

export const deleteEvidenceQuerySchema = z.object({
  confirm: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
});

export type CreateEvidenceInput = z.infer<typeof createEvidenceSchema>;
export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type ListEvidenceQuery = z.infer<typeof listEvidenceQuerySchema>;

export class CreateEvidenceDto extends createZodDto(createEvidenceSchema) {}
export class CreateLinkDto extends createZodDto(createLinkSchema) {}
export class PdfPreviewDto extends createZodDto(pdfPreviewSchema) {}
export class FocusDto extends createZodDto(focusSchema) {}
export class MainPictureDto extends createZodDto(mainPictureSchema) {}
export class ListEvidenceQueryDto extends createZodDto(listEvidenceQuerySchema) {}
export class DeleteEvidenceQueryDto extends createZodDto(deleteEvidenceQuerySchema) {}
