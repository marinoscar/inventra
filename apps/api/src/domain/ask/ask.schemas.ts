import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

import { id } from '../catalog/fields';

export const sendMessageSchema = z
  .strictObject({
    /** May be empty when files are attached. */
    text: z.string().trim().max(2000),
    evidenceIds: z.array(id).max(10).optional(),
  })
  .refine((message) => message.text !== '' || Boolean(message.evidenceIds?.length), { message: 'Write something or attach a file', path: ['text'] });
export const listConversationsSchema = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export class SendMessageDto extends createZodDto(sendMessageSchema) {}
export class ListConversationsDto extends createZodDto(listConversationsSchema) {}
