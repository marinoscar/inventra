import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { amount, id } from '../catalog/fields';

const edit = z.strictObject({
  index: z.number().int().min(0).max(9),
  quantity: amount.positive().optional(),
  countedQuantity: amount.nonnegative().optional(),
  lotId: id.optional(),
  /** Where it goes: the destination of a move, the place of what is added. */
  placeId: id.optional(),
  /** The whole form of a new item, as `POST /api/inventory/items` takes it. */
  item: z.record(z.string(), z.unknown()).optional(),
});
export const editProposalSchema = z.strictObject({ edits: z.array(edit).min(1).max(10) });
export type EditProposalInput = z.infer<typeof editProposalSchema>;
export class EditProposalDto extends createZodDto(editProposalSchema) {}

/** `updatedAt` as the proposal the person is looking at had it. */
export const confirmProposalSchema = z.strictObject({ updatedAt: z.iso.datetime() });
export type ConfirmProposalInput = z.infer<typeof confirmProposalSchema>;
export class ConfirmProposalDto extends createZodDto(confirmProposalSchema) {}
