import { ConflictException, Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService, type AssetView } from '../catalog/assets.service';
import { assetNotFound, catalogConflict } from '../catalog/catalog.errors';
import { inHousehold, lockActiveProduct, lockProduct, nextStamp, toDate } from '../catalog/catalog.scope';
import { FactsService, suggesting } from '../catalog/facts.service';
import { given } from '../catalog/fields';
import type { LotView } from '../catalog/holdings';
import { placeNotFound } from '../places/places.errors';
import { PlacesService } from '../places/places.service';
import { LOT_SELECT, lotView, type LotRow } from './lot-view';
import { MOVEMENT_SELECT, movementView, type MovementView } from './movement-view';
import type {
  AdjustInput,
  DisposeInput,
  ListMovementsQuery,
  MoveAllInput,
  PutAwayInput,
  UndoPutAwayInput,
  MoveInput,
  MovementKind,
  MovementVia,
  ReceiveInput,
  UseInput,
} from './movements.schemas';
import { lotNotFound, movementNotFound, stockError } from './stock.errors';
import { undoRefusal, type LaterLine } from './undo-refusal';

/** What every command takes beside its own input. */
export interface CommandOptions {
  /** The idempotency key: the same key and request answer the same, and write once. */
  key: string;
  /** Where the command came from, when the caller knows better than the credential does. */
  via?: MovementVia;
  /** Fields of a `receive` that nobody confirmed (an accepted proposal's untouched ones). */
  suggested?: ReadonlySet<string>;
}

export interface MovementResult {
  movement: MovementView;
  /** Every lot the command touched, as it left it. */
  lots: LotView[];
  /** The product's stock after it; null when no single product's stock changed. */
  total: number | null;
}

/** What was counted of one product across a place and everything inside it. */
export interface CountCommand {
  productId: string;
  /** The place counted, with every place inside it. */
  placeIds: readonly string[];
  /** Where what is found over goes, when a lot is there. */
  intoPlaceId: string;
  countedQuantity: number;
  note?: string | null;
}

/** Fields a new lot can also arrive with from `POST /api/lots`. */
export type ReceiveCommand = ReceiveInput & { openedOn?: string | null; state?: 'sealed' | 'open'; checked?: true };

interface Line {
  lotId?: string;
  assetId?: string;
  delta: Prisma.Decimal;
  fromPlaceId?: string | null;
  toPlaceId?: string | null;
  balanceAfter: Prisma.Decimal;
}

interface Change {
  /** For a reversal: the kind of what it reverses, and which movement that is. */
  reversal?: { kind: MovementKind; undoesId: string };
  note?: string | null;
  lines: Line[];
  /** The product whose stock total is answered. */
  productId?: string;
}

/** What an undo reads of the movement it reverses. */
const ORIGINAL_SELECT = {
  id: true,
  kind: true,
  undoesId: true,
  occurredAt: true,
  result: true,
  undoneBy: { select: { id: true } },
  lines: {
    orderBy: { position: 'asc' },
    select: {
      lotId: true,
      assetId: true,
      delta: true,
      fromPlaceId: true,
      toPlaceId: true,
      balanceAfter: true,
      asset: { select: { productId: true } },
    },
  },
} satisfies Prisma.InventoryMovementSelect;

type Original = Prisma.InventoryMovementGetPayload<{ select: typeof ORIGINAL_SELECT }>;
type OriginalLine = Original['lines'][number];

interface Undoing extends Scope {
  original: Original;
  /** Which places named by the original, or holding its lots, still exist. */
  standing: ReadonlySet<string>;
  /** Places already found to take things, so each is checked once. */
  usable: Set<string>;
}

interface Scope {
  tx: Prisma.TransactionClient;
  orgId: string;
  by: { orgId: string; userId: string };
}

/** The most things one `move-all` takes, so it (and its undo) ends well within `LIMITS`. */
export const MOVE_ALL_LIMIT = 2000;
/** A `move-all` or its undo writes thousands of rows; a command waiting on its locks needs as long. */
const LIMITS = { maxWait: 10_000, timeout: 60_000 };

const RECEIVED_FIELDS = ['quantity', 'placeId', 'state', 'openedOn', 'expiresOn', 'acquiredOn'] as const;
const VIA_OF_CREDENTIAL: Record<string, MovementVia> = { device: 'cli', pat: 'cli', oauth: 'mcp' };

const decimal = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
const shortHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
const ONE = decimal(1);
const ZERO = decimal(0);

