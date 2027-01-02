import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { ASSET_CONDITIONS } from '../catalog/assets.schemas';
import { amount, date, id, text } from '../catalog/fields';
import { createProductSchema } from '../catalog/products.schemas';

export const ITEM_KINDS = ['stock', 'asset'] as const;

const productShape = createProductSchema.partial().shape;
/** What describes a new product; none of it may come with `productId`. */
const PRODUCT_FIELDS = Object.keys(productShape) as Array<keyof typeof productShape>;

const STOCK_ONLY = ['quantity', 'expiresOn'] as const;
const ASSET_ONLY = ['serialNumber', 'condition'] as const;

/**
 * Something added by hand: either a new product (`name` and what it is) or an
 * existing one (`productId`), with its first lot or asset. Flat, so a refusal
 * names the field the person filled in (`name`, `quantity`, `attributes.base`).
 */
export const createItemSchema = z
  .strictObject({
    kind: z.enum(ITEM_KINDS),
    productId: id.optional(),
    ...productShape,
    placeId: id.nullable().optional(),
    acquiredOn: date.nullable().optional(),
    quantity: amount.positive().optional(),
    expiresOn: date.nullable().optional(),
    serialNumber: text(120).nullable().optional(),
    condition: z.enum(ASSET_CONDITIONS).optional(),
  })
  .superRefine((item, context) => {
    const refuse = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (item.productId) {
      for (const field of PRODUCT_FIELDS) {
        if (item[field] !== undefined) refuse(field, 'An existing item keeps its own details');
      }
    } else if (item.name === undefined) {
      refuse('name', 'Give it a name');
    }
    if (item.kind === 'stock' && item.quantity === undefined) refuse('quantity', 'Say how many');
    const other = item.kind === 'stock' ? ASSET_ONLY : STOCK_ONLY;
    for (const field of other) {
      if (item[field] !== undefined) refuse(field, item.kind === 'stock' ? 'Only for one thing you track' : 'Only for something you count');
    }
  });

/** What `POST /api/inventory/items` answered, sent back to take it back. */
export const undoItemSchema = z
  .strictObject({
    productId: id,
    lotId: id.nullable().optional(),
    movementId: id.nullable().optional(),
    assetId: id.nullable().optional(),
    createdProduct: z.boolean(),
  })
  .refine((body) => !body.movementId !== !body.assetId, { message: 'Give movementId or assetId', path: ['movementId'] });

export type UndoItemInput = z.infer<typeof undoItemSchema>;
export class UndoItemDto extends createZodDto(undoItemSchema) {}

export type CreateItemInput = z.infer<typeof createItemSchema>;

export class CreateItemDto extends createZodDto(createItemSchema) {}
