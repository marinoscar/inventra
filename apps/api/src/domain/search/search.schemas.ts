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
});

export type SearchQuery = z.infer<typeof searchQuerySchema>;

export class SearchQueryDto extends createZodDto(searchQuerySchema) {}
