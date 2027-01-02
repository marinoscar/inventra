import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { LotsService } from '../stock/lots.service';
import { captureNotFound } from './capture.errors';
import type { ListCapturesQuery } from './capture.schemas';
import { SESSION_INCLUDE, captureView, type CaptureView, type SessionRow } from './capture.view';

/** Captures as the screens read them: place and product names, stock held, and pictures. */
@Injectable()
export class CaptureReader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly products: ProductsService,
    private readonly lots: LotsService,
    private readonly evidence: EvidenceService,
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
      const where: Prisma.CaptureSessionWhereInput = status ? { status } : {};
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
    const { rows, places, products, directory } = await inHousehold(this.prisma, principal, async (tx) => {
      const rows = await read(tx);
      const proposals = rows.flatMap((row) => row.proposals);
      const places = await this.places.locate(
        tx,
        [...rows.map((row) => row.placeId), ...proposals.map((proposal) => proposal.placeId)].flatMap((id) => id ?? []),
      );
      const found = await this.products.brief(tx, [...new Set(proposals.flatMap((proposal) => proposal.productId ?? []))]);
      const products = new Map<string, { id: string; name: string; held: number; archived: boolean }>();
      for (const { id, name, archivedAt } of found) {
        const held = await this.lots.stockLeft(tx, id);
        products.set(id, { id, name, held: held.toNumber(), archived: archivedAt !== null });
      }
      const directory = rows.some((row) => row.purpose === 'place') ? await this.places.directory(tx) : [];
      return { rows, places, products, directory };
    });
    // Outside the transaction: signing links reads the store.
    const pictures = await this.evidence.describe(
      principal,
      rows.flatMap((row) => row.photos.map((photo) => photo.evidenceId)),
    );
    return rows.map((row) => captureView(row, { places, products, pictures, directory }));
  }
}
