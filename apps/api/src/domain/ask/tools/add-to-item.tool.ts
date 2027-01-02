import { z } from 'zod';

import { CompletionController } from '../../capture/completion.controller';
import { id } from '../../catalog/fields';
import type { ToolDeps } from './deps';
import { askTool, routePermissions } from './types';

export const addToItemTool = (deps: ToolDeps) =>
  askTool({
    name: 'add_to_item',
    description:
      'Keep files attached to this message (a photo, warranty, receipt or manual) with one item the household already has, and read them. Give productId from a search. The files are saved at once; the details they hold are offered on the item page, where the person adds them. No detail is changed.',
    effect: 'propose',
    permission: routePermissions(CompletionController, 'add'),
    parameters: z.strictObject({
      productId: id,
      assetId: id.optional(),
      /** 1 for the first attached file; all of them when left out. */
      attachments: z.array(z.number().int().min(1)).min(1).max(10).optional(),
    }),
    async run(principal, { productId, assetId, attachments }, request) {
      if (!deps.completions || !deps.evidence) return { error: 'NOT_AVAILABLE', message: 'Adding files is not available here.' };
      const attached = request.attachments ?? [];
      const chosen = attachments ? [...new Set(attachments)].map((number) => attached[number - 1]) : attached;
      if (!chosen.length || chosen.some((file) => !file)) return { error: 'NO_SUCH_ATTACHMENT', message: 'No file with that number is attached to this message.' };
      const evidenceIds: string[] = [];
      for (const file of chosen) {
        evidenceIds.push((await deps.evidence.register(principal, { storageObjectId: file!.storageObjectId, kind: 'photo' })).id);
      }
      await deps.completions.add(principal, productId, { evidenceIds, assetId });
      return { saved: evidenceIds.length, reading: true, page: `/inventory/products/${productId}` };
    },
  });
