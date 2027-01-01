import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/** A place as an item screen shows it. */
export interface PlaceRef {
  id: string;
  propertyId: string;
  propertyName: string;
  /** Names from the top place down to this one. */
  path: string[];
}

export interface LotView {
  id: string;
  productId: string;
  placeId: string | null;
  place: PlaceRef | null;
  quantity: number;
  state: string;
  openedOn: string | null;
  expiresOn: string | null;
  acquiredOn: string | null;
  lastConfirmedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What the catalog needs from the contexts above it. Every call runs in the caller's household transaction. */
export interface Holdings {
  /** The amount of a product still held. */
  stockLeft(tx: Prisma.TransactionClient, productId: string): Promise<Prisma.Decimal>;
  lots(tx: Prisma.TransactionClient, productId: string): Promise<LotView[]>;
  places(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<ReadonlyMap<string, PlaceRef>>;
  /** Refuses a place that is unknown or archived, and keeps it from being deleted until the transaction ends. */
  lockPlace(tx: Prisma.TransactionClient, placeId: string): Promise<void>;
  /** Whether the asset was got rid of, and that still stands. */
  isDisposed(tx: Prisma.TransactionClient, assetId: string): Promise<boolean>;
}

/**
 * The catalog knows nothing about places or stock (`dependencies.ts`), so the
 * stock context registers what only it can answer, once.
 */
@Injectable()
export class HoldingsRegistry {
  private holdings?: Holdings;

  register(holdings: Holdings): void {
    if (this.holdings) throw new Error('Holdings are already registered');
    this.holdings = holdings;
  }

  get(): Holdings {
    if (!this.holdings) throw new Error('No holdings are registered');
    return this.holdings;
  }
}
