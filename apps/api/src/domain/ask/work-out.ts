/**
 * What a list of commands would do, one after the other, in words and numbers:
 * before and after for each. Reads through the owning contexts and writes
 * nothing. A change that cannot be made says why in `problem`.
 */
import { HttpException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';

import { placeNames, type ToolDeps } from './tools/deps';
import type { ProposedChange, ProposedCommand } from './tools/proposal';

export interface WorkedChange extends ProposedChange {
  summary: string;
  after?: Record<string, unknown>;
  problem?: string;
}

const where = (path?: string[]) => (path?.length ? path.slice(1).join(' / ') || path[0]! : 'no place');

/** The lots and assets these commands work on. */
export function subjectsOf(commands: readonly ProposedCommand[]): { lotIds: string[]; assetIds: string[] } {
  const ids = (key: 'lotId' | 'assetId') => [
    ...new Set(commands.flatMap((command) => (command.type.startsWith('movement.') ? ((command as unknown as { input: Record<string, string> }).input[key] ?? []) : []))),
  ];
  return { lotIds: ids('lotId') as string[], assetIds: ids('assetId') as string[] };
}

export async function workOut(deps: ToolDeps, principal: Principal, changes: readonly ProposedChange[]): Promise<WorkedChange[]> {
  const places = await placeNames(deps, principal);
  const path = (id?: string | null) => places.find((place) => place.id === id)?.path;
  /** As the changes before leave them. */
  const lots = new Map<string, { quantity: number; placeId: string | null; productId: string }>();
  const assets = new Map<string, { placeId: string | null; gone: boolean }>();
  const products = new Map<string, Awaited<ReturnType<ToolDeps['products']['detail']>>>();
  const product = async (id: string) => products.get(id) ?? products.set(id, await deps.products.detail(principal, id)).get(id)!;

  const one = async (change: ProposedChange): Promise<WorkedChange> => {
    const { command } = change;
    const done = (patch: Partial<WorkedChange>): WorkedChange => ({ ...change, problem: undefined, after: undefined, summary: '', ...patch });
    switch (command.type) {
      case 'item.create': {
        const { input } = command;
        const name = input.productId ? (await product(input.productId)).name : input.name!;
        const to = path(input.placeId);
        const count = input.kind === 'stock' ? `${input.quantity} of ` : '';
        return done({
          subject: { name, productId: input.productId, placeId: input.placeId ?? undefined },
          places: to ? { to } : undefined,
          summary: `Add ${count}${name}${to ? ` to ${where(to)}` : ''}`,
          problem: input.placeId && !to ? 'PLACE_NOT_FOUND' : undefined,
        });
      }
      case 'purchase.record': {
        const { item, unitPrice } = command.input.lines![0]!;
        const name = item!.productId ? (await product(item!.productId)).name : item!.name!;
        const to = path(item!.placeId);
        const count = item!.kind === 'stock' ? `${item!.quantity} of ` : '';
        const { seller, purchasedOn, currency } = command.input;
        const bought = [seller && ` from ${seller}`, purchasedOn && ` on ${purchasedOn}`, unitPrice != null && ` at ${unitPrice.toFixed(2)}${currency ? ` ${currency}` : ''} each`];
        return done({
          subject: { name, productId: item!.productId, placeId: item!.placeId ?? undefined },
          places: to ? { to } : undefined,
          summary: `Add ${count}${name}${to ? ` to ${where(to)}` : ''}, bought${bought.filter(Boolean).join('')}`,
          problem: item!.placeId && !to ? 'PLACE_NOT_FOUND' : undefined,
        });
      }
      case 'movement.receive': {
        const { input } = command;
        const { name, unit } = await product(input.productId);
        const to = path(input.placeId);
        return done({
          subject: { name, productId: input.productId },
          places: { to },
          after: { quantity: input.quantity, unit },
          summary: `Add ${input.quantity} of ${name}${to ? ` to ${where(to)}` : ''}`,
          problem: input.placeId && !to ? 'PLACE_NOT_FOUND' : undefined,
        });
      }
      case 'movement.use':
      case 'movement.move':
      case 'movement.adjust':
      case 'movement.dispose': {
        const input = command.input as { lotId?: string; assetId?: string; quantity?: number; countedQuantity?: number; toPlaceId?: string };
        const to = path(input.toPlaceId);
        const moving = command.type === 'movement.move';
        if (input.assetId) {
          const asset = await deps.assets.get(principal, input.assetId);
          const owner = await product(asset.productId);
          const state = assets.get(asset.id) ?? { placeId: asset.placeId, gone: Boolean(asset.archivedAt) };
          assets.set(asset.id, state);
          const name = asset.name ?? owner.name;
          const from = path(state.placeId);
          const problem = state.gone ? 'NOT_ENOUGH_STOCK' : moving && !to ? 'PLACE_NOT_FOUND' : moving && state.placeId === input.toPlaceId ? 'ALREADY_THERE' : undefined;
          if (!problem) assets.set(asset.id, moving ? { placeId: input.toPlaceId!, gone: false } : { ...state, gone: true });
          return done({
            subject: { name, productId: owner.id, assetId: asset.id },
            places: { from, to },
            summary: moving ? `Move ${name} from ${where(from)} to ${where(to)}` : `Dispose of ${name}`,
            problem,
          });
        }
        let lot = lots.get(input.lotId!);
        if (!lot) {
          const found = await deps.lots.detail(principal, input.lotId!);
          lot = { quantity: found.quantity, placeId: found.placeId, productId: found.productId };
          lots.set(input.lotId!, lot);
        }
        const { name, unit } = await product(lot.productId);
        const from = path(lot.placeId);
        const held = lot.quantity;
        const amount = input.quantity ?? held;
        const left = command.type === 'movement.adjust' ? input.countedQuantity! : Number((held - amount).toFixed(3));
        const problem =
          left < 0 || (command.type !== 'movement.adjust' && held === 0)
            ? 'NOT_ENOUGH_STOCK'
            : moving && !to
              ? 'PLACE_NOT_FOUND'
              : moving && lot.placeId === input.toPlaceId
                ? 'ALREADY_THERE'
                : undefined;
        if (!problem) {
          // Moved whole, the lot keeps its amount in the new place.
          if (moving && left === 0) lot.placeId = input.toPlaceId!;
          else lot.quantity = left;
        }
        const summary =
          command.type === 'movement.adjust'
            ? `Set ${name} to ${left} (was ${held})`
            : command.type === 'movement.use'
              ? `Use ${amount} of ${name} (${held} to ${left})`
              : moving
                ? `Move ${amount} of ${name} from ${where(from)} to ${where(to)}`
                : `Dispose of ${amount} of ${name} (${held} to ${left})`;
        return done({
          subject: { name, productId: lot.productId, lotId: input.lotId },
          places: { from, to },
          before: { quantity: held, unit },
          after: moving ? { quantity: left, moved: amount, unit } : { quantity: left, unit },
          summary,
          problem,
        });
      }
      case 'property.create':
        return done({ summary: `Add the property ${command.input.name}` });
      case 'place.create':
        return done({ places: change.places, summary: `Add the place ${command.input.name}${change.places?.to ? ` in ${where(change.places.to)}` : ''}` });
      case 'product.update':
      case 'asset.update':
      case 'place.update': {
        const { updatedAt: _stamp, ...after } = command.input as Record<string, unknown>;
        return done({ after, summary: `Change ${Object.keys(after).join(', ')} of ${change.subject.name ?? 'it'}` });
      }
      case 'evidence.link':
        return done({ summary: `Link a file to ${change.subject.name ?? 'it'}` });
      case 'picture.main':
        return done({ summary: `Change the main picture of ${change.subject.name ?? 'it'}` });
    }
  };

  const worked: WorkedChange[] = [];
  for (const change of changes) {
    try {
      worked.push(await one(change));
    } catch (error) {
      if (!(error instanceof HttpException) || error.getStatus() !== 404) throw error;
      worked.push({ ...change, summary: `${change.subject.name ?? 'This'} is no longer there`, problem: 'GONE' });
    }
  }
  return worked;
}
