import { z } from 'zod';

import { AssetsController } from '../../catalog/assets.controller';
import { updateAssetSchema } from '../../catalog/assets.schemas';
import { id } from '../../catalog/fields';
import { ProductsController } from '../../catalog/products.controller';
import { createProductSchema, updateProductSchema } from '../../catalog/products.schemas';
import { EvidenceController, MainPictureController } from '../../evidence/evidence.controller';
import { EVIDENCE_KINDS } from '../../evidence/evidence.schemas';
import { PlacesController } from '../../places/places.controller';
import { updatePlaceSchema } from '../../places/places.schemas';
import type { ToolDeps } from './deps';
import { proposal, type FileTarget, type ProposedChange } from './proposal';
import { askTool, assertAllowed, routePermissions } from './types';

const productFields = createProductSchema.partial();
const assetFields = z.strictObject({
  name: z.string().max(200).nullable().optional(),
  serialNumber: z.string().max(120).nullable().optional(),
  condition: z.enum(['working', 'needs_repair', 'broken']).optional(),
  acquiredOn: z.iso.date().nullable().optional(),
});
const pick = (record: object, keys: object) => Object.fromEntries(Object.keys(keys).map((key) => [key, (record as Record<string, unknown>)[key]]));
const stamp = (record: { updatedAt: Date | string }) => new Date(record.updatedAt).toISOString();

export const proposeEditTool = (deps: ToolDeps) =>
  askTool({
    name: 'propose_edit',
    description:
      'Propose correcting an item or a place, linking an attached file to it, or choosing its main picture. Give one of productId, assetId, placeId; then "changes" for its details, "attachment" to link a file, or "fileId" (from get_item) to make a linked photo the main one. The person confirms.',
    effect: 'propose',
    permission: routePermissions(EvidenceController, 'addLink'),
    parameters: z.strictObject({
      productId: id.optional(),
      assetId: id.optional(),
      placeId: id.optional(),
      changes: z.record(z.string(), z.unknown()).optional().describe('Product, asset or place fields with their new values, as the forms have them.'),
      attachment: z.number().int().min(1).optional(),
      fileKind: z.enum(EVIDENCE_KINDS).optional(),
      fileId: id.optional(),
      mainPicture: z.boolean().optional(),
    }),
    async run(principal, { productId, assetId, placeId, changes, attachment, fileKind, fileId, mainPicture = false }, request) {
      if ([productId, assetId, placeId].filter(Boolean).length !== 1) return { error: 'INVALID_ARGUMENTS', message: 'Give exactly one of productId, assetId or placeId.' };
      const target: FileTarget = { productId, assetId, placeId };
      // Reading first: 404 for another household's record.
      const record = productId
        ? await deps.products.detail(principal, productId)
        : assetId
          ? await deps.assets.get(principal, assetId)
          : await deps.places.detail(principal, placeId!);
      const subject = { name: record.name, productId, assetId, placeId };
      const proposed: ProposedChange[] = [];

      if (changes) {
        const updatedAt = 'updatedAt' in record ? stamp(record) : undefined;
        const controller = productId ? ProductsController : assetId ? AssetsController : PlacesController;
        const permissions = routePermissions<{ update: unknown }>(controller, 'update');
        assertAllowed(principal, permissions);
        const parsed = productId
          ? productFields.safeParse(changes)
          : assetId
            ? assetFields.safeParse(changes)
            : updatePlaceSchema.safeParse(changes);
        if (!parsed.success || !Object.keys(parsed.data).length) {
          return { error: 'INVALID_ARGUMENTS', message: parsed.success ? 'Nothing to update' : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ') };
        }
        const command: ProposedChange['command'] = productId
          ? { type: 'product.update', id: productId, input: updateProductSchema.parse({ ...changes, updatedAt }) }
          : assetId
            ? { type: 'asset.update', id: assetId, input: updateAssetSchema.parse({ ...changes, updatedAt }) }
            : { type: 'place.update', id: placeId!, input: updatePlaceSchema.parse(changes) };
        proposed.push({ command, permissions, subject, before: pick(record, parsed.data) });
      }
      if (attachment !== undefined) {
        const file = request.attachments?.[attachment - 1];
        if (!file || !deps.evidence) return { error: 'NO_SUCH_ATTACHMENT', message: 'No file with that number is attached to this message.' };
        const permissions = [...new Set([...routePermissions(EvidenceController, 'register'), ...routePermissions(EvidenceController, 'addLink')])];
        const uploaded = { storageObjectId: file.storageObjectId, kind: fileKind ?? 'photo' };
        proposed.push({ command: { type: 'evidence.link', file: uploaded, target, main: mainPicture }, permissions, subject });
      } else if (fileId) {
        if (!deps.evidence) return { error: 'NOT_AVAILABLE', message: 'Files are not available here.' };
        const linked = (await deps.evidence.detail(principal, fileId)).links.some(
          (link) => (productId && link.productId === productId) || (assetId && link.assetId === assetId) || (placeId && link.placeId === placeId),
        );
        const method = productId ? 'product' : assetId ? 'asset' : 'place';
        proposed.push(
          mainPicture && linked
            ? { command: { type: 'picture.main', evidenceId: fileId, target }, permissions: routePermissions(MainPictureController, method), subject }
            : { command: { type: 'evidence.link', file: { evidenceId: fileId }, target, main: mainPicture }, permissions: routePermissions(EvidenceController, 'addLink'), subject },
        );
      }
      if (!proposed.length) return { error: 'INVALID_ARGUMENTS', message: 'Say what to change: changes, attachment or fileId.' };
      return proposal(...proposed);
    },
  });
