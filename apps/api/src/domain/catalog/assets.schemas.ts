import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { NOTHING, date, id, somethingToChange, text, updatedAt } from './fields';

export const ASSET_CONDITIONS = ['working', 'needs_repair', 'broken'] as const;

/** Strict: an asset is exactly one thing, so a `quantity` is refused, not ignored. */
const fields = {
  name: text(200).nullable().optional(),
  serialNumber: text(120).nullable().optional(),
  condition: z.enum(ASSET_CONDITIONS).optional(),
  placeId: id.nullable().optional(),
  acquiredOn: date.nullable().optional(),
  /** "I checked": the thing was looked at, and what was sent is observed. */
  checked: z.literal(true).optional(),
};

export const createAssetSchema = z.strictObject({ productId: id, ...fields });
/** Strict: a place sent here is refused. An asset moves only through a movement. */
export const updateAssetSchema = z.strictObject({ updatedAt, ...fields }).omit({ placeId: true }).refine(somethingToChange, NOTHING);

export type CreateAssetInput = z.infer<typeof createAssetSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;

export class CreateAssetDto extends createZodDto(createAssetSchema) {}
export class UpdateAssetDto extends createZodDto(updateAssetSchema) {}
