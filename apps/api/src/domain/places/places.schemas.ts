import { EXTRA_DETAIL_LIMITS } from '@app/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const PROPERTY_KINDS = ['home', 'cabin', 'storage', 'other'] as const;
export const PLACE_KINDS = ['room', 'furniture', 'shelf', 'container', 'outdoor', 'other'] as const;

const name = z.string().trim().min(1).max(120);
const description = z.string().trim().min(1).max(500).nullable();
/** The same shape and limits as a product's extra details. */
const extraDetails = z
  .array(
    z.strictObject({
      label: z.string().trim().min(1).max(EXTRA_DETAIL_LIMITS.label),
      value: z.string().trim().min(1).max(EXTRA_DETAIL_LIMITS.value),
    }),
  )
  .max(EXTRA_DETAIL_LIMITS.count);
const sortOrder = z.number().int().min(-100_000).max(100_000);

/** An IANA zone this runtime knows, such as `America/Costa_Rica`. */
export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return /^[A-Za-z]/.test(value);
  } catch {
    return false;
  }
}
const timeZone = z.string().max(64).refine(isTimeZone, { message: 'Unknown time zone' });

const somethingToChange = (patch: object) => Object.keys(patch).length > 0;
const NOTHING = { message: 'Nothing to update' };
/** `?archived=true|false`; anything else is refused. */
const archived = z.enum(['true', 'false']).default('false').transform((value) => value === 'true');

/** What `newLabelCode` makes. Anything else cannot be a label, and is not looked up. */
export const labelCodeSchema = z.string().regex(/^[23456789a-hjkmnp-z]{16}$/);

export const createPropertySchema = z.object({ name, kind: z.enum(PROPERTY_KINDS), timeZone: timeZone.default('UTC') });
export const updatePropertySchema = z
  .object({ name: name.optional(), kind: z.enum(PROPERTY_KINDS).optional(), timeZone: timeZone.optional(), sortOrder: sortOrder.optional() })
  .refine(somethingToChange, NOTHING);
export const listPropertiesQuerySchema = z.object({
  archived,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export const listPlacesQuerySchema = z.object({ archived });
export const createPlaceSchema = z.object({
  propertyId: z.uuid(),
  parentId: z.uuid().nullish(),
  name,
  kind: z.enum(PLACE_KINDS),
  description: description.optional(),
  extraDetails: extraDetails.optional(),
});
export const updatePlaceSchema = z
  .object({
    name: name.optional(),
    kind: z.enum(PLACE_KINDS).optional(),
    sortOrder: sortOrder.optional(),
    description: description.optional(),
    extraDetails: extraDetails.optional(),
  })
  .refine(somethingToChange, NOTHING);
export const movePlaceSchema = z.object({ parentId: z.uuid().nullable(), propertyId: z.uuid().optional() });

export class CreatePropertyDto extends createZodDto(createPropertySchema) {}
export class UpdatePropertyDto extends createZodDto(updatePropertySchema) {}
export class ListPropertiesQueryDto extends createZodDto(listPropertiesQuerySchema) {}
export class ListPlacesQueryDto extends createZodDto(listPlacesQuerySchema) {}
export class CreatePlaceDto extends createZodDto(createPlaceSchema) {}
export class UpdatePlaceDto extends createZodDto(updatePlaceSchema) {}
export class MovePlaceDto extends createZodDto(movePlaceSchema) {}
