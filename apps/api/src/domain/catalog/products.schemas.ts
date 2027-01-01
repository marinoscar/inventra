import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { extraDetailsSchema } from './categories';
import { NOTHING, amount, somethingToChange, text, updatedAt } from './fields';

export const CODE_KINDS = ['ean13', 'upca', 'qr', 'other'] as const;

const codeSchema = z
  .strictObject({ kind: z.enum(CODE_KINDS), code: text(512) })
  .refine(({ kind, code }) => kind !== 'ean13' || /^\d{13}$/.test(code), { message: 'An EAN-13 code has 13 digits', path: ['code'] })
  .refine(({ kind, code }) => kind !== 'upca' || /^\d{12}$/.test(code), { message: 'A UPC-A code has 12 digits', path: ['code'] });

const codes = z
  .array(codeSchema)
  .max(20)
  .refine((list) => new Set(list.map(({ kind, code }) => `${kind} ${code}`)).size === list.length, { message: 'The same code twice' });

/** Shape limits only: the service checks them against the category (`categories.ts`). */
const attributes = z
  .record(z.string().min(1).max(64), z.union([z.string().max(300), z.number(), z.boolean(), z.null()]))
  .refine((value) => Object.keys(value).length <= 50, { message: 'At most 50 attributes' });

const fields = {
  description: text(2000).nullable().optional(),
  looks: text(500).nullable().optional(),
  usedFor: text(500).nullable().optional(),
  alsoCalled: z.array(text(200)).max(8).optional(),
  labelText: text(1000).nullable().optional(),
  brand: text(120).nullable().optional(),
  model: text(120).nullable().optional(),
  categoryId: text(40).nullable().optional(),
  categoryVersion: z.number().int().min(1).max(100_000).nullable().optional(),
  attributes: attributes.optional(),
  extraDetails: extraDetailsSchema.optional(),
  unit: text(16).optional(),
  keepAtLeast: amount.nonnegative().nullable().optional(),
  codes: codes.optional(),
};

export const createProductSchema = z.strictObject({ name: text(200), ...fields });
export const updateProductSchema = z
  .strictObject({ updatedAt, name: text(200).optional(), ...fields })
  .refine(somethingToChange, NOTHING);
export const listProductsQuerySchema = z.object({
  archived: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

/** `keepStock=true`: the person knows stock is left and hides it with the product. */
export const archiveProductQuerySchema = z.object({
  keepStock: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
});

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export class CreateProductDto extends createZodDto(createProductSchema) {}
export class UpdateProductDto extends createZodDto(updateProductSchema) {}
export class ListProductsQueryDto extends createZodDto(listProductsQuerySchema) {}
export class ArchiveProductQueryDto extends createZodDto(archiveProductQuerySchema) {}
