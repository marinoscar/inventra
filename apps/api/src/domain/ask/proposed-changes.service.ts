import { BadRequestException, HttpException, Injectable, Optional } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { AssetsService } from '../catalog/assets.service';
import { inHousehold } from '../catalog/catalog.scope';
import { ProductsService } from '../catalog/products.service';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { PropertiesService } from '../places/properties.service';
import { ItemsService } from '../stock/items.service';
import { createItemSchema } from '../stock/items.schemas';
import { LotsService } from '../stock/lots.service';
import { adjustSchema, disposeSchema, moveSchema, receiveSchema, useSchema } from '../stock/movements.schemas';
import { MovementsService } from '../stock/movements.service';
import { PurchasesService } from '../stock/purchases.service';
import { proposalError, proposalNotFound } from './proposed-changes.errors';
import type { ConfirmProposalInput, EditProposalInput } from './proposed-changes.schemas';
import type { ToolDeps } from './tools/deps';
import type { ProposedChange as Change, ProposedCommand } from './tools/proposal';
import { assertAllowed } from './tools/types';
import { subjectsOf, workOut, type WorkedChange } from './work-out';

export const MAX_CHANGES = 10;
const LIFETIME_MS = 24 * 60 * 60_000;
const LIMITS = { maxWait: 10_000, timeout: 60_000 };
const SCHEMAS = {
  'item.create': createItemSchema,
  'movement.receive': receiveSchema,
  'movement.use': useSchema,
  'movement.move': moveSchema,
  'movement.adjust': adjustSchema,
  'movement.dispose': disposeSchema,
} as const;

type Row = Prisma.ProposedChangeGetPayload<object>;
type Basis = Awaited<ReturnType<MovementsService['stateOf']>>;
type Registered = Map<number, string>;

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const changesOf = (row: Row) => row.changes as unknown as WorkedChange[];
const ordered = (basis: Basis) =>
  JSON.stringify([
    [...basis.lots].sort((a, b) => a.id.localeCompare(b.id)).map((lot) => [lot.id, lot.placeId, lot.quantity]),
    [...basis.assets].sort((a, b) => a.id.localeCompare(b.id)).map((asset) => [asset.id, asset.placeId, asset.archived]),
  ]);

export function proposalView(row: Row) {
  const expired = row.status === 'open' && row.expiresAt.getTime() <= Date.now();
  return {
    id: row.id,
    conversationId: row.conversationId,
    messageId: row.messageId,
    via: row.via,
    status: expired ? 'expired' : row.status,
    changes: changesOf(row).map((change, index) => ({ index, ...change })),
    movementIds: row.movementIds,
    expiresAt: row.expiresAt,
    /** The revision confirm asks for: what the person saw. */
    updatedAt: row.updatedAt,
  };
}

/** What changed under the proposal, found while confirming: the transaction is rolled back. */
class Stale extends Error {}

/**
 * Changes waiting for the person who asked for them. Only that person reads or
 * confirms one. Confirming runs the commands of the contexts that own the rules,
 * in order, in one transaction, as that person: all of them or none.
 */
