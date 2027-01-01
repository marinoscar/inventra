import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { EVIDENCE_PREVIEW_JOB, EvidenceFiles, type StoredFile } from './evidence.files';
import { itemTarget, lockItems, promoteMain, type ItemTarget } from './evidence.main';
import { EvidencePreviews } from './evidence.previews';
import { renderPicture, type Rendered } from './evidence.render';
import { LINK_TARGET_KEYS } from './evidence.schemas';
import { targetOf } from './evidence.view';

const payloadSchema = z.object({ evidenceId: z.uuid(), orgId: z.uuid() });

/**
 * Makes the small versions of one picture and reads its size, colour, backdrop
 * and automatic frame. Queued when the file is kept. Running it again makes the
 * same files in the same places. Server only.
 *
 * A file that cannot be decoded (broken or too large) is `failed` and stays as
 * it is. Trouble with the store is retried.
 *
 * An HEIC shows only through its small versions: once they are there it can be
 * the main picture of an item that has none, and when they are given up it no
 * longer is one.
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
        select: { mimeType: true, object: { select: { storageKey: true, storageProvider: true, bucket: true, mimeType: true } } },
      }),
    );
    if (!evidence) return;
    const heic = evidence.mimeType === 'image/heic';

    try {
      const bytes = await this.files.read(evidence.object as StoredFile);
      let rendered: Rendered;
      try {
        rendered = await renderPicture(bytes);
      } catch (error) {
        this.logger.warn(`No small versions of evidence ${evidenceId}: ${error instanceof Error ? error.message : String(error)}`);
        await this.fail(orgId, evidenceId, heic);
        return;
      }
      if ((await this.previews.keep(orgId, evidenceId, rendered)) && heic) await this.settleMain(orgId, evidenceId);
    } catch (error) {
      if (job.attempts >= this.profile.maxAttempts) await this.fail(orgId, evidenceId, heic);
      throw error;
    }
  }

  private async fail(orgId: string, evidenceId: string, heic: boolean): Promise<void> {
    await this.prisma.runInOrg(orgId, (tx) => tx.evidence.updateMany({ where: { id: evidenceId }, data: { previewState: 'failed' } }));
    if (heic) await this.settleMain(orgId, evidenceId);
  }

  /** Gives every item of this file the main picture it should have now. */
  private async settleMain(orgId: string, evidenceId: string): Promise<void> {
    await this.prisma.runInOrg(orgId, async (tx) => {
      // The file first, then its items: the order every command takes them in.
      const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM evidence WHERE id = ${evidenceId}::uuid FOR UPDATE`;
      if (held.length === 0) return;
      const where = { evidenceId };
      const select = Object.fromEntries(LINK_TARGET_KEYS.map((key) => [key, true])) as Record<(typeof LINK_TARGET_KEYS)[number], true>;
      const items = (await tx.evidenceLink.findMany({ where, select }))
        .map((link) => itemTarget(targetOf(link)))
        .filter((item): item is ItemTarget => item !== null);
      await lockItems(tx, orgId, items);
      const { previewState } = await tx.evidence.findUniqueOrThrow({ where: { id: evidenceId }, select: { previewState: true } });
      if (previewState === 'failed') await tx.evidenceLink.updateMany({ where: { ...where, isMain: true }, data: { isMain: false } });
      for (const item of items) await promoteMain(tx, item);
    });
  }
}
