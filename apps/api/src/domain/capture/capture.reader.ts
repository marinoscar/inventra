import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { captureNotFound } from './capture.errors';
import { CaptureMatching } from './capture.matching';
import { CapturePresence } from './capture.presence';
import { CaptureProducts } from './capture.products';
import { CaptureRecovery } from './capture.recovery';
import type { ListCapturesQuery } from './capture.schemas';
import { LIMITS, lockSession } from './capture.scope';
import { OPEN } from './capture.sections';
import { SESSION_INCLUDE, captureView, type CaptureView, type SessionRow } from './capture.view';
import { OPEN_STATUSES } from './proposal-state';

/** Captures as the screens read them: place and product names, stock held, and pictures. */
@Injectable()
export class CaptureReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly known: CaptureProducts,
    private readonly matching: CaptureMatching,
    private readonly recovery: CaptureRecovery,
    private readonly evidence: EvidenceService,
    private readonly presence: CapturePresence,
  ) {}

  async get(principal: Principal, sessionId: string): Promise<CaptureView> {
    const [view] = await this.views(principal, async (tx) => {
      const row = await tx.captureSession.findUnique({ where: { id: sessionId }, include: SESSION_INCLUDE });
      if (!row) throw captureNotFound();
      return [row];
    });
    return view!;
  }

  async list(principal: Principal, { status, page, pageSize }: ListCapturesQuery) {
    let total = 0;
    const items = await this.views(principal, async (tx) => {
      const where: Prisma.CaptureSessionWhereInput = status === 'open' ? OPEN : status ? { status } : {};
      total = await tx.captureSession.count({ where });
      return tx.captureSession.findMany({
        where,
        include: SESSION_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
    });
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  private async views(principal: Principal, read: (tx: Prisma.TransactionClient) => Promise<SessionRow[]>): Promise<CaptureView[]> {
    const { rows, places, products, standings, directory } = await inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        let rows = await read(tx);
        if (await this.repair(tx, rows)) rows = await read(tx);
        const proposals = rows.flatMap((row) => row.proposals);
        const places = await this.places.locate(
          tx,
          [...rows.map((row) => row.placeId), ...proposals.map((proposal) => proposal.placeId)].flatMap((id) => id ?? []),
        );
        const products = await this.known.read(tx, proposals.flatMap((proposal) => proposal.productId ?? []));
        const standings = await this.presence.read(
          tx,
          rows.flatMap((row) => row.proposals.map((proposal) => ({ proposal, capturePlaceId: row.purpose === 'items' ? row.placeId : null }))),
          products,
        );
        const directory = rows.some((row) => row.purpose === 'place') ? await this.places.directory(tx) : [];
        return { rows, places, products, standings, directory };
      },
      undefined,
      LIMITS,
    );
    // Outside the transaction: signing links reads the store.
    const pictures = await this.evidence.describe(
      principal,
      rows.flatMap((row) => row.photos.map((photo) => photo.evidenceId)),
    );
    return rows.map((row) => captureView(row, { places, products, standings, pictures, directory }));
  }

  /**
   * Before a capture is shown: one whose job is gone is `failed`, and a proposal
   * pointing at an archived product, or in a capture of a place and matching
   * something added since, is matched again. True: read again.
   */
  private async repair(tx: Prisma.TransactionClient, rows: readonly SessionRow[]): Promise<boolean> {
    const isOpen = (proposal: SessionRow['proposals'][number]) => (OPEN_STATUSES as readonly string[]).includes(proposal.status);
    const archived = await this.matching.staleSessions(tx, rows.flatMap((row) => row.proposals.filter(isOpen)));
    const placed = rows.filter((row) => row.purpose === 'items' && row.placeId).map((row) => row.id);
    const behind = placed.length ? await this.matching.behind(tx, { sessionId: { in: placed } }) : [];
    const abandoned = await this.recovery.abandoned(tx, rows.filter((row) => row.status === 'processing').map((row) => row.id));
    let changed = false;
    // Locked in one order, so two readers never wait on each other.
    for (const row of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
      const reading = row.proposals.filter((proposal) => isOpen(proposal) && proposal.labelReading === 'reading');
      const rereading = row.proposals.filter((proposal) => isOpen(proposal) && proposal.photoReading === 'reading');
      const lost = abandoned.has(row.id);
      const late = behind.filter((proposal) => proposal.sessionId === row.id).map((proposal) => proposal.id);
      if (!lost && !reading.length && !rereading.length && !archived.has(row.id) && !late.length) continue;
      await lockSession(tx, row.id);
      if (lost) changed = Boolean(await this.recovery.failAbandonedCapture(tx, row.id)) || changed;
      for (const proposal of reading) changed = (await this.recovery.failAbandonedLabel(tx, proposal.id)) || changed;
      for (const proposal of rereading) changed = (await this.recovery.failAbandonedPhotoReading(tx, proposal.id)) || changed;
      if (late.length) {
        await this.matching.run(tx, { id: { in: late } });
        changed = true;
      }
      if (archived.has(row.id)) changed = (await this.matching.rematchArchived(tx, { sessionId: row.id })) || changed;
    }
    return changed;
  }
}
