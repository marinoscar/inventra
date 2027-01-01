import { Prisma } from '@prisma/client';

import type { PlaceRef } from '../catalog/holdings';
import type { MovementKind, MovementVia } from './movements.schemas';

export const MOVEMENT_SELECT = {
  id: true,
  kind: true,
  note: true,
  via: true,
  occurredAt: true,
  createdAt: true,
  undoesId: true,
  undoneBy: { select: { id: true } },
  actor: { select: { id: true, displayName: true, providerDisplayName: true } },
  lines: {
    orderBy: { position: 'asc' },
    select: {
      lotId: true,
      assetId: true,
      delta: true,
      fromPlaceId: true,
      toPlaceId: true,
      balanceAfter: true,
      lot: { select: { product: { select: { id: true, name: true } } } },
      asset: { select: { product: { select: { id: true, name: true } } } },
    },
  },
} satisfies Prisma.InventoryMovementSelect;

export type MovementRow = Prisma.InventoryMovementGetPayload<{ select: typeof MOVEMENT_SELECT }>;

export interface MovementLineView {
  lotId: string | null;
  assetId: string | null;
  productId: string;
  productName: string;
  delta: number;
  /** Null when there is none, or when that place was deleted since. */
  fromPlace: PlaceRef | null;
  toPlace: PlaceRef | null;
  balanceAfter: number;
}

export interface MovementView {
  id: string;
  kind: MovementKind;
  note: string | null;
  via: MovementVia;
  occurredAt: Date;
  createdAt: Date;
  actor: { id: string; name: string | null } | null;
  /** The amount the sentence about this movement is about. For `adjust`, the counted amount. */
  quantity: number;
  lines: MovementLineView[];
  undoesId: string | null;
  undoneById: string | null;
  undoable: boolean;
}

/** received, used, moved or disposed; the new count for an adjustment. */
function amountOf(kind: MovementKind, lines: MovementRow['lines']): number {
  if (kind === 'adjust') return lines[0]?.balanceAfter.toNumber() ?? 0;
  const sum = lines.reduce((total, { delta, balanceAfter }) => {
    // Also for a reversal, whose lines go the other way.
    if (kind !== 'move') return total.plus(delta.abs());
    // A move: what arrived elsewhere, or a lot or asset that changed place whole.
    if (delta.isZero()) return total.plus(balanceAfter);
    return delta.isPositive() ? total.plus(delta) : total;
  }, new Prisma.Decimal(0));
  return sum.toNumber();
}

export function movementView(row: MovementRow, places: ReadonlyMap<string, PlaceRef>): MovementView {
  const kind = row.kind as MovementKind;
  const at = (id: string | null) => (id && places.get(id)) || null;
  return {
    id: row.id,
    kind,
    note: row.note,
    via: row.via as MovementVia,
    occurredAt: row.occurredAt,
    createdAt: row.createdAt,
    actor: row.actor && { id: row.actor.id, name: row.actor.displayName ?? row.actor.providerDisplayName },
    quantity: amountOf(kind, row.lines),
    lines: row.lines.map((line) => {
      const { product } = (line.lot ?? line.asset)!;
      return {
        lotId: line.lotId,
        assetId: line.assetId,
        productId: product.id,
        productName: product.name,
        delta: line.delta.toNumber(),
        fromPlace: at(line.fromPlaceId),
        toPlace: at(line.toPlaceId),
        balanceAfter: line.balanceAfter.toNumber(),
      };
    }),
    undoesId: row.undoesId,
    undoneById: row.undoneBy?.id ?? null,
    // An undo is final, and nothing is undone twice.
    undoable: row.undoesId === null && !row.undoneBy,
  };
}
