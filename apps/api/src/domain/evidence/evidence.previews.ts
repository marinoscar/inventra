import { Injectable } from '@nestjs/common';
import { buildObjectKey } from '@marinoscar/platform-api/storage';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { EVIDENCE_PREVIEWS_PREFIX_ID, EvidenceFiles } from './evidence.files';
import { applyFocus } from './evidence.focus';
import { previewObjects, type PreviewObjects } from './evidence.pictures';
import type { Rendered } from './evidence.render';

const isDocument = ({ kind, mimeType }: { kind: string; mimeType: string }) =>
  mimeType === 'application/pdf' || ['invoice', 'manual', 'warranty'].includes(kind);

/**
 * Stores the small versions of one piece of evidence and marks it `ready`: for
 * a photo from the preview job, for a PDF from the page the browser drew.
 */
@Injectable()
export class EvidencePreviews {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: EvidenceFiles,
  ) {}

  /**
   * Records the files before writing them, so that deleting the picture or the
   * household always finds them. Each is an ordinary storage object with no
   * uploader, which is what the household's removal deletes.
   */
  async keep(orgId: string, evidenceId: string, rendered: Rendered): Promise<boolean> {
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
    if (!recorded) return false;

    for (const { bytes, key } of planned) await this.files.write(store.provider, key, bytes, 'image/webp');

    const done = await this.prisma.runInOrg(orgId, async (tx) => {
      const evidence = await tx.evidence.findUnique({ where: { id: evidenceId }, select: { kind: true, mimeType: true } });
      // A document has no automatic frame: small, it shows the top of its page.
      const document = !!evidence && isDocument(evidence);
      const { count } = await tx.evidence.updateMany({
        where: { id: evidenceId },
        data: {
          width: rendered.width,
          height: rendered.height,
          color: rendered.color,
          backdrop: rendered.backdrop,
          autoFocus: document ? Prisma.DbNull : { ...rendered.focus },
          previewState: 'ready',
        },
      });
      if (count > 0 && !document) await applyFocus(tx, evidenceId, rendered.focus, 'auto');
      return count > 0;
    });
    // Deleted while the files were being written: nothing may be left behind.
    if (!done) for (const { key } of planned) await store.provider.delete(key);
    return done;
  }
}
