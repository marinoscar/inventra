/**
 * What the model is asked to read from a receipt, invoice or order. Pure, so the
 * evaluation script asks for exactly what the job asks for. Every key is
 * required and "not on the document" is null. There is no key for a card
 * number, a postal address or a phone number: they are not extracted.
 */
import { z } from 'zod';

export const INVOICE_SCHEMA_NAME = 'capture_invoice';

const words = z.string().nullable();
const number = z.number().nullable();
const box = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable();

export const LINE_KINDS = ['item', 'service', 'gift_card', 'shipping', 'tax', 'discount'] as const;
export const COUNTINGS = ['each', 'set', 'pair', 'weight', 'unsure'] as const;

export const invoiceLineSchema = z.object({
  kind: z.enum(LINE_KINDS),
  /** The line exactly as printed, its quantity included. */
  textOnDocument: z.string(),
  /** The full name, not the shop's short one. */
  name: z.string(),
  description: words,
  brand: words,
  model: words,
  category: words,
  attributes: z.array(z.object({ key: z.string(), value: z.string() })),
  extraDetails: z.array(z.object({ label: z.string(), value: z.string() })),
  /** How many were bought, as printed; null when the document does not say. */
  quantity: number,
  /** Pieces in one pack, when printed. */
  packCount: number,
  /** The size or weight of a pack, as printed. */
  packSize: words,
  /** What one counts: each piece of a pack, the set as one, pairs, or a weight. */
  counting: z.enum(COUNTINGS),
  /** The plural word for what is counted, such as "bulbs". */
  unit: words,
  /** The line's total. */
  amount: number,
  unitPrice: number,
  warrantyUntil: words,
  page: z.number(),
  box,
  /** The names of the values above that are only likely, not printed. */
  likely: z.array(z.string()),
});

export const invoiceResultSchema = z.object({
  seller: words,
  orderNumber: words,
  invoiceNumber: words,
  purchasedOn: words,
  currency: words,
  total: number,
  returnBy: words,
  /** Where each header value was read. */
  sources: z.array(z.object({ field: z.string(), page: z.number(), box })),
  lines: z.array(invoiceLineSchema),
});

export type InvoiceLine = z.infer<typeof invoiceLineSchema>;
export type InvoiceResult = z.infer<typeof invoiceResultSchema>;
