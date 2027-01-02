import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { amount, date, id, text } from '../catalog/fields';
import { createItemSchema } from './items.schemas';
import { isTimeZone } from './return-by';

/** Up to 10 digits before the point and 2 after, as the columns hold. */
const money = z.number().nonnegative().max(9_999_999_999.99).multipleOf(0.01);
const MAX_LINES = 100;

const fields = {
  seller: text(200).nullable().optional(),
  orderNumber: text(80).nullable().optional(),
  invoiceNumber: text(80).nullable().optional(),
  purchasedOn: date.nullable().optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, 'Give a three-letter currency code, such as USD')
    .nullable()
    .optional(),
  total: money.nullable().optional(),
  returnBy: date.nullable().optional(),
  /** How many days a person says this seller takes things back; null forgets it. */
  returnDays: z.number().int().min(0).max(3650).nullable().optional(),
};

/**
 * One thing on a purchase: linked to a lot or an asset that is here (`lotId`,
 * `assetId`), or added with it (`item`, as `POST /api/inventory/items` takes
 * it), or to nothing.
 */
export const purchaseLineSchema = z
  .strictObject({
    description: text(300).nullable().optional(),
    quantity: amount.positive().nullable().optional(),
    unitPrice: money.nullable().optional(),
    warrantyUntil: date.nullable().optional(),
    assetId: id.optional(),
    lotId: id.optional(),
    item: createItemSchema.optional(),
  })
  .refine((line) => [line.assetId, line.lotId, line.item].filter((each) => each !== undefined).length <= 1, {
    message: 'Give at most one of assetId, lotId or item',
  });

const evidenceIds = z.array(id).max(20).optional();
const lines = z.array(purchaseLineSchema).max(MAX_LINES);

export const createPurchaseSchema = z
  .strictObject({ ...fields, lines: lines.optional(), evidenceIds })
  .refine((purchase) => Boolean(purchase.seller || purchase.purchasedOn || purchase.orderNumber || purchase.invoiceNumber), {
    message: 'Give at least the seller, the date or a number',
    path: ['seller'],
  });

/** A line that is there, put right. What it is linked to does not change. */
const lineChange = z.strictObject({
  id,
  description: text(300).nullable().optional(),
  quantity: amount.positive().nullable().optional(),
  unitPrice: money.nullable().optional(),
  warrantyUntil: date.nullable().optional(),
});

export const updatePurchaseSchema = z
  .strictObject({ ...fields, lines: z.array(lineChange).max(MAX_LINES).optional() })
  .refine((patch) => Object.keys(patch).length > 0, { message: 'Nothing to update' });

export const addLinesSchema = z
  .strictObject({ lines: lines.optional(), evidenceIds })
  .refine((body) => Boolean(body.lines?.length || body.evidenceIds?.length), { message: 'Give lines or evidenceIds', path: ['lines'] });

export const listPurchasesQuerySchema = z.object({
  seller: z.string().trim().min(1).max(200).optional(),
  from: date.optional(),
  to: date.optional(),
  /** Purchases with a line for this product's lots or assets. */
  productId: id.optional(),
  assetId: id.optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const timeZone = z.string().max(60).refine(isTimeZone, 'Unknown time zone');

export type PurchaseLineInput = z.infer<typeof purchaseLineSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type UpdatePurchaseInput = z.infer<typeof updatePurchaseSchema>;
export type AddLinesInput = z.infer<typeof addLinesSchema>;
export type ListPurchasesQuery = z.infer<typeof listPurchasesQuerySchema>;

export class CreatePurchaseDto extends createZodDto(createPurchaseSchema) {}
export class UpdatePurchaseDto extends createZodDto(updatePurchaseSchema) {}
export class AddLinesDto extends createZodDto(addLinesSchema) {}
export class ListPurchasesQueryDto extends createZodDto(listPurchasesQuerySchema) {}