/** The same request gives the same hash: keys in order, and what was not said left out. */
function hashOf(command: string, input: object): string {
  const said = Object.entries(input)
    .filter(([, value]) => value !== undefined && value !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256').update(JSON.stringify([command, said])).digest('hex');
}

/**
 * Every change in quantity or place, one command per kind. The only code that
 * writes a lot's `quantity`. Each command runs in one transaction: lock the
 * idempotency key and look it up; lock the lots in id order; check the rule;
 * write the lots, then the movement with its lines.
 */
@Injectable()
export class MovementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly assets: AssetsService,
    private readonly facts: FactsService,
  ) {}

  /** Takes in a new lot. */
  receive(principal: Principal, input: ReceiveCommand, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'receive', input, options, async ({ tx: own, orgId, by }) => {
      const { productId, placeId, quantity, openedOn, expiresOn, acquiredOn, state, checked, note } = input;
      await lockActiveProduct(own, productId);
      if (placeId) await this.places.lockUsable(own, placeId);
      const amount = decimal(quantity);
      const { id } = await own.stockLot.create({
        data: {
          orgId,
          productId,
          placeId,
          quantity: amount,
          state,
          openedOn: toDate(openedOn),
          expiresOn: toDate(expiresOn),
          acquiredOn: toDate(acquiredOn),
          lastConfirmedAt: checked ? new Date() : null,
        },
        select: { id: true },
      });
      await this.facts.record(own, by, { lotId: id }, suggesting(given(input, RECEIVED_FIELDS), options.suggested), checked ? 'observed' : 'stated');
      return { note, productId, lines: [{ lotId: id, delta: amount, toPlaceId: placeId, balanceAfter: amount }] };
    }, tx);
  }

  /** Takes an amount out of a lot. */
  use(principal: Principal, input: UseInput, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'use', input, options, async (scope) => {
      const lot = await this.lockLot(scope.tx, input.lotId);
      const line = await this.takeOut(scope, lot, decimal(input.quantity));
      return { note: input.note, productId: lot.productId, lines: [line] };
    }, tx);
  }

  /** Puts a lot, part of one, or an asset in another place. */
  move(principal: Principal, input: MoveInput, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'move', input, options, async (scope) => {
      const { tx } = scope;
      const { lotId, assetId, toPlaceId, note } = input;
      await this.places.lockUsable(tx, toPlaceId);
      if (assetId) {
        const asset = await this.assets.lockForMovement(tx, assetId);
        if (asset.archivedAt) throw catalogConflict((await this.isDisposed(tx, asset.id)) ? 'ASSET_DISPOSED' : 'ASSET_ARCHIVED');
        if (asset.placeId === toPlaceId) throw stockError('ALREADY_THERE');
        return { note, lines: [await this.moveAsset(scope, asset, toPlaceId)] };
      }
      // A lot's product never changes, so it can be read before the lock.
      const seen = await tx.stockLot.findUnique({ where: { id: lotId! }, select: { productId: true } });
      if (!seen) throw lotNotFound();
      await tx.$queryRaw`
        SELECT id FROM stock_lots
        WHERE id = ${lotId}::uuid OR (place_id = ${toPlaceId}::uuid AND product_id = ${seen.productId}::uuid)
        ORDER BY id FOR UPDATE`;
      const lot = await this.findLot(tx, lotId!);
      const amount = input.quantity === undefined ? lot.quantity : decimal(input.quantity);
      this.assertEnough(lot, amount);
      if (lot.placeId === toPlaceId) throw stockError('ALREADY_THERE');
      return { note, productId: lot.productId, lines: await this.moveLot(scope, lot, toPlaceId, amount) };
    }, tx);
  }

  /** Everything directly in one place, to another, as one movement. Places inside it stay. */
  moveAll(principal: Principal, input: MoveAllInput, options: CommandOptions) {
    return this.run(principal, 'move-all', input, options, async (scope) => {
      const { tx } = scope;
      const { fromPlaceId, toPlaceId, note } = input;
      if ((await this.places.locate(tx, [fromPlaceId])).size === 0) throw placeNotFound();
      await this.places.lockUsable(tx, toPlaceId);
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM stock_lots WHERE place_id IN (${fromPlaceId}::uuid, ${toPlaceId}::uuid) ORDER BY id FOR UPDATE`;
      const lots = await tx.stockLot.findMany({
        where: { id: { in: locked.map((row) => row.id) }, placeId: fromPlaceId, quantity: { gt: 0 } },
        select: LOT_SELECT,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const assetIds = await this.assets.idsInPlace(tx, fromPlaceId);
      if (lots.length + assetIds.length > MOVE_ALL_LIMIT) throw stockError('TOO_MUCH_TO_MOVE', { limit: MOVE_ALL_LIMIT });
      const lines: Line[] = [];
      // One after another: a lot may join one that has just arrived.
      for (const lot of lots) lines.push(...(await this.moveLot(scope, lot, toPlaceId, lot.quantity)));
      for (const assetId of assetIds) {
        const asset = await this.assets.lockForMovement(tx, assetId);
        if (asset.placeId === fromPlaceId) lines.push(await this.moveAsset(scope, asset, toPlaceId));
      }
      if (lines.length === 0) throw stockError('NOTHING_TO_MOVE');
      return { note, lines };
    });
  }

  /**
   * Several things with no place, into one: one transaction, one movement each.
   * One that is no longer waiting stops all of them, by name. The same key
   * answers the same movements again.
   */
  async putAway(principal: Principal, { toPlaceId, items }: PutAwayInput, { key }: CommandOptions) {
    const prefix = `put:${shortHash(key)}:`;
    const request = shortHash(JSON.stringify([toPlaceId, items.map((item) => [item.lotId ?? item.assetId, item.quantity ?? null])]));
    return inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${orgId}:${prefix}`}, 0))`;
        const first = await tx.inventoryMovement.findMany({
          where: { idempotencyKey: { startsWith: prefix } },
          select: { id: true, idempotencyKey: true },
        });
        if (first.length) {
          if (!first[0]!.idempotencyKey.startsWith(`${prefix}${request}:`)) throw stockError('IDEMPOTENCY_KEY_REUSED');
          const index = (row: { idempotencyKey: string }) => Number(row.idempotencyKey.split(':')[3]);
          return { movementIds: first.sort((a, b) => index(a) - index(b)).map((row) => row.id) };
        }
        await this.places.lockUsable(tx, toPlaceId);
        // Every lot at once and in id order, so two commands never wait on each other.
        const lotIds = items.flatMap((item) => item.lotId ?? []);
        await tx.$queryRaw`
          SELECT id FROM stock_lots
          WHERE id = ANY(${lotIds}::uuid[])
             OR (place_id = ${toPlaceId}::uuid AND product_id IN (SELECT product_id FROM stock_lots WHERE id = ANY(${lotIds}::uuid[])))
          ORDER BY id FOR UPDATE`;
        const movementIds: string[] = [];
        for (const [index, { lotId, assetId, quantity }] of items.entries()) {
          await this.assertWaiting(tx, { lotId, assetId, quantity });
          const done = await this.move(principal, { lotId, assetId, toPlaceId, quantity }, { key: `${prefix}${request}:${index}` }, tx);
          movementIds.push(done.movement.id);
        }
        return { movementIds };
      },
      undefined,
      LIMITS,
    );
  }

  /** Takes back a whole put-away, last first, all of it or nothing. */
  undoPutAway(principal: Principal, { movementIds }: UndoPutAwayInput, { key }: CommandOptions) {
    return inHousehold(
      this.prisma,
      principal,
      async (tx) => {
        const undone: string[] = [];
        for (const id of [...movementIds].reverse()) {
          const done = await this.undo(principal, id.toLowerCase(), { key: `pu:${shortHash(key)}:${id.toLowerCase()}` }, tx);
          undone.push(done.movement.id);
        }
        return { movementIds: undone };
      },
      undefined,
      LIMITS,
    );
  }

  /** Still there, with no place, and at least that much of it. */
  private async assertWaiting(tx: Prisma.TransactionClient, { lotId, assetId, quantity }: PutAwayInput['items'][number]) {
    const refuse = (name: string) => stockError('NOT_WAITING', { name, lotId, assetId }, `${name} was moved meanwhile. Nothing was put away.`);
    if (assetId) {
      const asset = await tx.asset.findUnique({ where: { id: assetId }, select: { name: true, placeId: true, product: { select: { name: true } } } });
      if (!asset) throw assetNotFound();
      if (asset.placeId) throw refuse(asset.name ?? asset.product.name);
      return;
    }
    const lot = await tx.stockLot.findUnique({ where: { id: lotId! }, select: { placeId: true, quantity: true, product: { select: { name: true } } } });
    if (!lot) throw lotNotFound();
    if (lot.placeId || lot.quantity.lessThan(quantity ?? 0) || lot.quantity.isZero()) throw refuse(lot.product.name);
  }

  /** What was counted. Writes the difference, also when it is 0: someone looked. */
  adjust(principal: Principal, input: AdjustInput, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'adjust', input, options, async ({ tx, by }) => {
      const seen = await tx.stockLot.findUnique({ where: { id: input.lotId }, select: { productId: true, placeId: true } });
      if (!seen) throw lotNotFound();
      await lockProduct(tx, seen.productId, 'share');
      // An empty lot does not keep its place from being deleted; one counted full again does.
      if (seen.placeId) await this.places.lockExisting(tx, [seen.placeId]);
      const lot = await this.lockLot(tx, input.lotId);
      // Moved while this waited: the place locked above is not the one it is in.
      if (lot.placeId !== seen.placeId) throw new ConflictException('This was just moved. Try again.');
      const counted = decimal(input.countedQuantity);
      const delta = counted.minus(lot.quantity);
      if (delta.greaterThan(0)) await lockActiveProduct(tx, lot.productId);
      await this.writeLot(tx, lot, { quantity: counted, lastConfirmedAt: new Date() });
      await this.facts.record(tx, by, { lotId: lot.id }, [{ field: 'quantity', changed: !delta.isZero() }], 'observed');
      const place = delta.isNegative() ? { fromPlaceId: lot.placeId } : { toPlaceId: lot.placeId };
      return { note: input.note, productId: lot.productId, lines: [{ lotId: lot.id, delta, ...place, balanceAfter: counted }] };
    }, tx);
  }

  /**
   * One count of a product over several lots, as one `adjust` movement (so one
   * undo). What is over joins the newest lot, in `intoPlaceId` if one is there;
   * what is missing comes out of the lots that expire first, then the oldest.
   */
  count(principal: Principal, input: CountCommand, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'adjust', input, options, async ({ tx: own, by }) => {
      const { productId, placeIds, intoPlaceId, countedQuantity } = input;
      await lockProduct(own, productId, 'share');
      await this.places.lockExisting(own, placeIds);
      const locked = await own.$queryRaw<{ id: string }[]>`
        SELECT id FROM stock_lots WHERE product_id = ${productId}::uuid AND place_id = ANY(${[...placeIds]}::uuid[]) ORDER BY id FOR UPDATE`;
      const lots = await own.stockLot.findMany({
        where: { id: { in: locked.map((row) => row.id) }, quantity: { gt: 0 } },
        select: LOT_SELECT,
        orderBy: [{ expiresOn: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      if (lots.length === 0) throw stockError('NOT_ENOUGH_STOCK', { available: 0 });
      let missing = lots.reduce((sum, lot) => sum.plus(lot.quantity), ZERO).minus(countedQuantity);
      const newest = [...lots].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
      const joins = newest.find((lot) => lot.placeId === intoPlaceId) ?? newest[0]!;
      if (missing.isNegative()) await lockActiveProduct(own, productId);
      const lines: Line[] = [];
      for (const lot of lots) {
        let delta = ZERO;
        if (missing.isNegative()) delta = lot.id === joins.id ? missing.negated() : ZERO;
        else delta = Prisma.Decimal.min(missing, lot.quantity).negated();
        if (!missing.isNegative()) missing = missing.plus(delta);
        const counted = lot.quantity.plus(delta);
        await this.writeLot(own, lot, { quantity: counted, lastConfirmedAt: new Date() });
        await this.facts.record(own, by, { lotId: lot.id }, [{ field: 'quantity', changed: !delta.isZero() }], 'observed');
        const place = delta.isNegative() ? { fromPlaceId: lot.placeId } : { toPlaceId: lot.placeId };
        lines.push({ lotId: lot.id, delta, ...place, balanceAfter: counted });
      }
      return { note: input.note, productId, lines };
    }, tx);
  }

  /** Whether this movement is a `receive` that only put this product in. */
  async isReceiveOf(tx: Prisma.TransactionClient, movementId: string, productId: string): Promise<boolean> {
    const found = await tx.inventoryMovement.findUnique({
      where: { id: movementId },
      select: { kind: true, lines: { select: { lot: { select: { productId: true } } } } },
    });
    return found?.kind === 'receive' && found.lines.length > 0 && found.lines.every((line) => line.lot?.productId === productId);
  }

  /** Gone for good: thrown away, given away, broken beyond keeping. */
  dispose(principal: Principal, input: DisposeInput, options: CommandOptions, tx?: Prisma.TransactionClient) {
    return this.run(principal, 'dispose', input, options, async (scope) => {
      const { tx, by } = scope;
      const note = input.note ? `${input.reason}: ${input.note}` : input.reason;
      if (input.assetId) {
        const asset = await this.assets.lockForMovement(tx, input.assetId);
        if (asset.archivedAt) throw stockError('NOT_ENOUGH_STOCK', { available: 0 });
        await this.assets.relocate(tx, by, asset, null, { archived: true });
        return { note, lines: [{ assetId: asset.id, delta: ONE.negated(), fromPlaceId: asset.placeId, balanceAfter: ZERO }] };
      }
      const lot = await this.lockLot(tx, input.lotId!);
      const amount = input.quantity === undefined ? lot.quantity : decimal(input.quantity);
      return { note, productId: lot.productId, lines: [await this.takeOut(scope, lot, amount)] };
    }, tx);
  }

  /**
   * Reverses a movement with a new one of the same kind and the opposite lines.
   * The original stays. An undo is final, and nothing is undone twice.
   */
  undo(principal: Principal, movementId: string, options: CommandOptions, outer?: Prisma.TransactionClient) {
    return this.run(principal, 'undo', { movementId }, options, async (scope) => {
      const { tx } = scope;
      // The second of two undos waits here, then finds the first one's reversal.
      const locked = await tx.$queryRaw<unknown[]>`SELECT 1 FROM inventory_movements WHERE id = ${movementId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw movementNotFound();
      const original = await tx.inventoryMovement.findUniqueOrThrow({ where: { id: movementId }, select: ORIGINAL_SELECT });
      if (original.undoesId) throw stockError('UNDO_IS_FINAL');
      if (original.undoneBy) throw stockError('ALREADY_UNDONE');

      const lotIds = original.lines.flatMap((line) => line.lotId ?? []);
      const holding = await tx.stockLot.findMany({ where: { id: { in: lotIds } }, select: { productId: true, placeId: true } });
      // Products, then places, then lots, as everywhere.
      const productIds = [...holding.map((lot) => lot.productId), ...original.lines.flatMap((line) => line.asset?.productId ?? [])];
      for (const id of [...new Set(productIds)].sort()) await lockProduct(tx, id, 'share');
      const standing = await this.places.lockExisting(
        tx,
        [...holding, ...original.lines.flatMap((line) => [{ placeId: line.fromPlaceId }, { placeId: line.toPlaceId }])].flatMap(
          (row) => row.placeId ?? [],
        ),
      );
      await tx.$queryRaw`SELECT id FROM stock_lots WHERE id = ANY(${lotIds}::uuid[]) ORDER BY id FOR UPDATE`;

      const undoing: Undoing = { ...scope, original, standing, usable: new Set() };
      const kind = original.kind as MovementKind;
      const lines: Line[] = [];
      // Last first, so a lot that others joined is emptied of them before it goes back itself.
      for (let index = original.lines.length - 1; index >= 0; index -= 1) {
        const line = original.lines[index]!;
        if (line.assetId) lines.push(await this.undoAsset(undoing, line));
        else if (kind !== 'move') lines.push(await this.undoAmount(undoing, line));
        else if (line.delta.isZero()) lines.push(...(await this.undoWholeMove(undoing, line)));
        // A split or a join is two lines: what left, then what arrived.
        else lines.push(...(await this.undoPartMove(undoing, original.lines[(index -= 1)]!, line)));
      }

      // One product's stock changed, unless the original answered no total (move-all, an asset).
      const products = new Set(holding.map((row) => row.productId));
      const single = products.size === 1 && (original.result as { total?: number | null }).total !== null;
      return { reversal: { kind, undoesId: original.id }, productId: single ? [...products][0] : undefined, lines };
    }, outer);
  }

  /** The opposite difference on the same lot, if that much is still there. */
  private async undoAmount(undoing: Undoing, line: OriginalLine): Promise<Line> {
    const { tx, by } = undoing;
    const lot = await this.findLot(tx, line.lotId!);
    const left = lot.quantity.minus(line.delta);
    if (left.isNegative()) await this.refuseUndo(undoing, line, line.delta, lot.quantity);
    // Stock that comes back is stock added: not to an archived product.
    if (line.delta.isNegative()) await lockActiveProduct(tx, lot.productId);
    await this.writeLot(tx, lot, { quantity: left });
    await this.facts.record(tx, by, { lotId: lot.id }, [{ field: 'quantity', changed: !line.delta.isZero() }], 'stated');
    const delta = line.delta.negated();
    const place = delta.isNegative() ? { fromPlaceId: lot.placeId } : { toPlaceId: lot.placeId };
    return { lotId: lot.id, delta, ...place, balanceAfter: left };
  }

  /** A lot that moved whole goes back; if others have joined it since, only what moved does. */
  private async undoWholeMove(undoing: Undoing, line: OriginalLine): Promise<Line[]> {
    const { tx, by } = undoing;
    const lot = await this.findLot(tx, line.lotId!);
    const moved = line.balanceAfter;
    const there = lot.placeId === line.toPlaceId ? lot.quantity : ZERO;
    if (there.lessThan(moved)) await this.refuseUndo(undoing, line, moved, there);
    await this.assertStanding(undoing, line, moved, there);
    const places = { fromPlaceId: line.toPlaceId, toPlaceId: line.fromPlaceId };
    if (lot.quantity.equals(moved)) {
      await this.writeLot(tx, lot, { placeId: line.fromPlaceId });
      await this.facts.record(tx, by, { lotId: lot.id }, [{ field: 'placeId', changed: true, cleared: !line.fromPlaceId }], 'stated');
      return [{ lotId: lot.id, delta: ZERO, ...places, balanceAfter: moved }];
    }
    const out = await this.shrink(undoing, lot, moved, places);
    return [out, await this.splitOff(undoing, lot, moved, places)];
  }

  /** What arrived leaves again, back into the lot it came from, or a new one like it. */
  private async undoPartMove(undoing: Undoing, out: OriginalLine, into: OriginalLine): Promise<Line[]> {
    const { tx, by } = undoing;
    const target = await this.findLot(tx, into.lotId!);
    const moved = into.delta;
    const there = target.placeId === into.toPlaceId ? target.quantity : ZERO;
    if (there.lessThan(moved)) await this.refuseUndo(undoing, into, moved, there);
    await this.assertStanding(undoing, out, moved, there);
    const places = { fromPlaceId: into.toPlaceId, toPlaceId: out.fromPlaceId };
    const left = await this.shrink(undoing, target, moved, places);
    const source = await this.findLot(tx, out.lotId!);
    // Not the same lot any more if it went elsewhere, or its state or a date differs from what is coming back.
    if (source.placeId !== out.fromPlaceId || !this.alike(source, target)) {
      return [left, await this.splitOff(undoing, target, moved, places)];
    }
    const held = source.quantity.plus(moved);
    await this.writeLot(tx, source, { quantity: held });
    await this.facts.record(tx, by, { lotId: source.id }, [{ field: 'quantity', changed: true }], 'stated');
    return [left, { lotId: source.id, delta: moved, ...places, balanceAfter: held }];
  }

  /** An asset goes back where it was; a disposal undone also brings it back from the archive. */
  private async undoAsset(undoing: Undoing, line: OriginalLine): Promise<Line> {
    const { tx, by, original, standing } = undoing;
    const asset = await this.assets.lockForMovement(tx, line.assetId!);
    if (original.kind === 'dispose') {
      const again = (await this.laterLines(undoing, line)).some((later) => later.kind === 'dispose');
      if (again || asset.placeId) await this.refuseUndo(undoing, line, ONE, ZERO);
      await lockActiveProduct(tx, asset.productId);
      // Its place may have been deleted since: it comes back without one.
      const back = line.fromPlaceId && standing.has(line.fromPlaceId) ? line.fromPlaceId : null;
      await this.assets.relocate(tx, by, asset, back, { archived: false });
      return { assetId: asset.id, delta: ONE, toPlaceId: back, balanceAfter: ONE };
    }
    if (asset.placeId !== line.toPlaceId) await this.refuseUndo(undoing, line, ONE, ZERO);
    await this.assertStanding(undoing, line, ONE, ONE);
    await this.assets.relocate(tx, by, asset, line.fromPlaceId);
    return { assetId: asset.id, delta: ZERO, fromPlaceId: line.toPlaceId, toPlaceId: line.fromPlaceId, balanceAfter: ONE };
  }

  /** Whether two lots of one product may be one: the same state and all the same dates. */
  private alike(a: LotRow, b: LotRow): boolean {
    const time = (date: Date | null) => date?.getTime();
    return (
      a.state === b.state &&
      time(a.openedOn) === time(b.openedOn) &&
      time(a.expiresOn) === time(b.expiresOn) &&
      time(a.acquiredOn) === time(b.acquiredOn)
    );
  }

  /** A move is not reversed into a place that has been deleted, or one that is archived. */
  private async assertStanding(undoing: Undoing, line: OriginalLine, needed: Prisma.Decimal, available: Prisma.Decimal) {
    if (line.fromPlaceId && !undoing.standing.has(line.fromPlaceId)) {
      await this.refuseUndo(undoing, line, needed, available, 'The place this came from has been deleted.');
    }
    if (line.fromPlaceId && !undoing.usable.has(line.fromPlaceId)) {
      await this.places.lockUsable(undoing.tx, line.fromPlaceId);
      undoing.usable.add(line.fromPlaceId);
    }
  }

  /** What happened to the same lot or asset afterwards and still stands, newest first. */
  private async laterLines({ tx, original }: Undoing, { lotId, assetId }: OriginalLine): Promise<(LaterLine & { id: string })[]> {
    const rows = await tx.movementLine.findMany({
      where: {
        ...(lotId ? { lotId } : { assetId }),
        movementId: { not: original.id },
        movement: { occurredAt: { gte: original.occurredAt }, undoesId: null, undoneBy: { is: null } },
      },
      select: { delta: true, balanceAfter: true, movement: { select: { id: true, kind: true, occurredAt: true } } },
      orderBy: [{ movement: { occurredAt: 'desc' } }, { position: 'desc' }],
    });
    return rows.map(({ delta, balanceAfter, movement }) => ({
      id: movement.id,
      kind: movement.kind as MovementKind,
      occurredAt: movement.occurredAt,
      delta: delta.toNumber(),
      balanceAfter: balanceAfter.toNumber(),
    }));
  }

  private async refuseUndo(
    undoing: Undoing,
    line: OriginalLine,
    needed: Prisma.Decimal,
    available: Prisma.Decimal,
    sentence?: string,
  ): Promise<never> {
    const later = await this.laterLines(undoing, line);
    throw stockError(
      'UNDO_NOT_POSSIBLE',
      { needed: needed.toNumber(), available: available.toNumber(), laterMovementIds: [...new Set(later.map((each) => each.id))] },
      sentence ?? undoRefusal(later, line.assetId !== null, await this.places.timeZoneOf(undoing.tx, line.toPlaceId ?? line.fromPlaceId)),
    );
  }

  /** Whether anything has happened to this asset that has not been undone. */
  async hasStandingMovements(tx: Prisma.TransactionClient, assetId: string): Promise<boolean> {
    const line = await tx.movementLine.findFirst({
      where: { assetId, movement: { undoesId: null, undoneBy: { is: null } } },
      select: { id: true },
    });
    return line !== null;
  }

  /** Whether a disposal of this asset still stands. */
  async isDisposed(tx: Prisma.TransactionClient, assetId: string): Promise<boolean> {
    const line = await tx.movementLine.findFirst({
      where: { assetId, movement: { kind: 'dispose', undoesId: null, undoneBy: { is: null } } },
      select: { id: true },
    });
    return line !== null;
  }

  /**
   * The amount and place of these lots and assets now, for a caller that worked
   * something out from them. With `lock`, they stay so until the transaction
   * ends: products, then places, then lots, then assets, as the commands lock.
   * One that is gone has no entry.
   */
  async stateOf(tx: Prisma.TransactionClient, { lotIds, assetIds }: { lotIds: string[]; assetIds: string[] }, lock: boolean) {
    const read = () => tx.stockLot.findMany({ where: { id: { in: lotIds } }, select: { id: true, productId: true, placeId: true, quantity: true } });
    let lots = await read();
    if (lock && lots.length) {
      for (const id of [...new Set(lots.map((lot) => lot.productId))].sort()) await lockProduct(tx, id, 'share');
      await this.places.lockExisting(tx, lots.flatMap((lot) => lot.placeId ?? []));
      await tx.$queryRaw`SELECT id FROM stock_lots WHERE id = ANY(${lots.map((lot) => lot.id)}::uuid[]) ORDER BY id FOR UPDATE`;
      lots = await read();
    }
    const assets = [];
    for (const id of [...assetIds].sort()) {
      const asset = lock ? await this.assets.lockForMovement(tx, id) : await this.assets.find(tx, id);
      assets.push({ id, placeId: asset.placeId, archived: Boolean(asset.archivedAt) });
    }
    return { lots: lots.map(({ id, placeId, quantity }) => ({ id, placeId, quantity: quantity.toNumber() })), assets };
  }

  /** History, newest first. */
  list(principal: Principal, query: ListMovementsQuery) {
    const { productId, assetId, placeId, page, pageSize } = query;
    return inHousehold(this.prisma, principal, async (tx) => {
      const touching: Prisma.MovementLineWhereInput[] = [];
      if (productId) touching.push({ OR: [{ lot: { productId } }, { asset: { productId } }] });
      if (assetId) touching.push({ assetId });
      if (placeId) touching.push({ OR: [{ fromPlaceId: placeId }, { toPlaceId: placeId }] });
      const where: Prisma.InventoryMovementWhereInput = { AND: touching.map((line) => ({ lines: { some: line } })) };
      const total = await tx.inventoryMovement.count({ where });
      const rows = await tx.inventoryMovement.findMany({
        where,
        select: MOVEMENT_SELECT,
        orderBy: [{ occurredAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      });
      const places = await this.placesOf(tx, rows.flatMap((row) => row.lines));
      return { items: rows.map((row) => movementView(row, places)), total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
    });
  }

  private run(
    principal: Principal,
    command: MovementKind | 'move-all' | 'undo',
    input: object,
    { key, via }: CommandOptions,
    change: (scope: Scope) => Promise<Change>,
    outer?: Prisma.TransactionClient,
  ): Promise<MovementResult> {
    return inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const requestHash = hashOf(command, input);
        // Two requests with one key run one after the other, so the second finds the first.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${orgId}:${key}`}, 0))`;
        const first = await tx.inventoryMovement.findUnique({
          where: { orgId_idempotencyKey: { orgId, idempotencyKey: key } },
          select: { ...MOVEMENT_SELECT, requestHash: true, result: true },
        });
        if (first) {
          if (first.requestHash !== requestHash) throw stockError('IDEMPOTENCY_KEY_REUSED');
          const stored = first.result as unknown as Omit<MovementResult, 'movement'>;
          return { movement: movementView(first, await this.placesOf(tx, first.lines)), ...stored };
        }

        const by = { orgId, userId: principal.userId };
        const { note, lines, productId, reversal } = await change({ tx, orgId, by });
        const result = await this.resultOf(tx, lines, productId);
        const { id } = await tx.inventoryMovement.create({
          data: {
            orgId,
            kind: reversal?.kind ?? (command === 'move-all' || command === 'undo' ? 'move' : command),
            undoesId: reversal?.undoesId,
            note,
            actorUserId: principal.userId,
            via: via ?? VIA_OF_CREDENTIAL[principal.credential] ?? 'web',
            idempotencyKey: key,
            requestHash,
            result: JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue,
            occurredAt: new Date(),
          },
          select: { id: true },
        });
        await tx.movementLine.createMany({ data: lines.map((line, position) => ({ ...line, orgId, movementId: id, position })) });
        const row = await tx.inventoryMovement.findUniqueOrThrow({ where: { id }, select: MOVEMENT_SELECT });
        return { movement: movementView(row, await this.placesOf(tx, row.lines)), ...result };
      },
      outer,
      LIMITS,
    );
  }

  private async resultOf(tx: Prisma.TransactionClient, lines: Line[], productId?: string): Promise<Omit<MovementResult, 'movement'>> {
    const ids = [...new Set(lines.flatMap((line) => line.lotId ?? []))];
    const rows = await tx.stockLot.findMany({ where: { id: { in: ids } }, select: LOT_SELECT });
    const places = await this.places.locate(
      tx,
      rows.flatMap((row) => row.placeId ?? []),
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const lots = ids.map((id) => lotView(byId.get(id)!, places));
    if (!productId) return { lots, total: null };
    const sum = await tx.stockLot.aggregate({ where: { productId }, _sum: { quantity: true } });
    return { lots, total: (sum._sum.quantity ?? ZERO).toNumber() };
  }

  private placesOf(tx: Prisma.TransactionClient, lines: { fromPlaceId: string | null; toPlaceId: string | null }[]) {
    return this.places.locate(
      tx,
      lines.flatMap((line) => [line.fromPlaceId, line.toPlaceId].flatMap((id) => id ?? [])),
    );
  }

  private async findLot(tx: Prisma.TransactionClient, id: string): Promise<LotRow> {
    const row = await tx.stockLot.findUnique({ where: { id }, select: LOT_SELECT });
    if (!row) throw lotNotFound();
    return row;
  }

  /** Reads the lot after locking it, so the rule is checked against what is there now. */
  private async lockLot(tx: Prisma.TransactionClient, id: string): Promise<LotRow> {
    await tx.$queryRaw`SELECT id FROM stock_lots WHERE id = ${id}::uuid FOR UPDATE`;
    return this.findLot(tx, id);
  }

  private assertEnough(lot: LotRow, amount: Prisma.Decimal): void {
    if (amount.greaterThan(lot.quantity) || lot.quantity.isZero()) {
      throw stockError('NOT_ENOUGH_STOCK', { available: lot.quantity.toNumber() });
    }
  }

  private async writeLot(
    tx: Prisma.TransactionClient,
    lot: LotRow,
    data: { quantity?: Prisma.Decimal; placeId?: string | null; lastConfirmedAt?: Date },
  ): Promise<void> {
    await tx.stockLot.update({ where: { id: lot.id }, data: { ...data, updatedAt: nextStamp(lot.updatedAt) } });
  }

  private async takeOut({ tx, by }: Scope, lot: LotRow, amount: Prisma.Decimal): Promise<Line> {
    this.assertEnough(lot, amount);
    const left = lot.quantity.minus(amount);
    await this.writeLot(tx, lot, { quantity: left });
    await this.facts.record(tx, by, { lotId: lot.id }, [{ field: 'quantity', changed: true }], 'stated');
    return { lotId: lot.id, delta: amount.negated(), fromPlaceId: lot.placeId, balanceAfter: left };
  }

  /**
   * Part of a lot splits it. What moves joins a lot at the target when product,
   * state and all dates are equal; a whole lot with none to join just changes place.
   */
  private async moveLot(scope: Scope, lot: LotRow, toPlaceId: string, amount: Prisma.Decimal): Promise<Line[]> {
    const { tx, by } = scope;
    const { id, productId, state, openedOn, expiresOn, acquiredOn } = lot;
    const places = { fromPlaceId: lot.placeId, toPlaceId };
    const twin = await tx.stockLot.findFirst({
      where: { id: { not: id }, placeId: toPlaceId, productId, state, openedOn, expiresOn, acquiredOn, quantity: { gt: 0 } },
      select: LOT_SELECT,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    if (!twin && amount.equals(lot.quantity)) {
      await this.writeLot(tx, lot, { placeId: toPlaceId });
      await this.facts.record(tx, by, { lotId: id }, [{ field: 'placeId', changed: true }], 'stated');
      return [{ lotId: id, delta: ZERO, ...places, balanceAfter: lot.quantity }];
    }

    const out = await this.shrink(scope, lot, amount, places);
    if (!twin) return [out, await this.splitOff(scope, lot, amount, places)];
    const held = twin.quantity.plus(amount);
    await this.writeLot(tx, twin, { quantity: held });
    await this.facts.record(tx, by, { lotId: twin.id }, [{ field: 'quantity', changed: true }], 'stated');
    return [out, { lotId: twin.id, delta: amount, ...places, balanceAfter: held }];
  }

  /** The half of a move that leaves a lot. */
  private async shrink(
    { tx, by }: Scope,
    lot: LotRow,
    amount: Prisma.Decimal,
    places: { fromPlaceId: string | null; toPlaceId: string | null },
  ): Promise<Line> {
    const left = lot.quantity.minus(amount);
    await this.writeLot(tx, lot, { quantity: left });
    await this.facts.record(tx, by, { lotId: lot.id }, [{ field: 'quantity', changed: true }], 'stated');
    return { lotId: lot.id, delta: amount.negated(), ...places, balanceAfter: left };
  }

  /** A new lot like `lot`, knowing what it knows, holding what arrived. */
  private async splitOff(
    { tx, orgId, by }: Scope,
    lot: LotRow,
    amount: Prisma.Decimal,
    places: { fromPlaceId: string | null; toPlaceId: string | null },
  ): Promise<Line> {
    const { productId, state, openedOn, expiresOn, acquiredOn, lastConfirmedAt } = lot;
    const placeId = places.toPlaceId;
    const { id } = await tx.stockLot.create({
      data: { orgId, productId, placeId, quantity: amount, state, openedOn, expiresOn, acquiredOn, lastConfirmedAt },
      select: { id: true },
    });
    await this.facts.copyLot(tx, orgId, lot.id, id);
    const writes = [
      { field: 'quantity', changed: true },
      { field: 'placeId', changed: true, cleared: !placeId },
    ];
    await this.facts.record(tx, by, { lotId: id }, writes, 'stated');
    return { lotId: id, delta: amount, ...places, balanceAfter: amount };
  }

  private async moveAsset({ tx, by }: Scope, asset: AssetView, toPlaceId: string): Promise<Line> {
    await this.assets.relocate(tx, by, asset, toPlaceId);
    return { assetId: asset.id, delta: ZERO, fromPlaceId: asset.placeId, toPlaceId, balanceAfter: ONE };
  }
}
