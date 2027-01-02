/** One proposed movement, checked against what is there now. Writes nothing. */
import { NotFoundException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';

import type { ToolDeps } from './deps';
import { placeNames } from './deps';
import type { ProposedChange, ProposedCommand } from './proposal';
import { MovementsController } from '../../stock/movements.controller';
import { adjustSchema, disposeSchema, moveSchema, receiveSchema, useSchema } from '../../stock/movements.schemas';
import { stockError } from '../../stock/stock.errors';
import { routePermissions } from './types';

export const STOCK_CHANGES = ['use', 'move', 'receive', 'adjust', 'dispose'] as const;
export type StockChange = (typeof STOCK_CHANGES)[number];

const SCHEMAS = { use: useSchema, move: moveSchema, receive: receiveSchema, adjust: adjustSchema, dispose: disposeSchema };

export async function stockChange(deps: ToolDeps, principal: Principal, kind: StockChange, sent: object): Promise<ProposedChange> {
  const input = SCHEMAS[kind].parse(sent) as {
    lotId?: string;
    assetId?: string;
    productId?: string;
    quantity?: number;
    placeId?: string | null;
    toPlaceId?: string;
  };
  const lot = input.lotId ? await deps.lots.detail(principal, input.lotId) : null;
  const asset = input.assetId ? await deps.assets.get(principal, input.assetId) : null;
  const product = await deps.products.detail(principal, input.productId ?? lot?.productId ?? asset!.productId);
  if (lot && kind !== 'adjust' && (input.quantity ?? lot.quantity) > lot.quantity) throw stockError('NOT_ENOUGH_STOCK', { available: lot.quantity });

  const places = await placeNames(deps, principal);
  const toId = input.toPlaceId ?? input.placeId;
  const to = toId ? places.find((place) => place.id === toId) : null;
  const fromId = lot?.placeId ?? asset?.placeId;
  const from = places.find((place) => place.id === fromId);
  if (toId && !to) throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'There is no such place to put things in.' });
  if (kind === 'move' && toId === fromId) throw stockError('ALREADY_THERE');
  return {
    command: { type: `movement.${kind}`, input } as ProposedCommand,
    permissions: routePermissions(MovementsController, kind),
    subject: { name: asset?.name ?? product.name, productId: product.id, assetId: input.assetId, lotId: input.lotId },
    before: lot ? { quantity: lot.quantity, unit: product.unit } : undefined,
    places: { from: from?.path, to: to?.path },
  };
}
