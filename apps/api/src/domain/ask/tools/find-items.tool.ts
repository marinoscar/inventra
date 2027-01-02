import { z } from 'zod';

import { SearchController } from '../../search/search.controller';
import { QUERY_MAX } from '../../search/query-parse';
import { searchQuerySchema } from '../../search/search.schemas';
import type { ToolDeps } from './deps';
import { askTool, cut, MAX_ROWS, routePermissions } from './types';

export const findItemsTool = (deps: ToolDeps) =>
  askTool({
    name: 'find_items',
    description: 'Find things the household has, by words (name, trait, code, place) or by a picture attached to this message. The same results as the search page.',
    effect: 'read',
    permission: routePermissions(SearchController, 'search'),
    parameters: z.strictObject({
      words: z.string().trim().max(QUERY_MAX).optional(),
      /** 1 for the first attached picture. */
      attachment: z.number().int().min(1).optional(),
      propertyId: z.uuid().optional(),
      placeId: z.uuid().optional(),
      page: z.number().int().min(1).max(1000).optional(),
    }),
    async run(principal, { words = '', attachment, propertyId, placeId, page }, request) {
      if (attachment !== undefined) {
        const file = request.attachments?.[attachment - 1];
        if (!file) return { error: 'NO_SUCH_ATTACHMENT', message: 'No picture with that number is attached to this message.' };
        const found = await deps.photos.search(principal, { storageObjectId: file.storageObjectId, text: words });
        const short = (rows: typeof found.same) => rows.map(({ picture: _picture, ...row }) => row);
        const same = cut(short(found.same));
        const similar = cut(short(found.similar));
        return { meaning: found.meaning, seen: found.seen, same: same.rows, similar: similar.rows, more: same.more || similar.more };
      }
      if (!words && !propertyId && !placeId) return { error: 'NOTHING_ASKED', message: 'Give words, a place or an attached picture.' };
      const query = searchQuerySchema.parse({ q: words, propertyId, placeId, page, pageSize: MAX_ROWS, meaning: 'true' });
      const found = await deps.searches.search(principal, query);
      return {
        items: found.items,
        total: found.total,
        page: found.page,
        more: found.page < found.totalPages,
        meaning: found.meaning,
        understood: found.understood,
      };
    },
  });
