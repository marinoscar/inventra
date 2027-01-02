import { ConflictException, Injectable, OnModuleInit } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';
import { randomInt } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { PlaceContentsRegistry, type PlaceContents } from './place-contents';
import { MAX_PLACE_DEPTH, branchHeight, branchIds, byId, lineage, makesCycle, treeOrder } from './place-tree';
import { placeConflict, placeNotFound, propertyNotFound } from './places.errors';
import { labelCodeSchema, type CreatePlaceDto, type MovePlaceDto, type UpdatePlaceDto } from './places.schemas';
import { householdOf, lockProperties } from './places.scope';

const SELECT = {
  id: true,
  propertyId: true,
  parentId: true,
  name: true,
  kind: true,
  description: true,
  extraDetails: true,
  sortOrder: true,
  archivedAt: true,
  labelCode: true,
} satisfies Prisma.PlaceSelect;

type PlaceRow = Prisma.PlaceGetPayload<{ select: typeof SELECT }>;

export interface PlaceView extends PlaceRow {
  /** 1 for a place at the top of its property. */
  depth: number;
  /** Names from the top place down to this one, so two "Shelf 1" can be told apart. */
  path: string[];
  /** What the place holds directly. */
  contents: PlaceContents;
}

/** No 0, 1, i, l or o: a code may have to be typed from a label. */
const LABEL_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
export function newLabelCode(): string {
  return Array.from({ length: 16 }, () => LABEL_ALPHABET[randomInt(LABEL_ALPHABET.length)]).join('');
}

/**
 * PostgreSQL matches a UUID in any case, but the tree rules compare ids as
 * strings, so every id from a caller takes the database's lowercase form first.
 */
const canonical = (id: string) => id.toLowerCase();

/** The place changed property while this change waited for a lock: start over. */
class PlaceMovedMeanwhile extends Error {}
const ATTEMPTS = 3;

/**
 * The tree of places. Every change to a tree locks its property first
 * (`lockProperties`), then reads, checks and writes in the same transaction.
 */
