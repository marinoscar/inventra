import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { catalogConflict } from '../catalog/catalog.errors';
import { inHousehold, nextStamp, toDate } from '../catalog/catalog.scope';
import { FactsService } from '../catalog/facts.service';
import { written } from '../catalog/fields';
import type { LotView, PlaceRef } from '../catalog/holdings';
import { LOT_SELECT, lotView } from './lot-view';
import { MovementsService } from './movements.service';
import { PlacesService } from '../places/places.service';
import type { CreateLotInput, UpdateLotInput } from './lots.schemas';
import { lotNotFound } from './stock.errors';

/** What a person who only says "I checked" has seen. */
const CHECKED_FIELDS = ['quantity', 'placeId'] as const;

/** An amount of one product in one place, with its own dates. */
@Injectable()
export class LotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly facts: FactsService,
    private readonly movements: MovementsService,
  ) {}

  /**
   * Takes in a new lot with its first quantity, as a `receive` movement. For the
   * routes that add a lot without a key of their own.
   */
  receive(principal: Principal, input: CreateLotInput, tx?: Prisma.TransactionClient): Promise<LotView> {
    return this.movements.receive(principal, input, { key: `lot:${randomUUID()}` }, tx).then((done) => done.lots[0]!);
  }

  /** One lot with its place, for a screen that only has its id (a file linked to it). */
  detail(principal: Principal, lotId: string): Promise<LotView> {
    return inHousehold(this.prisma, principal, (tx) => this.find(tx, lotId));
  }

  /** Dates and state only. */
  update(principal: Principal, lotId: string, input: UpdateLotInput): Promise<LotView> {
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const before = await this.find(tx, lotId);
      const { updatedAt, openedOn, expiresOn, acquiredOn, state, checked } = input;
      const { count } = await tx.stockLot.updateMany({
        where: { id: before.id, updatedAt: new Date(updatedAt) },
        data: {
          state,
          openedOn: toDate(openedOn),
          expiresOn: toDate(expiresOn),
          acquiredOn: toDate(acquiredOn),
          lastConfirmedAt: checked ? new Date() : undefined,
          updatedAt: nextStamp(before.updatedAt),
        },
      });
      if (count === 0) throw catalogConflict('RECORD_CHANGED');
      const after = await this.find(tx, before.id);
      const sent = (['state', 'openedOn', 'expiresOn', 'acquiredOn'] as const).filter((field) => input[field] !== undefined);
      const fields = checked && sent.length === 0 ? CHECKED_FIELDS : sent;
      await this.facts.record(
        tx,
        { orgId, userId: principal.userId },
        { lotId: before.id },
        written({ ...before }, { ...after }, fields, checked),
        checked ? 'observed' : 'stated',
      );
      return after;
    });
  }

  /** A product's lots, oldest first. */
  async ofProduct(tx: Prisma.TransactionClient, productId: string): Promise<LotView[]> {
    const rows = await tx.stockLot.findMany({ where: { productId }, select: LOT_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const places = await this.places.locate(
      tx,
      rows.flatMap((row) => row.placeId ?? []),
    );
    return rows.map((row) => lotView(row, places));
  }

  async stockLeft(tx: Prisma.TransactionClient, productId: string): Promise<Prisma.Decimal> {
    const sum = await tx.stockLot.aggregate({ where: { productId }, _sum: { quantity: true } });
    return sum._sum.quantity ?? new Prisma.Decimal(0);
  }

  /** Whether the product was ever kept as stock: emptied lots count. */
  async hasLots(tx: Prisma.TransactionClient, productId: string): Promise<boolean> {
    return (await tx.stockLot.count({ where: { productId }, take: 1 })) > 0;
  }

  /**
   * What each of these products has in each place (null: no place), in one
   * query. An emptied lot is there with 0: the product was kept as stock.
   */
  async byPlace(tx: Prisma.TransactionClient, productIds: readonly string[]) {
    const groups = await tx.stockLot.groupBy({ by: ['productId', 'placeId'], where: { productId: { in: [...productIds] } }, _sum: { quantity: true } });
    return groups.map(({ productId, placeId, _sum }) => ({ productId, placeId, quantity: _sum.quantity ?? new Prisma.Decimal(0) }));
  }

  /** Lots that still hold something. An emptied lot is history, not a thing in a place. */
  async countByPlace(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<Map<string, number>> {
    const groups = await tx.stockLot.groupBy({ by: ['placeId'], where: { placeId: { in: [...placeIds] }, quantity: { gt: 0 } }, _count: { _all: true } });
    return new Map(groups.map((group) => [group.placeId as string, group._count._all]));
  }

  /** Before a place is deleted: its emptied lots stay, with no place. */
  async releaseEmpty(tx: Prisma.TransactionClient, placeId: string): Promise<void> {
    await tx.stockLot.updateMany({ where: { placeId, quantity: 0 }, data: { placeId: null } });
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<LotView> {
    const row = await tx.stockLot.findUnique({ where: { id }, select: LOT_SELECT });
    if (!row) throw lotNotFound();
    const places = await this.places.locate(tx, row.placeId ? [row.placeId] : []);
    return lotView(row, places);
  }
}
