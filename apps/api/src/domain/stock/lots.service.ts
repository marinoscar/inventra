import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { catalogConflict } from '../catalog/catalog.errors';
import { fromDate, inHousehold, lockActiveProduct, nextStamp, toDate } from '../catalog/catalog.scope';
import { FactsService } from '../catalog/facts.service';
import { given, written } from '../catalog/fields';
import type { LotView, PlaceRef } from '../catalog/holdings';
import { PlacesService } from '../places/places.service';
import type { CreateLotInput, UpdateLotInput } from './lots.schemas';
import { lotNotFound } from './stock.errors';

const SELECT = {
  id: true,
  productId: true,
  placeId: true,
  quantity: true,
  state: true,
  openedOn: true,
  expiresOn: true,
  acquiredOn: true,
  lastConfirmedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StockLotSelect;

type LotRow = Prisma.StockLotGetPayload<{ select: typeof SELECT }>;

function view(row: LotRow, places: ReadonlyMap<string, PlaceRef>): LotView {
  return {
    ...row,
    quantity: row.quantity.toNumber(),
    openedOn: fromDate(row.openedOn),
    expiresOn: fromDate(row.expiresOn),
    acquiredOn: fromDate(row.acquiredOn),
    place: (row.placeId && places.get(row.placeId)) || null,
  };
}

const FACT_FIELDS = ['quantity', 'placeId', 'state', 'openedOn', 'expiresOn', 'acquiredOn'] as const;
/** What a person who only says "I checked" has seen. */
const CHECKED_FIELDS = ['quantity', 'placeId'] as const;

/** An amount of one product in one place, with its own dates. */
@Injectable()
export class LotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly facts: FactsService,
  ) {}

  /**
   * Takes in a new lot with its first quantity. The only place a quantity is
   * written: #24 turns this into a `receive` movement.
   */
  receive(principal: Principal, input: CreateLotInput, tx?: Prisma.TransactionClient): Promise<LotView> {
    return inHousehold(
      this.prisma,
      principal,
      async (own, orgId) => {
        const { productId, placeId, quantity, openedOn, expiresOn, acquiredOn, state, checked } = input;
        await lockActiveProduct(own, productId);
        if (placeId) await this.places.lockUsable(own, placeId);
        const { id } = await own.stockLot.create({
          data: {
            orgId,
            productId,
            placeId,
            quantity: new Prisma.Decimal(quantity),
            state,
            openedOn: toDate(openedOn),
            expiresOn: toDate(expiresOn),
            acquiredOn: toDate(acquiredOn),
            lastConfirmedAt: checked ? new Date() : null,
          },
          select: { id: true },
        });
        const by = { orgId, userId: principal.userId };
        await this.facts.record(own, by, { lotId: id }, given(input, FACT_FIELDS), checked ? 'observed' : 'stated');
        return this.find(own, id);
      },
      tx,
    );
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
    const rows = await tx.stockLot.findMany({ where: { productId }, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const places = await this.places.locate(
      tx,
      rows.flatMap((row) => row.placeId ?? []),
    );
    return rows.map((row) => view(row, places));
  }

  async stockLeft(tx: Prisma.TransactionClient, productId: string): Promise<Prisma.Decimal> {
    const sum = await tx.stockLot.aggregate({ where: { productId }, _sum: { quantity: true } });
    return sum._sum.quantity ?? new Prisma.Decimal(0);
  }

  async countByPlace(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<Map<string, number>> {
    const groups = await tx.stockLot.groupBy({ by: ['placeId'], where: { placeId: { in: [...placeIds] } }, _count: { _all: true } });
    return new Map(groups.map((group) => [group.placeId as string, group._count._all]));
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<LotView> {
    const row = await tx.stockLot.findUnique({ where: { id }, select: SELECT });
    if (!row) throw lotNotFound();
    const places = await this.places.locate(tx, row.placeId ? [row.placeId] : []);
    return view(row, places);
  }
}
