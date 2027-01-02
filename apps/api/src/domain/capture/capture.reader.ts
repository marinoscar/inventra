import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { captureNotFound } from './capture.errors';
import { CapturePresence } from './capture.presence';
import { CaptureProducts } from './capture.products';
import { CaptureRepair } from './capture.repair';
import { ItemLookupService } from './lookup.service';
import type { ListCapturesQuery } from './capture.schemas';
import { LIMITS } from './capture.scope';
import { OPEN } from './capture.sections';
import { SESSION_INCLUDE, captureView, type CaptureView, type SessionRow } from './capture.view';

/** Captures as the screens read them: place and product names, stock held, and pictures. */
@Injectable()
export class CaptureReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly known: CaptureProducts,
    private readonly repairs: CaptureRepair,
    private readonly evidence: EvidenceService,
    private readonly presence: CapturePresence,
    private readonly lookups: ItemLookupService,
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
    const { rows, places, products, standings, directory, web } = await inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        let rows = await read(tx);
        if (await this.repairs.repair(tx, rows)) rows = await read(tx);
        const proposals = rows.flatMap((row) => row.proposals);
        const places = await this.places.locate(
          tx,
          [...rows.map((row) => row.placeId), ...proposals.map((proposal) => proposal.placeId)].flatMap((id) => id ?? []),
        );
        const products = await this.known.read(tx, proposals.flatMap((proposal) => proposal.productId ?? []));
        const standings = await this.presence.read(
          tx,
          rows.flatMap((row) => {
            const capture = { rows: row.proposals, looking: row.status === 'processing' };
            return row.proposals.map((proposal) => ({ proposal, capturePlaceId: row.purpose === 'items' ? row.placeId : null, capture }));
          }),
          products,
        );
        const directory = rows.some((row) => row.purpose === 'place') ? await this.places.directory(tx) : [];
        const web = await this.lookups.read(tx, proposals.flatMap((proposal) => proposal.lookupId ?? []));
        return { rows, places, products, standings, directory, web };
      },
      undefined,
      LIMITS,
    );
    // Outside the transaction: signing links reads the store.
    const pictures = await this.evidence.describe(
      principal,
      rows.flatMap((row) => row.photos.map((photo) => photo.evidenceId)),
    );
    return rows.map((row) => captureView(row, { places, products, standings, pictures, directory, web }));
  }
}
