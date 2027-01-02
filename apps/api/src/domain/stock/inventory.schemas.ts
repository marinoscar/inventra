import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { id } from '../catalog/fields';

export const INVENTORY_KINDS = ['asset', 'stock'] as const;
/** `-` in front sorts the other way. Rows without a value come last either way. */
export const INVENTORY_SORTS = [
  'name',
  '-name',
  'kind',
  '-kind',
  'quantity',
  '-quantity',
  'lastConfirmed',
  '-lastConfirmed',
  'expiry',
  '-expiry',
  'added',
  '-added',
] as const;

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

export const listInventoryQuerySchema = z.object({
  kind: z.enum(INVENTORY_KINDS).optional(),
  category: z.string().trim().min(1).max(40).optional(),
  propertyId: id.optional(),
  /** What is in this place, or in a place inside it. */
  placeId: id.optional(),
  noPlace: flag,
  low: flag,
  /** Stock with a lot that expires within this many days, or has already. */
  expiringWithinDays: z.coerce.number().int().min(0).max(3650).optional(),
  archived: flag,
  /** The name contains this. */
  q: z.string().trim().max(200).optional(),
  sort: z.enum(INVENTORY_SORTS).default('name'),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListInventoryQuery = z.infer<typeof listInventoryQuerySchema>;

export class ListInventoryQueryDto extends createZodDto(listInventoryQuerySchema) {}
