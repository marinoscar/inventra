import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { NOTHING, amount, date, id, somethingToChange, updatedAt } from '../catalog/fields';

export const LOT_STATES = ['sealed', 'open'] as const;

const fields = {
  state: z.enum(LOT_STATES).optional(),
  openedOn: date.nullable().optional(),
  expiresOn: date.nullable().optional(),
  acquiredOn: date.nullable().optional(),
  /** "I checked": the thing was looked at, and what was sent is observed. */
  checked: z.literal(true).optional(),
};

export const createLotSchema = z.strictObject({ productId: id, placeId: id.nullable().optional(), quantity: amount.positive(), ...fields });
/** Strict: a quantity or a place sent here is refused. Both change only through movements (#24). */
export const updateLotSchema = z.strictObject({ updatedAt, ...fields }).refine(somethingToChange, NOTHING);

export type CreateLotInput = z.infer<typeof createLotSchema>;
export type UpdateLotInput = z.infer<typeof updateLotSchema>;

export class CreateLotDto extends createZodDto(createLotSchema) {}
export class UpdateLotDto extends createZodDto(updateLotSchema) {}
