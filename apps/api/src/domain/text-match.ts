/**
 * How a list filters by words without knowing about search. Facts flow up:
 * stock knows nothing about the search index, so it asks this registry which
 * things the words find, and the search context registers the one answer.
 *
 * It is not a context (no folder of its own), so any context may import it.
 */
import { Global, Injectable, Module } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';

export interface TextMatcher {
  /** The ids of the things found: an asset's id, or for a stock row its product's. */
  matching(principal: Principal, q: string, archived: boolean): Promise<string[]>;
}

@Injectable()
export class TextMatchRegistry {
  private matcher?: TextMatcher;

  register(matcher: TextMatcher): void {
    if (this.matcher) throw new Error('A text matcher is already registered');
    this.matcher = matcher;
  }

  async matching(principal: Principal, q: string, archived: boolean): Promise<string[]> {
    return this.matcher ? this.matcher.matching(principal, q, archived) : [];
  }
}

@Global()
@Module({ providers: [TextMatchRegistry], exports: [TextMatchRegistry] })
export class TextMatchModule {}
