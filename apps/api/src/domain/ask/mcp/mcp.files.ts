import { z } from 'zod';

/** What one file may weigh, decoded. Bigger ones are uploaded in the web app. */
export const MCP_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const MCP_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'] as const;
/** One file of the biggest size in base64, with room for the rest of the message. */
export const MCP_BODY_LIMIT_BYTES = 12 * 1024 * 1024;

/** A photo or PDF sent as content. There is no address to fetch: the bytes, or nothing. */
export const mcpFilesSchema = z
  .array(
    z.strictObject({
      name: z.string().trim().min(1).max(120),
      mimeType: z.enum(MCP_FILE_TYPES),
      data: z.base64().max(Math.ceil(MCP_FILE_MAX_BYTES / 3) * 4),
    }),
  )
  .min(1)
  .max(5);
