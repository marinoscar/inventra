import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export type PlaceContentKind = 'places' | 'lots' | 'assets';
export type PlaceContents = Record<PlaceContentKind, number>;

export interface PlaceContentsCounter {
  id: PlaceContentKind;
  /** What each of these places holds DIRECTLY, read in the caller's transaction. A place with nothing may be left out. */
  count(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<ReadonlyMap<string, number>>;
  /** Lets go of what is kept about a place but not held in it, just before the place is deleted. */
  release?(tx: Prisma.TransactionClient, placeId: string): Promise<void>;
}

/**
 * What a place holds. The places context never stores items, so each context
 * that puts something in a place registers a counter here (stock adds lots and
 * assets); the tree shows the counts and a delete is refused while any is not 0.
 */
@Injectable()
export class PlaceContentsRegistry {
  private readonly counters = new Map<PlaceContentKind, PlaceContentsCounter>();

  register(counter: PlaceContentsCounter): void {
    if (this.counters.has(counter.id)) throw new Error(`A place contents counter "${counter.id}" is already registered`);
    this.counters.set(counter.id, counter);
  }

  async release(tx: Prisma.TransactionClient, placeId: string): Promise<void> {
    for (const counter of this.counters.values()) await counter.release?.(tx, placeId);
  }

  async count(tx: Prisma.TransactionClient, placeIds: readonly string[]): Promise<Map<string, PlaceContents>> {
    const result = new Map<string, PlaceContents>(placeIds.map((id) => [id, { places: 0, lots: 0, assets: 0 }]));
    // One after another: a transaction has one connection.
    for (const counter of this.counters.values()) {
      for (const [placeId, value] of await counter.count(tx, placeIds)) {
        const contents = result.get(placeId);
        if (contents) contents[counter.id] = value;
      }
    }
    return result;
  }
}
