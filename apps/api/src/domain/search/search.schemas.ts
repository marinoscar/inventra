import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { id } from '../catalog/fields';
import { QUERY_MAX } from './query-parse';

export const searchQuerySchema = z.object({
  q: z.string().trim().max(QUERY_MAX).default(''),
  category: z.string().trim().min(1).max(40).optional(),
  propertyId: id.optional(),
  /** What is in this place, or in a place inside it. */
  placeId: id.optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** Also find by meaning (AI). The words alone answer first and at once. */
  meaning: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;

export class SearchQueryDto extends createZodDto(searchQuerySchema) {}

export const photoSearchSchema = z.strictObject({
  storageObjectId: z.uuid(),
  /** Words that narrow it, such as "the small one". */
  text: z.string().trim().max(QUERY_MAX).default(''),
});
export type PhotoSearch = z.infer<typeof photoSearchSchema>;
export class PhotoSearchDto extends createZodDto(photoSearchSchema) {}

export const notThisOneSchema = z.strictObject({ productId: id, assetId: id.nullish() });
export type NotThisOne = z.infer<typeof notThisOneSchema>;
export class NotThisOneDto extends createZodDto(notThisOneSchema) {}
