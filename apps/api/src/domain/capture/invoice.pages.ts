/** The pages of a capture's documents, and the part of a PDF one job is sent. */
import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';
import { PDFDocument } from 'pdf-lib';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { captureError, captureNotFound } from './capture.errors';
import { MAX_INVOICE_PAGES } from './capture.schemas';
import { partsOf, type PartPlan } from './invoice.map';

/** A PDF that cannot be opened here is sent whole: the model may still read it. */
const load = (bytes: Buffer) => PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }).catch(() => null);

export async function pagesOf(bytes: Buffer): Promise<number> {
  return (await load(bytes))?.getPageCount() || 1;
}

export async function pdfPages(bytes: Buffer, from: number, to: number): Promise<Buffer> {
  const source = await load(bytes);
  if (!source || (from === 1 && to >= source.getPageCount())) return bytes;
  const part = await PDFDocument.create();
  const pages = await part.copyPages(source, Array.from({ length: to - from + 1 }, (_, index) => from - 1 + index));
  pages.forEach((page) => part.addPage(page));
  return Buffer.from(await part.save());
}

@Injectable()
export class InvoicePages {
  constructor(
    private readonly prisma: PrismaService,
    private readonly evidence: EvidenceService,
  ) {}

  /** The parts, naming evidence ids: `withPhotos` turns them into the capture's photos. */
  async plan(orgId: string, files: ReadonlyArray<{ evidenceId: string; mimeType: string }>): Promise<PartPlan[]> {
    const counted: Array<{ photoId: string; pages: number | null }> = [];
    let total = 0;
    for (const { evidenceId, mimeType } of files) {
      let pages: number | null = null;
      if (mimeType === 'application/pdf') {
        const bytes = await this.evidence.pdfBytes(orgId, evidenceId);
        pages = bytes ? await pagesOf(bytes) : 1;
      }
      total += pages ?? 1;
      if (total > MAX_INVOICE_PAGES) throw captureError('CAPTURE_TOO_MANY_PAGES');
      counted.push({ photoId: evidenceId, pages });
    }
    return partsOf(counted);
  }

  /** For a capture that is there, before it is read as a document. */
  async planFor(principal: Principal, sessionId: string): Promise<PartPlan[]> {
    const photos = await inHousehold(this.prisma, principal, (tx) =>
      tx.capturePhoto.findMany({ where: { sessionId, isLabel: false }, orderBy: { position: 'asc' }, select: { evidenceId: true } }),
    );
    if (photos.length === 0) throw captureNotFound();
    const files = await this.evidence.describe(principal, photos.map((photo) => photo.evidenceId));
    return this.plan(
      principal.activeOrgId!,
      photos.map(({ evidenceId }) => ({ evidenceId, mimeType: files.get(evidenceId)?.mimeType ?? 'image/jpeg' })),
    );
  }

  async withPhotos(tx: Prisma.TransactionClient, sessionId: string, parts: PartPlan[]): Promise<PartPlan[]> {
    if (!parts.length) return parts;
    const photos = await tx.capturePhoto.findMany({ where: { sessionId }, select: { id: true, evidenceId: true } });
    const idOf = new Map(photos.map((photo) => [photo.evidenceId, photo.id]));
    return parts.map((part) => ({ ...part, photoIds: part.photoIds.flatMap((evidenceId) => idOf.get(evidenceId) ?? []) }));
  }
}