@Injectable()
export class PlacesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contents: PlaceContentsRegistry,
  ) {}

  /** Places count their own children; other contexts register their counters the same way. */
  onModuleInit(): void {
    this.contents.register({
      id: 'places',
      count: async (tx, placeIds) => {
        const groups = await tx.place.groupBy({ by: ['parentId'], where: { parentId: { in: [...placeIds] } }, _count: { _all: true } });
        return new Map(groups.map((group) => [group.parentId as string, group._count._all]));
      },
    });
  }

  /** The whole tree of one property, flat, parents before children. */
  tree(principal: Principal, propertyId: string, includeArchived: boolean): Promise<PlaceView[]> {
    return this.run(principal, async (tx) => {
      if (!(await tx.property.findUnique({ where: { id: propertyId }, select: { id: true } }))) throw propertyNotFound();
      const rows = await tx.place.findMany({ where: { propertyId }, select: SELECT });
      const map = byId(rows);
      // A place under an archived one is hidden with it.
      const shown = includeArchived ? rows : rows.filter((row) => lineage(map, row.id).every((node) => !node.archivedAt));
      return this.views(tx, treeOrder(shown), map);
    });
  }

  /** One place, for a screen that only has its id (a file linked to it). */
  detail(principal: Principal, placeId: string): Promise<PlaceView> {
    return this.run(principal, async (tx) => {
      const row = await tx.place.findUnique({ where: { id: canonical(placeId) }, select: { propertyId: true } });
      if (!row) throw placeNotFound();
      return this.view(tx, canonical(placeId), row.propertyId);
    });
  }

  /** `outer`: the transaction of a command in another context (a place from a photo). */
  create(principal: Principal, input: CreatePlaceDto, outer?: Prisma.TransactionClient): Promise<PlaceView> {
    const work = async (tx: Prisma.TransactionClient, orgId: string) => {
      const propertyId = canonical(input.propertyId);
      const parentId = input.parentId ? canonical(input.parentId) : null;
      await lockProperties(tx, [propertyId]);
      const map = await this.destination(tx, propertyId, parentId);
      if (parentId && lineage(map, parentId).length >= MAX_PLACE_DEPTH) throw placeConflict('PLACE_TOO_DEEP');
      await this.assertNameFree(tx, propertyId, parentId, input.name);
      const row = await tx.place.create({
        data: {
          orgId,
          propertyId,
          parentId,
          name: input.name,
          kind: input.kind,
          description: input.description,
          extraDetails: input.extraDetails,
          labelCode: newLabelCode(),
          createdByUserId: principal.userId,
        },
        select: SELECT,
      });
      return this.view(tx, row.id, propertyId);
    };
    return outer ? work(outer, householdOf(principal)) : this.run(principal, work);
  }

  update(principal: Principal, placeId: string, patch: UpdatePlaceDto, outer?: Prisma.TransactionClient): Promise<PlaceView> {
    const work = async (tx: Prisma.TransactionClient, place: PlaceRow) => {
      const { id } = place;
      if (patch.name !== undefined) await this.assertNameFree(tx, place.propertyId, place.parentId, patch.name, id);
      await tx.place.update({ where: { id }, data: patch });
      return this.view(tx, id, place.propertyId);
    };
    if (!outer) return this.withPlace(principal, placeId, work);
    const id = canonical(placeId);
    const find = () => outer.place.findUnique({ where: { id }, select: SELECT });
    return find().then(async (before) => {
      if (!before) throw placeNotFound();
      await lockProperties(outer, [before.propertyId]);
      const place = await find();
      // Moved to another property while this waited: its lock is not held.
      if (!place || place.propertyId !== before.propertyId) throw new ConflictException('This place is being moved. Try again.');
      return work(outer, place);
    });
  }

  /** Moves a place and everything inside it, within a property or to another. */
  move(principal: Principal, placeId: string, input: MovePlaceDto): Promise<PlaceView> {
    const target = input.propertyId ? canonical(input.propertyId) : undefined;
    const parentId = input.parentId ? canonical(input.parentId) : null;
    return this.withPlace(
      principal,
      placeId,
      async (tx, place) => {
        const { id } = place;
        const propertyId = target ?? place.propertyId;
        const source = await tx.place.findMany({ where: { propertyId: place.propertyId }, select: SELECT });
        const branch = branchIds(source, id);
        if (parentId && branch.includes(parentId)) throw placeConflict('PLACE_CYCLE');
        const map = await this.destination(tx, propertyId, parentId);
        if (parentId) {
          if (makesCycle(map, id, parentId)) throw placeConflict('PLACE_CYCLE');
          if (lineage(map, parentId).length + branchHeight(source, id) > MAX_PLACE_DEPTH) throw placeConflict('PLACE_TOO_DEEP');
        }
        await this.assertNameFree(tx, propertyId, parentId, place.name, id);
        await tx.place.update({ where: { id }, data: { parentId, propertyId } });
        if (propertyId !== place.propertyId) {
          await tx.place.updateMany({ where: { id: { in: branch.filter((each) => each !== id) } }, data: { propertyId } });
        }
        return this.view(tx, id, propertyId);
      },
      target,
    );
  }

  /** Archiving hides a place and what is inside it, and changes nothing inside. */
  setArchived(principal: Principal, placeId: string, archived: boolean): Promise<PlaceView> {
    return this.withPlace(principal, placeId, async (tx, place) => {
      const { id } = place;
      if (archived !== Boolean(place.archivedAt)) {
        await tx.place.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      }
      return this.view(tx, id, place.propertyId);
    });
  }

  /** What a scanned label opens. Row-level security makes another household's code as unknown as a made-up one. */
  byLabel(principal: Principal, code: string): Promise<{ id: string; propertyId: string }> {
    return this.run(principal, async (tx) => {
      if (!labelCodeSchema.safeParse(code).success) throw placeNotFound();
      const place = await tx.place.findUnique({ where: { labelCode: code }, select: { id: true, propertyId: true } });
      if (!place) throw placeNotFound();
      return place;
    });
  }

  /** A new code for a place. The label printed before stops working. */
  replaceLabel(principal: Principal, placeId: string): Promise<PlaceView> {
    return this.withPlace(principal, placeId, async (tx, place) => {
      const { id } = place;
      await tx.place.update({ where: { id }, data: { labelCode: newLabelCode() } });
      return this.view(tx, id, place.propertyId);
    });
  }

  /** Only an empty place. */
  remove(principal: Principal, placeId: string): Promise<void> {
    return this.withPlace(principal, placeId, async (tx, { id }) => {
      const holds = (await this.contents.count(tx, [id])).get(id) as PlaceContents;
      if (Object.values(holds).some((count) => count > 0)) throw placeConflict('PLACE_NOT_EMPTY', { ...holds });
      await this.contents.release(tx, id);
      await tx.place.delete({ where: { id } });
    });
  }

  /**
   * For another context that is about to put something in a place: refuses an
   * unknown or archived one, and locks its property so the place cannot be
   * deleted or moved until the caller's transaction ends.
   */
  async lockUsable(tx: Prisma.TransactionClient, placeId: string): Promise<void> {
    const id = canonical(placeId);
    const find = () => tx.place.findUnique({ where: { id }, select: { propertyId: true } });
    const before = await find();
    if (!before) throw placeNotFound();
    await lockProperties(tx, [before.propertyId]);
    const place = await find();
    if (!place) throw placeNotFound();
    if (place.propertyId !== before.propertyId) throw new ConflictException('This place is being moved. Try again.');
    await this.destination(tx, place.propertyId, id);
  }

  /**
   * Locks the properties of these places, whether or not they take new things,
   * so none is deleted until the caller's transaction ends. Answers which of
   * them still exist.
   */
  async lockExisting(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<ReadonlySet<string>> {
    const find = () => tx.place.findMany({ where: { id: { in: placeIds.map(canonical) } }, select: { id: true, propertyId: true } });
    await lockProperties(
      tx,
      (await find()).map((place) => place.propertyId),
    );
    return new Set((await find()).map((place) => place.id));
  }

  /**
   * The ids of a property's places, or of a place and everything inside it (both:
   * only the part in that property). Empty for ids the household does not have.
   */
  async within(tx: Prisma.TransactionClient, { propertyId, placeId }: { propertyId?: string; placeId?: string }): Promise<string[]> {
    const start = placeId ? await tx.place.findUnique({ where: { id: canonical(placeId) }, select: { id: true, propertyId: true } }) : null;
    if (placeId && (!start || (propertyId && start.propertyId !== canonical(propertyId)))) return [];
    const rows = await tx.place.findMany({
      where: { propertyId: start?.propertyId ?? propertyId },
      select: { id: true, parentId: true },
    });
    return start ? branchIds(rows, start.id) : rows.map((row) => row.id);
  }

  /**
   * For each of these places, its own id and every id inside it, in one query.
   * An id the household does not have has no entry.
   */
  async branches(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<Map<string, ReadonlySet<string>>> {
    const ids = [...new Set(placeIds.map(canonical))];
    const rows = ids.length
      ? await tx.place.findMany({ where: { property: { places: { some: { id: { in: ids } } } } }, select: { id: true, parentId: true } })
      : [];
    const known = new Set(rows.map((row) => row.id));
    return new Map(ids.filter((id) => known.has(id)).map((id) => [id, new Set(branchIds(rows, id))]));
  }

  /** Where each of these places is, by name, for another context's screens. */
  async locate(tx: Prisma.TransactionClient, placeIds: readonly string[]) {
    const properties = await tx.property.findMany({
      where: { places: { some: { id: { in: [...placeIds] } } } },
      select: { name: true, places: { select: SELECT } },
    });
    const wanted = new Set(placeIds);
    return new Map(
      properties.flatMap(({ name, places }) => {
        const map = byId(places);
        return places
          .filter((place) => wanted.has(place.id))
          .map((place) => {
            const path = lineage(map, place.id).map((node) => node.name);
            return [place.id, { id: place.id, propertyId: place.propertyId, propertyName: name, path }] as const;
          });
      }),
    );
  }

  /**
   * The properties and places that take new things, by name, for another
   * context that matches a name a person or a model gave.
   */
  async directory(tx: Prisma.TransactionClient) {
    const properties = await tx.property.findMany({
      where: { archivedAt: null },
      select: { id: true, name: true, places: { select: SELECT } },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return properties.map(({ id, name, places }) => {
      const map = byId(places);
      return {
        id,
        name,
        places: treeOrder(places)
          .filter((place) => lineage(map, place.id).every((node) => !node.archivedAt))
          .map((place) => ({
            id: place.id,
            parentId: place.parentId,
            name: place.name,
            path: lineage(map, place.id).map((node) => node.name),
          })),
      };
    });
  }

  /** The time zone of the property a place is in; UTC when there is no such place. */
  async timeZoneOf(tx: Prisma.TransactionClient, placeId: string | null): Promise<string> {
    if (!placeId) return 'UTC';
    const property = await tx.property.findFirst({ where: { places: { some: { id: placeId } } }, select: { timeZone: true } });
    return property?.timeZone ?? 'UTC';
  }

  private run<R>(principal: Principal, fn: (tx: Prisma.TransactionClient, orgId: string) => Promise<R>): Promise<R> {
    const orgId = householdOf(principal);
    return this.prisma.runInOrg(orgId, (tx) => fn(tx, orgId), { userId: principal.userId });
  }

  /**
   * One change to one place: finds it, locks its property (and the destination
   * of a move), then reads it again. If another change moved it to a property
   * that is not locked, the transaction starts over, so locks are only ever
   * taken together and in id order.
   */
  private async withPlace<R>(
    principal: Principal,
    placeId: string,
    fn: (tx: Prisma.TransactionClient, place: PlaceRow) => Promise<R>,
    alsoLock?: string,
  ): Promise<R> {
    const id = canonical(placeId);
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      try {
        return await this.run(principal, async (tx) => {
          const find = () => tx.place.findUnique({ where: { id }, select: SELECT });
          const before = await find();
          if (!before) throw placeNotFound();
          const locked = alsoLock ? [before.propertyId, alsoLock] : [before.propertyId];
          await lockProperties(tx, locked);
          const place = await find();
          if (!place) throw placeNotFound();
          if (!locked.includes(place.propertyId)) throw new PlaceMovedMeanwhile();
          return fn(tx, place);
        });
      } catch (error) {
        if (!(error instanceof PlaceMovedMeanwhile)) throw error;
      }
    }
    throw new ConflictException('This place is being moved. Try again.');
  }

  /** The tree a place is about to join, refusing an archived or unknown target. */
  private async destination(tx: Prisma.TransactionClient, propertyId: string, parentId: string | null): Promise<Map<string, PlaceRow>> {
    const property = await tx.property.findUnique({ where: { id: propertyId }, select: { archivedAt: true } });
    if (!property) throw propertyNotFound();
    if (property.archivedAt) throw placeConflict('PROPERTY_ARCHIVED');
    const map = byId(await tx.place.findMany({ where: { propertyId }, select: SELECT }));
    if (parentId) {
      if (!map.has(parentId)) throw placeNotFound();
      if (lineage(map, parentId).some((node) => node.archivedAt)) throw placeConflict('PLACE_ARCHIVED');
    }
    return map;
  }

  /** Names are unique among siblings, ignoring case. The unique index says the same. */
  private async assertNameFree(
    tx: Prisma.TransactionClient,
    propertyId: string,
    parentId: string | null,
    name: string,
    exceptId?: string,
  ): Promise<void> {
    const siblings = await tx.place.findMany({ where: { propertyId, parentId }, select: { id: true, name: true } });
    const wanted = name.toLowerCase();
    if (siblings.some((sibling) => sibling.id !== exceptId && sibling.name.toLowerCase() === wanted)) {
      throw placeConflict('PLACE_NAME_TAKEN');
    }
  }

  private async view(tx: Prisma.TransactionClient, id: string, propertyId: string): Promise<PlaceView> {
    const map = byId(await tx.place.findMany({ where: { propertyId }, select: SELECT }));
    const [view] = await this.views(tx, [map.get(id) as PlaceRow], map);
    return view as PlaceView;
  }

  private async views(tx: Prisma.TransactionClient, rows: PlaceRow[], map: Map<string, PlaceRow>): Promise<PlaceView[]> {
    const contents = await this.contents.count(
      tx,
      rows.map((row) => row.id),
    );
    return rows.map((row) => {
      const path = lineage(map, row.id).map((node) => node.name);
      return { ...row, depth: path.length, path, contents: contents.get(row.id) as PlaceContents };
    });
  }
}
