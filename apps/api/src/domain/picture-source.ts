/**
 * How records get their pictures without knowing about files. Facts flow up:
 * places, the catalog and stock know nothing about evidence, so they ask this
 * registry for "the picture of that record", and the evidence context registers
 * the one answer. With no storage there is no source, and every picture is null.
 *
 * It is not a context (no folder of its own), so any context may import it.
 */
import { Global, Injectable, Module } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What `<Picture>` needs to draw one. */
export interface Picture {
  evidenceId: string;
  /** Pixels, the right way up; null until the small versions are made. */
  width: number | null;
  height: number | null;
  /** `#rrggbb`, the average, shown while loading. */
  color: string | null;
  backdrop: 'photo' | 'white' | null;
  /** Where the thing is, 0..1. */
  focus: Region | null;
  /** Signed links that expire. */
  urls: { '320': string | null; '960': string | null; '1920': string | null };
}

export interface PictureTarget {
  key: 'productId' | 'assetId' | 'lotId' | 'placeId';
  id: string;
}

export interface PictureSource {
  /**
   * For each record, the main picture of the first of its targets that has one
   * (an asset, then its product), or null. One batch, however many records.
   */
  mains(principal: Principal, records: readonly (readonly PictureTarget[])[]): Promise<(Picture | null)[]>;
}

@Injectable()
export class PictureRegistry {
  private source?: PictureSource;

  register(source: PictureSource): void {
    if (this.source) throw new Error('A picture source is already registered');
    this.source = source;
  }

  /** The records with `picture` added: the main one of the first target that has one. */
  async attach<T extends object>(
    principal: Principal,
    records: readonly T[],
    targetsOf: (record: T) => readonly PictureTarget[],
  ): Promise<(T & { picture: Picture | null })[]> {
    const pictures = this.source ? await this.source.mains(principal, records.map(targetsOf)) : [];
    return records.map((record, index) => ({ ...record, picture: pictures[index] ?? null }));
  }

  async attachOne<T extends object>(principal: Principal, record: T, targets: readonly PictureTarget[]) {
    const [withPicture] = await this.attach(principal, [record], () => targets);
    return withPicture!;
  }
}

@Global()
@Module({ providers: [PictureRegistry], exports: [PictureRegistry] })
export class PictureSourceModule {}
