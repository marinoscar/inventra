import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { EVIDENCE_PREVIEW_JOB, EvidenceFiles, type StoredFile } from './evidence.files';
import { EvidencePreviews } from './evidence.previews';
import { renderPicture, type Rendered } from './evidence.render';

const payloadSchema = z.object({ evidenceId: z.uuid(), orgId: z.uuid() });

/**
 * Makes the small versions of one picture and reads its size, colour, backdrop
 * and automatic frame. Queued when the file is kept. Running it again makes the
 * same files in the same places. Server only.
 *
 * A file that cannot be decoded (broken, or HEIC) is `failed` and stays as it
 * is. Trouble with the store is retried.
 */
@Injectable()
export class EvidencePreviewHandler implements JobHandler, OnModuleInit {
  readonly type = EVIDENCE_PREVIEW_JOB;
  readonly label = 'Make small versions of a photo';
  readonly profile = { maxRuntimeMs: 5 * 60_000, maxAttempts: 3 };
  private readonly logger = new Logger(EvidencePreviewHandler.name);

  constructor(
    private readonly registry: JobHandlerRegistry,
    private readonly prisma: PrismaService,
    private readonly files: EvidenceFiles,
    private readonly previews: EvidencePreviews,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async process(job: Job): Promise<void> {
    const { evidenceId, orgId } = payloadSchema.parse(job.payload);
    const evidence = await this.prisma.runInOrg(orgId, (tx) =>
      tx.evidence.findUnique({
        where: { id: evidenceId },
        select: { object: { select: { storageKey: true, storageProvider: true, bucket: true, mimeType: true } } },
      }),
    );
    if (!evidence) return;

    try {
      const bytes = await this.files.read(evidence.object as StoredFile);
      let rendered: Rendered;
      try {
        rendered = await renderPicture(bytes);
      } catch (error) {
        this.logger.warn(`No small versions of evidence ${evidenceId}: ${error instanceof Error ? error.message : String(error)}`);
        await this.fail(orgId, evidenceId);
        return;
      }
      await this.previews.keep(orgId, evidenceId, rendered);
    } catch (error) {
      if (job.attempts >= this.profile.maxAttempts) await this.fail(orgId, evidenceId);
      throw error;
    }
  }

  private async fail(orgId: string, evidenceId: string): Promise<void> {
    await this.prisma.runInOrg(orgId, (tx) => tx.evidence.updateMany({ where: { id: evidenceId }, data: { previewState: 'failed' } }));
  }
}
