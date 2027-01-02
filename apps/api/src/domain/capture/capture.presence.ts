import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PlacesService } from '../places/places.service';
import { NOT_COMPARED, standingOf, type Seen, type Standing } from './already-here';
import { CaptureProducts } from './capture.products';
import { trackAsOf, type KnownProduct } from './capture.view';

export interface Compared extends Omit<Seen, 'quantity'> {
  id: string;
  quantity: Prisma.Decimal;
  trackAs: string | null;
  categoryId: string | null;
}

/** A proposal with the place its capture is going to; null: nothing is compared. */
export interface Placed {
  proposal: Compared;
  capturePlaceId: string | null;
}

/** The "already here" rule for many proposals at once, in a fixed number of queries. */
@Injectable()
export class CapturePresence {
  constructor(
    private readonly places: PlacesService,
    private readonly known: CaptureProducts,
  ) {}

  /** `known`: the products already read, when the caller has them. */
  async read(tx: Prisma.TransactionClient, placed: readonly Placed[], known?: ReadonlyMap<string, KnownProduct>) {
    const compared = placed.filter((each) => each.capturePlaceId);
    const products = known ?? (await this.known.read(tx, compared.flatMap((each) => each.proposal.productId ?? [])));
    const branches = await this.places.branches(
      tx,
      compared.flatMap((each) => [each.capturePlaceId!, ...(each.proposal.placeId ? [each.proposal.placeId] : [])]),
    );
    const branchOf = (id: string) => branches.get(id) ?? new Set<string>();
    return new Map<string, Standing>(
      placed.map(({ proposal, capturePlaceId }) => {
        const product = proposal.productId ? products.get(proposal.productId) : undefined;
        const seen = { ...proposal, quantity: proposal.quantity.toNumber() };
        const standing = capturePlaceId ? standingOf(seen, capturePlaceId, product, branchOf, trackAsOf(proposal, product)) : NOT_COMPARED;
        return [proposal.id, standing];
      }),
    );
  }
}
