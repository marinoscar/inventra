import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { JobHandlerRegistry, type Job, type JobHandler } from '@marinoscar/platform-api/jobs';
import { buildObjectKey } from '@marinoscar/platform-api/storage';
import { z } from 'zod';

import { PrismaService } from '../../prisma/prisma.service';
import { EVIDENCE_PREVIEW_JOB, EVIDENCE_PREVIEWS_PREFIX_ID, EvidenceFiles, type StoredFile } from './evidence.files';
import { applyFocus } from './evidence.focus';
import { previewObjects, type PreviewObjects } from './evidence.pictures';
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
      await this.keep(orgId, evidenceId, rendered);
    } catch (error) {
      if (job.attempts >= this.profile.maxAttempts) await this.fail(orgId, evidenceId);
      throw error;
    }
  }

  private async fail(orgId: string, evidenceId: string): Promise<void> {
    await this.prisma.runInOrg(orgId, (tx) => tx.evidence.updateMany({ where: { id: evidenceId }, data: { previewState: 'failed' } }));
  }

  /**
   * Records the files before writing them, so that deleting the picture or the
   * household always finds them. Each is an ordinary storage object with no
   * uploader, which is what the household's removal deletes.
   */
  private async keep(orgId: string, evidenceId: string, rendered: Rendered): Promise<void> {
    const store = await this.files.activeStore();
    const planned = rendered.files.map(({ sizes, bytes }) => ({
      sizes,
      bytes,
      name: `${sizes[0]}.webp`,
      key: buildObjectKey(EVIDENCE_PREVIEWS_PREFIX_ID, { orgId }, evidenceId, `${sizes[0]}.webp`),
    }));

    const recorded = await this.prisma.runInOrg(orgId, async (tx) => {
      // The picture cannot be deleted while its files are being recorded.
      const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM evidence WHERE id = ${evidenceId}::uuid FOR UPDATE`;
      if (held.length === 0) return false;
      const before = await tx.evidence.findUniqueOrThrow({ where: { id: evidenceId }, select: { previews: true } });
      const previews: PreviewObjects = { ...previewObjects(before.previews) };
      for (const { sizes, bytes, name, key } of planned) {
        const row = {
          name,
          size: BigInt(bytes.length),
          mimeType: 'image/webp',
          storageProvider: store.provider.kind,
          bucket: store.provider.getBucket(),
          status: 'ready' as const,
        };
        const object = await tx.storageObject.upsert({
          where: { storageKey: key },
          create: { ...row, storageKey: key, orgId },
          update: row,
          select: { id: true },
        });
        for (const size of sizes) previews[`${size}`] = object.id;
      }
      await tx.evidence.update({ where: { id: evidenceId }, data: { previews } });
      return true;
    });
    if (!recorded) return;

    for (const { bytes, key } of planned) await this.files.write(store.provider, key, bytes, 'image/webp');

    const done = await this.prisma.runInOrg(orgId, async (tx) => {
      const { count } = await tx.evidence.updateMany({
        where: { id: evidenceId },
        data: {
          width: rendered.width,
          height: rendered.height,
          color: rendered.color,
          backdrop: rendered.backdrop,
          autoFocus: { ...rendered.focus },
          previewState: 'ready',
        },
      });
      if (count > 0) await applyFocus(tx, evidenceId, rendered.focus, 'auto');
      return count > 0;
    });
    // Deleted while the files were being written: nothing may be left behind.
    if (!done) for (const { key } of planned) await store.provider.delete(key);
  }
}
