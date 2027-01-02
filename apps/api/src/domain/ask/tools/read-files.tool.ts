import { z } from 'zod';

import { CapturesController } from '../../capture/captures.controller';
import { CAPTURE_PURPOSES, CAPTURE_SUBJECTS, createCaptureSchema } from '../../capture/capture.schemas';
import { id } from '../../catalog/fields';
import { EvidenceController } from '../../evidence/evidence.controller';
import type { ToolDeps } from './deps';
import { askTool, cut, routePermissions } from './types';

export const readFilesTool = (deps: ToolDeps) =>
  askTool({
    name: 'read_files',
    description: 'Start reading photos attached to this message, to add what they show. The proposals arrive on the capture, which the person reviews; nothing is added.',
    effect: 'propose',
    permission: [...new Set([...routePermissions(CapturesController, 'create'), ...routePermissions(EvidenceController, 'register')])],
    parameters: z.strictObject({
      /** 1 for the first attached file; all of them when left out. */
      attachments: z.array(z.number().int().min(1)).min(1).optional(),
      purpose: z.enum(CAPTURE_PURPOSES).optional(),
      subject: z.enum(CAPTURE_SUBJECTS).optional(),
      placeId: id.optional(),
    }),
    async run(principal, { attachments, purpose, subject, placeId }, request) {
      if (!deps.captures || !deps.evidence) return { error: 'NOT_AVAILABLE', message: 'Reading photos is not available here.' };
      const attached = request.attachments ?? [];
      const chosen = attachments ? [...new Set(attachments)].map((number) => attached[number - 1]) : attached;
      if (!chosen.length || chosen.some((file) => !file)) return { error: 'NO_SUCH_ATTACHMENT', message: 'No file with that number is attached to this message.' };
      const evidenceIds: string[] = [];
      for (const file of chosen) {
        evidenceIds.push((await deps.evidence.register(principal, { storageObjectId: file!.storageObjectId, kind: 'photo' })).id);
      }
      const capture = await deps.captures.create(principal, createCaptureSchema.parse({ evidenceIds: [...new Set(evidenceIds)], purpose, subject, placeId }));
      const proposals = cut(capture.proposals);
      return {
        captureId: capture.id,
        status: capture.status,
        proposals: proposals.rows.map(({ id: proposalId, status, name, quantity }) => ({ proposalId, status, name, quantity })),
        more: proposals.more,
      };
    },
  });
