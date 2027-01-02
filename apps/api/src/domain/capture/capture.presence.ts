import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PlacesService } from '../places/places.service';
import { NOT_COMPARED, standingOf, type Seeing, type Seen, type Standing } from './already-here';
import { CaptureProducts } from './capture.products';
import { trackAsOf, type KnownProduct } from './capture.view';

export interface Compared extends Omit<Seen, 'quantity'> {
  quantity: Prisma.Decimal;
  trackAs: string | null;
  categoryId: string | null;
}

/** A proposal with the place its capture is going to; null: nothing is compared. */
export interface Placed {
  proposal: Compared;
  capturePlaceId: string | null;
  /** Every row of its capture, and whether it is still being looked at; left out, the row stands alone. */
  capture?: { rows: readonly Compared[]; looking: boolean };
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
      compared.flatMap((each) =>
        [each.capturePlaceId, each.proposal.placeId, ...(each.capture?.rows.map((row) => row.placeId) ?? [])].flatMap((id) => id ?? []),
      ),
    );
    const branchOf = (id: string) => branches.get(id) ?? new Set<string>();
    const number = (row: Compared): Seen => ({ ...row, quantity: row.quantity.toNumber() });
    const seeing = new Map<readonly Compared[], Seeing>();
    const seeingOf = ({ rows, looking }: NonNullable<Placed['capture']>) => {
      let known = seeing.get(rows);
      if (!known) seeing.set(rows, (known = { rows: rows.map(number), looking }));
      return known;
    };
    return new Map<string, Standing>(
      placed.map(({ proposal, capturePlaceId, capture }) => {
        const product = proposal.productId ? products.get(proposal.productId) : undefined;
        const standing = capturePlaceId
          ? standingOf(number(proposal), capturePlaceId, product, branchOf, trackAsOf(proposal, product), capture && seeingOf(capture))
          : NOT_COMPARED;
        return [proposal.id, standing];
      }),
    );
  }
}
