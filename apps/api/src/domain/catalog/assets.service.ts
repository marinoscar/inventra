import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import type { CreateAssetInput, UpdateAssetInput } from './assets.schemas';
import { assetNotFound, catalogConflict } from './catalog.errors';
import { fromDate, inHousehold, lockActiveProduct, nextStamp, toDate } from './catalog.scope';
import { FactsService, suggesting } from './facts.service';
import type { FactSource } from './facts.rules';
import { given, written } from './fields';
import { HoldingsRegistry, type PlaceRef } from './holdings';

const SELECT = {
  id: true,
  productId: true,
  name: true,
  serialNumber: true,
  condition: true,
  placeId: true,
  acquiredOn: true,
  lastConfirmedAt: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AssetSelect;

type AssetRow = Prisma.AssetGetPayload<{ select: typeof SELECT }>;

function view({ acquiredOn, ...asset }: AssetRow, places: ReadonlyMap<string, PlaceRef>) {
  return { ...asset, acquiredOn: fromDate(acquiredOn), place: (asset.placeId && places.get(asset.placeId)) || null };
}

export type AssetView = ReturnType<typeof view>;

const FACT_FIELDS = ['name', 'serialNumber', 'condition', 'placeId', 'acquiredOn'] as const;
/** What a person who only says "I checked" has seen. */
const CHECKED_FIELDS = ['condition', 'placeId'] as const;

/** One physical thing with its own identity and life. It has no quantity. */
@Injectable()
export class AssetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly facts: FactsService,
    private readonly holdings: HoldingsRegistry,
  ) {}

  create(
    principal: Principal,
    input: CreateAssetInput,
    tx?: Prisma.TransactionClient,
    { suggested }: { suggested?: ReadonlySet<string> } = {},
  ): Promise<AssetView> {
    return inHousehold(
      this.prisma,
      principal,
      async (own, orgId) => {
        const { productId, acquiredOn, checked, ...columns } = input;
        await lockActiveProduct(own, productId);
        if (columns.placeId) await this.holdings.get().lockPlace(own, columns.placeId);
        const { id } = await own.asset.create({
          data: { ...columns, orgId, productId, acquiredOn: toDate(acquiredOn), lastConfirmedAt: checked ? new Date() : null },
          select: { id: true },
        });
        const by = { orgId, userId: principal.userId };
        await this.facts.record(own, by, { assetId: id }, suggesting(given(input, FACT_FIELDS), suggested), checked ? 'observed' : 'stated');
        return this.find(own, id);
      },
      tx,
    );
  }

  get(principal: Principal, assetId: string): Promise<AssetView> {
    return inHousehold(this.prisma, principal, (tx) => this.find(tx, assetId));
  }

  update(principal: Principal, assetId: string, input: UpdateAssetInput, outer?: Prisma.TransactionClient, source?: FactSource): Promise<AssetView> {
    return inHousehold(this.prisma, principal, async (tx, orgId) => {
      const before = await this.find(tx, assetId);
      const { updatedAt, acquiredOn, checked, ...columns } = input;
      const { count } = await tx.asset.updateMany({
        where: { id: before.id, updatedAt: new Date(updatedAt) },
        data: {
          ...columns,
          acquiredOn: toDate(acquiredOn),
          lastConfirmedAt: checked ? new Date() : undefined,
          updatedAt: nextStamp(before.updatedAt),
        },
      });
      if (count === 0) throw catalogConflict('RECORD_CHANGED');
      const after = await this.find(tx, before.id);
      const sent = FACT_FIELDS.filter((field) => field !== 'placeId' && input[field] !== undefined);
      const fields = checked && sent.length === 0 ? CHECKED_FIELDS : sent;
      await this.facts.record(
        tx,
        { orgId, userId: principal.userId },
        { assetId: before.id },
        written(before, after, fields, checked),
        source ?? (checked ? 'observed' : 'stated'),
      );
      return after;
    }, outer);
  }

  /**
   * Doing it twice keeps the first date. The asset keeps its place. Restoring
   * is refused while the product is archived (the asset would stay hidden), and
   * for an asset that was disposed of: undoing that brings it back, with its
   * history.
   */
  setArchived(principal: Principal, assetId: string, archived: boolean, outer?: Prisma.TransactionClient): Promise<AssetView> {
    return inHousehold(this.prisma, principal, async (tx) => {
      const asset = await this.find(tx, assetId);
      if (!archived) {
        await lockActiveProduct(tx, asset.productId);
        // The asset row is what a disposal locks, so neither misses the other.
        if (asset.archivedAt) {
          await this.lockForMovement(tx, asset.id);
          if (await this.holdings.get().isDisposed(tx, asset.id)) throw catalogConflict('ASSET_DISPOSED');
        }
      }
      if (archived !== Boolean(asset.archivedAt)) {
        await tx.asset.updateMany({
          where: { id: asset.id, archivedAt: archived ? null : { not: null } },
          data: { archivedAt: archived ? new Date() : null, updatedAt: nextStamp(asset.updatedAt) },
        });
      }
      return this.find(tx, asset.id);
    }, outer);
  }

  /** Locks an asset until the caller's transaction ends. For the stock context's movements. */
  async lockForMovement(tx: Prisma.TransactionClient, assetId: string): Promise<AssetView> {
    const rows = await tx.$queryRaw<unknown[]>`SELECT 1 FROM assets WHERE id = ${assetId}::uuid FOR UPDATE`;
    if (rows.length === 0) throw assetNotFound();
    return this.find(tx, assetId);
  }

  /**
   * The place of an asset, written only as part of a movement (stock context).
   * `archived` also archives it (a disposed thing is in no place) or brings it
   * back (a disposal undone).
   */
  async relocate(
    tx: Prisma.TransactionClient,
    by: { orgId: string; userId: string },
    asset: AssetView,
    placeId: string | null,
    { archived }: { archived?: boolean } = {},
  ): Promise<void> {
    await tx.asset.update({
      where: { id: asset.id },
      data: {
        placeId,
        archivedAt: archived === undefined ? undefined : archived ? new Date() : null,
        updatedAt: nextStamp(asset.updatedAt),
      },
    });
    await this.facts.record(tx, by, { assetId: asset.id }, [{ field: 'placeId', changed: true, cleared: placeId === null }], 'stated');
  }

  /** The assets directly in a place that are still in use. */
  async idsInPlace(tx: Prisma.TransactionClient, placeId: string): Promise<string[]> {
    const rows = await tx.asset.findMany({ where: { placeId, archivedAt: null }, select: { id: true }, orderBy: { id: 'asc' } });
    return rows.map((row) => row.id);
  }

  /** A product's assets, archived ones included. */
  async ofProduct(tx: Prisma.TransactionClient, productId: string): Promise<AssetView[]> {
    const rows = await tx.asset.findMany({ where: { productId }, select: SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const places = await this.holdings.get().places(
      tx,
      rows.flatMap((row) => row.placeId ?? []),
    );
    return rows.map((row) => view(row, places));
  }

  /** How many of a product's assets are in use (not archived). */
  countLive(tx: Prisma.TransactionClient, productId: string): Promise<number> {
    return tx.asset.count({ where: { productId, archivedAt: null } });
  }

  /** How many assets in use each of these products has in each place (null: no place), in one query. */
  async liveByPlace(tx: Prisma.TransactionClient, productIds: readonly string[]) {
    const groups = await tx.asset.groupBy({
      by: ['productId', 'placeId'],
      where: { productId: { in: [...productIds] }, archivedAt: null },
      _count: { _all: true },
    });
    return groups.map(({ productId, placeId, _count }) => ({ productId, placeId, count: _count._all }));
  }

  /** Which product each of these assets is one of. */
  async productsOf(tx: Prisma.TransactionClient, assetIds: readonly string[]): Promise<Map<string, string>> {
    const rows = await tx.asset.findMany({ where: { id: { in: [...assetIds] } }, select: { id: true, productId: true } });
    return new Map(rows.map((row) => [row.id, row.productId]));
  }

  /** What each of these places holds, archived assets included: they still point at it. */
  async countByPlace(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<Map<string, number>> {
    const groups = await tx.asset.groupBy({ by: ['placeId'], where: { placeId: { in: [...placeIds] } }, _count: { _all: true } });
    return new Map(groups.map((group) => [group.placeId as string, group._count._all]));
  }

  /** One asset in the caller's transaction; 404 for another household's. */
  async find(tx: Prisma.TransactionClient, id: string): Promise<AssetView> {
    const row = await tx.asset.findUnique({ where: { id }, select: SELECT });
    if (!row) throw assetNotFound();
    const places = await this.holdings.get().places(tx, row.placeId ? [row.placeId] : []);
    return view(row, places);
  }
}
