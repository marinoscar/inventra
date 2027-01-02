import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { amount, date, id } from '../catalog/fields';

export const MOVEMENT_KINDS = ['receive', 'use', 'move', 'adjust', 'dispose'] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const MOVEMENT_VIAS = ['web', 'cli', 'capture', 'ask', 'mcp'] as const;
export type MovementVia = (typeof MOVEMENT_VIAS)[number];

export const idempotencyKeySchema = z.string().regex(/^[\x20-\x7e]{1,80}$/);

const text = (max: number) => z.string().trim().min(1).max(max);
const note = text(300).nullable().optional();
const quantity = amount.positive();
const subject = { lotId: id.optional(), assetId: id.optional() };

/** A lot or an asset, never both. An asset is exactly one thing. */
function oneSubject(value: { lotId?: string; assetId?: string; quantity?: number }, context: z.RefinementCtx) {
  const refuse = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
  if (!value.lotId === !value.assetId) refuse('lotId', 'Name a lot or an asset, not both');
  if (value.assetId && value.quantity !== undefined && value.quantity !== 1) refuse('quantity', 'One thing you track is exactly one');
}

export const receiveSchema = z.strictObject({
  productId: id,
  placeId: id.nullable().optional(),
  quantity,
  acquiredOn: date.nullable().optional(),
  expiresOn: date.nullable().optional(),
  note,
});
export const useSchema = z.strictObject({ lotId: id, quantity, note });
export const moveSchema = z.strictObject({ ...subject, toPlaceId: id, quantity: quantity.optional(), note }).superRefine(oneSubject);
export const adjustSchema = z.strictObject({ lotId: id, countedQuantity: amount.nonnegative(), note });
/** `reason` and `note` are kept together in the movement's note, which holds 300 characters. */
export const disposeSchema = z
  .strictObject({ ...subject, quantity: quantity.optional(), reason: text(120), note: text(177).nullable().optional() })
  .superRefine(oneSubject);
export const moveAllSchema = z
  .strictObject({ fromPlaceId: id, toPlaceId: id, note })
  .refine((value) => value.fromPlaceId !== value.toPlaceId, { path: ['toPlaceId'], message: 'Choose another place' });

/** The most things one put-away takes. */
export const PUT_AWAY_LIMIT = 200;

export const putAwaySchema = z.strictObject({
  toPlaceId: id,
  items: z
    .array(z.strictObject({ ...subject, quantity: quantity.optional() }).superRefine(oneSubject))
    .min(1)
    .max(PUT_AWAY_LIMIT)
    .refine((items) => new Set(items.map((item) => (item.lotId ?? item.assetId)!.toLowerCase())).size === items.length, {
      message: 'Name each thing once',
    }),
});
export const undoPutAwaySchema = z.strictObject({ movementIds: z.array(id).min(1).max(PUT_AWAY_LIMIT) });
export const putAwayQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const listMovementsQuerySchema = z.object({
  productId: id.optional(),
  assetId: id.optional(),
  /** What came into or left this place itself, not the places inside it. */
  placeId: id.optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ReceiveInput = z.infer<typeof receiveSchema>;
export type UseInput = z.infer<typeof useSchema>;
export type MoveInput = z.infer<typeof moveSchema>;
export type AdjustInput = z.infer<typeof adjustSchema>;
export type DisposeInput = z.infer<typeof disposeSchema>;
export type MoveAllInput = z.infer<typeof moveAllSchema>;
export type PutAwayInput = z.infer<typeof putAwaySchema>;
export type UndoPutAwayInput = z.infer<typeof undoPutAwaySchema>;
export type PutAwayQuery = z.infer<typeof putAwayQuerySchema>;
export type ListMovementsQuery = z.infer<typeof listMovementsQuerySchema>;

export class ReceiveDto extends createZodDto(receiveSchema) {}
export class UseDto extends createZodDto(useSchema) {}
export class MoveDto extends createZodDto(moveSchema) {}
export class AdjustDto extends createZodDto(adjustSchema) {}
export class DisposeDto extends createZodDto(disposeSchema) {}
export class MoveAllDto extends createZodDto(moveAllSchema) {}
export class ListMovementsQueryDto extends createZodDto(listMovementsQuerySchema) {}
export class PutAwayDto extends createZodDto(putAwaySchema) {}
export class UndoPutAwayDto extends createZodDto(undoPutAwaySchema) {}
export class PutAwayQueryDto extends createZodDto(putAwayQuerySchema) {}