@Injectable()
export class ProposedChangesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly places: PlacesService,
    private readonly properties: PropertiesService,
    private readonly products: ProductsService,
    private readonly assets: AssetsService,
    private readonly lots: LotsService,
    private readonly movements: MovementsService,
    private readonly items: ItemsService,
    private readonly purchases: PurchasesService,
    @Optional() private readonly evidence?: EvidenceService,
  ) {}

  /** Keeps what a turn (or a connected assistant) proposed, at most 10 changes to one. */
  async keep(principal: Principal, of: { conversationId: string; messageId: string } | { via: 'mcp' }, proposed: readonly Change[]) {
    const kept = [];
    for (let start = 0; start < proposed.length; start += MAX_CHANGES) {
      const changes = await workOut(this.deps(), principal, proposed.slice(start, start + MAX_CHANGES));
      const row = await inHousehold(this.prisma, principal, async (tx, orgId) =>
        tx.proposedChange.create({
          data: {
            ...of,
            orgId,
            userId: principal.userId,
            changes: json(changes),
            basis: json(await this.basis(tx, changes, false)),
            expiresAt: new Date(Date.now() + LIFETIME_MS),
          },
        }),
      );
      kept.push(proposalView(row));
    }
    return kept;
  }

  async get(principal: Principal, id: string) {
    return proposalView(await this.find(principal, id));
  }

  /** Changes quantities, lots or places and works the whole proposal out again. */
  async edit(principal: Principal, id: string, { edits }: EditProposalInput) {
    const row = await this.open(principal, id);
    const changes = changesOf(row);
    for (const { index, item, quantity, countedQuantity, lotId, placeId } of edits) {
      const change = changes[index];
      const type = change?.command.type;
      const schema = type && SCHEMAS[type as keyof typeof SCHEMAS];
      if (!change || !schema) throw new BadRequestException(`Change ${index} cannot be edited`);
      const command = change.command as { type: string; input: Record<string, unknown> };
      const place = placeId === undefined ? {} : { [type === 'movement.move' ? 'toPlaceId' : 'placeId']: placeId };
      const given = Object.fromEntries(Object.entries({ quantity, countedQuantity, lotId }).filter(([, value]) => value !== undefined));
      const parsed = schema.safeParse({ ...(type === 'item.create' && item ? item : command.input), ...given, ...place });
      if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
      change.command = { type: command.type, input: parsed.data } as ProposedCommand;
    }
    const worked = await workOut(this.deps(), principal, changes);
    const problems = worked.flatMap((change, index) => (change.problem ? [{ index, problem: change.problem }] : []));
    if (problems.length) throw proposalError('PROPOSAL_INVALID', { problems });
    return this.save(principal, id, worked);
  }

  async dismiss(principal: Principal, id: string) {
    const row = await this.find(principal, id);
    if (row.status === 'confirmed') return proposalView(row);
    await inHousehold(this.prisma, principal, (tx) =>
      tx.proposedChange.updateMany({ where: { id, status: 'open' }, data: { status: 'dismissed' } }),
    );
    return this.get(principal, id);
  }

  /** Runs the commands. Confirming again answers the same and writes nothing. */
  async confirm(principal: Principal, id: string, { updatedAt }: ConfirmProposalInput) {
    const first = await this.find(principal, id);
    if (first.status === 'confirmed') return proposalView(first);
    const row = await this.open(principal, id);
    // Edited or worked out again elsewhere: the person confirms only what they saw.
    if (row.updatedAt.getTime() !== Date.parse(updatedAt)) throw proposalError('PROPOSAL_STALE', { proposal: proposalView(row) });
    const changes = changesOf(row);
    for (const change of changes) assertAllowed(principal, change.permissions);
    const registered = await this.register(principal, changes);
    try {
      const done = await inHousehold(
        this.prisma,
        principal,
        async (tx) => {
          // The claim: a second confirm waits on this row, then finds it taken.
          const { count } = await tx.proposedChange.updateMany({
            where: { id, status: 'open', updatedAt: row.updatedAt },
            data: { status: 'confirmed' },
          });
          if (!count) return null;
          if (ordered(await this.basis(tx, changes, true)) !== ordered(row.basis as unknown as Basis)) throw new Stale();
          const movementIds: string[] = [];
          for (const [index, change] of changes.entries()) {
            const via = row.via === 'mcp' ? 'mcp' : 'ask';
            const movementId = await this.apply(principal, change.command, { key: `proposal:${id}:${index}`, via }, registered.get(index), tx);
            if (movementId) movementIds.push(movementId);
          }
          return tx.proposedChange.update({ where: { id }, data: { movementIds } });
        },
        undefined,
        LIMITS,
      );
      if (done) return proposalView(done);
      // Taken while this waited: answer how it ended, unless it was changed and still waits.
      const now = await this.get(principal, id);
      if (now.status === 'open') throw proposalError('PROPOSAL_STALE', { proposal: now });
      return now;
    } catch (error) {
      const code = error instanceof HttpException ? (error.getResponse() as { code?: string }).code : undefined;
      if (!(error instanceof Stale) && code !== 'RECORD_CHANGED') throw error;
      const again = await workOut(this.deps(), principal, await this.restamp(principal, changes));
      throw proposalError('PROPOSAL_STALE', { proposal: await this.save(principal, id, again) });
    }
  }

  private deps(): ToolDeps {
    const { prisma, places, properties, products, assets, lots, movements } = this;
    return { prisma, places, properties, products, assets, lots, movements } as ToolDeps;
  }

  private async find(principal: Principal, id: string): Promise<Row> {
    const row = await inHousehold(this.prisma, principal, (tx) => tx.proposedChange.findFirst({ where: { id, userId: principal.userId } }));
    if (!row) throw proposalNotFound();
    return row;
  }

  private async open(principal: Principal, id: string): Promise<Row> {
    const row = await this.find(principal, id);
    const { status } = proposalView(row);
    if (status === 'expired') throw proposalError('PROPOSAL_EXPIRED');
    if (status !== 'open') throw proposalError('PROPOSAL_CLOSED');
    return row;
  }

  private basis(tx: Prisma.TransactionClient, changes: readonly Change[], lock: boolean): Promise<Basis> {
    return this.movements.stateOf(tx, subjectsOf(changes.map((change) => change.command)), lock);
  }

  private async save(principal: Principal, id: string, changes: WorkedChange[]) {
    return inHousehold(this.prisma, principal, async (tx) => {
      const basis = await this.basis(tx, changes, false);
      await tx.proposedChange.updateMany({ where: { id, status: 'open' }, data: { changes: json(changes), basis: json(basis) } });
      return proposalView(await tx.proposedChange.findUniqueOrThrow({ where: { id } }));
    });
  }

  /**
   * An edit of a record names the copy it was made from and shows its values:
   * after a change, name the new copy and show what it holds now.
   */
  private async restamp(principal: Principal, changes: WorkedChange[]): Promise<WorkedChange[]> {
    for (const change of changes) {
      const { command } = change;
      if (command.type !== 'product.update' && command.type !== 'asset.update' && command.type !== 'place.update') continue;
      let record: object;
      try {
        record =
          command.type === 'product.update'
            ? await this.products.detail(principal, command.id)
            : command.type === 'asset.update'
              ? await this.assets.get(principal, command.id)
              : await this.places.detail(principal, command.id);
      } catch (error) {
        // Gone: nothing to show. Working it out again or confirming says so.
        if (error instanceof HttpException && error.getStatus() === 404) continue;
        throw error;
      }
      const now = record as Record<string, unknown>;
      if (change.before) change.before = Object.fromEntries(Object.keys(change.before).map((key) => [key, now[key]]));
      if (command.type !== 'place.update') command.input.updatedAt = new Date(now.updatedAt as Date).toISOString();
    }
    return changes;
  }

  /**
   * Uploads become evidence before the transaction: registering reads the file.
   * It changes no inventory, and the same file again is the same evidence.
   */
  private async register(principal: Principal, changes: readonly Change[]): Promise<Registered> {
    const registered: Registered = new Map();
    for (const [index, { command }] of changes.entries()) {
      if (command.type === 'evidence.link' && 'storageObjectId' in command.file) {
        registered.set(index, (await this.files().register(principal, command.file)).id);
      }
    }
    return registered;
  }

  private files(): EvidenceService {
    if (!this.evidence) throw new BadRequestException('Files are not available here');
    return this.evidence;
  }

  /** One command, in the caller's transaction. Answers the movement it made. */
  private async apply(
    principal: Principal,
    command: ProposedCommand,
    options: { key: string; via: 'ask' | 'mcp' },
    evidenceId: string | undefined,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    switch (command.type) {
      case 'item.create':
        return (await this.items.create(principal, command.input, tx)).movementId;
      case 'purchase.record':
        return (await this.purchases.record(principal, command.input, tx)).created[0]?.movementId ?? null;
      case 'property.create':
        await this.properties.create(principal, command.input, tx);
        return null;
      case 'place.create':
        await this.places.create(principal, command.input, tx);
        return null;
      case 'product.update':
        await this.products.update(principal, command.id, command.input, tx);
        return null;
      case 'asset.update':
        await this.assets.update(principal, command.id, command.input, tx);
        return null;
      case 'place.update':
        await this.places.update(principal, command.id, command.input, tx);
        return null;
      case 'evidence.link': {
        const file = evidenceId ?? (command.file as { evidenceId: string }).evidenceId;
        await this.files().addLink(principal, file, command.target, tx);
        if (command.main) await this.main(principal, command.target, file, tx);
        return null;
      }
      case 'picture.main':
        await this.main(principal, command.target, command.evidenceId, tx);
        return null;
      case 'movement.receive':
        return (await this.movements.receive(principal, command.input, options, tx)).movement.id;
      case 'movement.use':
        return (await this.movements.use(principal, command.input, options, tx)).movement.id;
      case 'movement.move':
        return (await this.movements.move(principal, command.input, options, tx)).movement.id;
      case 'movement.adjust':
        return (await this.movements.adjust(principal, command.input, options, tx)).movement.id;
      case 'movement.dispose':
        return (await this.movements.dispose(principal, command.input, options, tx)).movement.id;
    }
  }

  private main(principal: Principal, target: Partial<Record<'productId' | 'assetId' | 'placeId', string>>, evidenceId: string, tx: Prisma.TransactionClient) {
    const [key, id] = Object.entries(target).find(([, value]) => value) as ['productId' | 'assetId' | 'placeId', string];
    return this.files().setMainPicture(principal, { key, id }, evidenceId, tx);
  }
}
