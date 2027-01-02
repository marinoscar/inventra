/**
 * Finds a thing by a picture of it: the photo is described in words, the words
 * are searched, and the model looks again with one picture of each candidate.
 * The photo is removed an hour later unless it was kept to add the item from.
 */
import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';

import { SEARCH_PHOTO_FEATURE_ID } from '../../platform/ai/search.features';
import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { evidenceError } from '../evidence/evidence.errors';
import { EvidenceService } from '../evidence/evidence.service';
import { PictureRegistry, type Picture } from '../picture-source';
import { fuse } from './merge';
import { compactCode, terms } from './query-parse';
import { meaningOff, SearchAi, type Meaning } from './search-ai.service';
import {
  COMPARE_INSTRUCTIONS,
  COMPARE_SCHEMA_NAME,
  compareInput,
  compareSchema,
  DESCRIBE_INSTRUCTIONS,
  DESCRIBE_SCHEMA_NAME,
  describeInput,
  describeSchema,
  type Compared,
  type Described,
} from './search.ai';
import { SEARCH_PHOTO_DISCARD_JOB } from './search.job-types';
import type { PhotoSearch } from './search.schemas';
import { SearchService, type SearchResult } from './search.service';
import { SearchVectors } from './search-vectors';
import { partsOf } from './vectors';

const CANDIDATES = 12;
const KEEP_PHOTO_MS = 60 * 60_000;

export type PhotoMatch = SearchResult & { picture: Picture | null; why: string };
export interface PhotoResult {
  meaning: Meaning;
  /** What the photo was read as. */
  seen: string | null;
  same: PhotoMatch[];
  similar: PhotoMatch[];
}

type Bytes = { mimeType: string; bytes: Buffer };

/**
 * The model's answer against what was sent: an id it was not given, or given
 * twice, says nothing, and what was sent without a picture is never the same one.
 */
export function judged<T extends { id: string; pictured: boolean }>(candidates: readonly T[], { matches }: Compared) {
  const left = new Map(candidates.map((each) => [each.id, each]));
  const same: (T & { why: string })[] = [];
  const similar: (T & { why: string })[] = [];
  for (const { id, relation, why } of matches) {
    const candidate = left.get(id);
    if (!candidate) continue;
    left.delete(id);
    if (relation !== 'different') (relation === 'same' && candidate.pictured ? same : similar).push({ ...candidate, why: why.slice(0, 120) });
  }
  return { same, similar };
}

@Injectable()
export class PhotoSearchService {
  private readonly logger = new Logger(PhotoSearchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly searches: SearchService,
    private readonly vectors: SearchVectors,
    private readonly ai: SearchAi,
    private readonly jobs: JobsService,
    private readonly pictures: PictureRegistry,
    /** Absent without storage: there are no photos to read. */
    @Optional() private readonly evidence?: EvidenceService,
  ) {}

  async search(principal: Principal, { storageObjectId, text }: PhotoSearch): Promise<PhotoResult> {
    const { activeOrgId: orgId, userId } = principal;
    if (!this.evidence) throw evidenceError('EVIDENCE_NOT_READY');
    const photo = await this.evidence.uploadForModel(principal, storageObjectId);
    await this.searches.refresh(principal);
    await this.jobs.enqueue({
      type: SEARCH_PHOTO_DISCARD_JOB,
      reason: 'upload',
      subjectType: 'storage_object',
      subjectId: storageObjectId,
      payload: { objectId: storageObjectId, orgId, userId },
      orgId,
      scheduledFor: new Date(Date.now() + KEEP_PHOTO_MS),
    });

    let seen: Described;
    try {
      seen = await this.ai.ask(userId, orgId!, SEARCH_PHOTO_FEATURE_ID, {
        schema: describeSchema,
        schemaName: DESCRIBE_SCHEMA_NAME,
        instructions: DESCRIBE_INSTRUCTIONS,
        input: describeInput(photo),
      });
    } catch (error) {
      this.logger.warn(`Search by picture answered without AI (${meaningOff(error)})`);
      return { meaning: meaningOff(error), seen: null, same: [], similar: text ? await this.byWords(principal, text) : [] };
    }

    const found = await this.withPictures(principal, await this.candidates(principal, seen, text));
    const result = { meaning: 'used' as Meaning, seen: seen.name.slice(0, 120) };
    if (found.length === 0) return { ...result, same: [], similar: [] };
    try {
      const { same, similar } = await this.lookAgain(principal, photo, text, found);
      return { ...result, same, similar };
    } catch (error) {
      // Still an answer: what was found by its words, none of it called the same.
      return { ...result, meaning: meaningOff(error), same: [], similar: found.map((each) => ({ ...each, why: '' })) };
    }
  }

  private async byWords(principal: Principal, q: string): Promise<PhotoMatch[]> {
    const { items } = await this.searches.search(principal, { q, page: 1, pageSize: CANDIDATES, meaning: false });
    return (await this.withPictures(principal, items)).map((each) => ({ ...each, why: '' }));
  }

  private withPictures<T extends SearchResult>(principal: Principal, items: T[]) {
    return this.pictures.attach(principal, items, (row) => [
      ...(row.assetId ? [{ key: 'assetId' as const, id: row.assetId }] : []),
      { key: 'productId' as const, id: row.productId },
    ]);
  }

  /** The best 12: a code read from it first, then what is near in any part, or shares its words. */
  private async candidates(principal: Principal, seen: Described, text: string): Promise<SearchResult[]> {
    const { activeOrgId: orgId, userId } = principal;
    const fields = [
      { label: 'Name', value: seen.name },
      { label: 'Description', value: seen.description },
      { label: 'Used for', value: seen.usedFor },
      { label: 'Looks', value: seen.looks },
      { label: 'Label text', value: seen.labelText },
    ].flatMap(({ label, value }) => (value ? [{ field: label, label, value }] : []));
    const queries = [...partsOf(fields).map((part) => part.text), ...(text ? [text] : [])];
    const model = await inHousehold(this.prisma, principal, (tx) => this.vectors.serving(tx, orgId!));
    // Without embeddings the words still find it.
    const made = queries.length ? await this.ai.queryVectors(userId, orgId!, queries, model).catch(() => []) : [];

    return inHousehold(this.prisma, principal, async (tx, org) => {
      const page = { page: 1, pageSize: 100 };
      const near = await this.vectors.near(tx, org, model, made, CANDIDATES);
      const codes = seen.codes.map(compactCode).filter(Boolean);
      const coded = codes.length ? await tx.searchEntry.findMany({ where: { orgId: org, codes: { hasSome: codes } }, select: { id: true }, take: CANDIDATES }) : [];
      const typed = await this.searches.correct(tx, org, terms(`${seen.name} ${text}`));
      const byWords = typed.length ? (await this.searches.find(tx, org, page, { understood: [], rest: '' }, typed, '')).rows : [];
      const ids = [
        ...new Set([...coded.map((entry) => entry.id), ...fuse(...near.map((list) => list.map((each) => each.entryId)), byWords.map((hit) => hit.entry_id))]),
      ];
      if (ids.length === 0) return [];
      // Only what can be shown: not archived, one row an entry.
      const rows = new Map((await this.searches.find(tx, org, page, { understood: [], rest: '' }, [], '', ids.slice(0, 40))).rows.map((hit) => [hit.entry_id, hit]));
      const best = ids.map((id) => rows.get(id)).filter((hit): hit is NonNullable<typeof hit> => hit !== undefined).slice(0, CANDIDATES);
      return this.searches.results(tx, best, [], () => 'related');
    });
  }

  /** The model sees the photo beside one picture of each candidate. */
  private async lookAgain(principal: Principal, photo: Bytes, text: string, found: (SearchResult & { picture: Picture | null })[]) {
    const { activeOrgId: orgId, userId } = principal;
    const shown = found.flatMap((each) => each.picture?.evidenceId ?? []);
    const bytes = new Map((await this.evidence!.forModel(orgId!, shown)).map((each) => [each.evidenceId, each]));
    const sent = found.map((item, at) => {
      const picture = bytes.get(item.picture?.evidenceId ?? '') ?? null;
      return { id: `C${at + 1}`, item, picture, pictured: picture !== null };
    });
    const answer = await this.ai.ask(userId, orgId!, SEARCH_PHOTO_FEATURE_ID, {
      schema: compareSchema,
      schemaName: COMPARE_SCHEMA_NAME,
      instructions: COMPARE_INSTRUCTIONS,
      input: compareInput(photo, text, sent.map(({ id, item, picture }) => ({ id, name: item.name, picture }))),
    });
    const { same, similar } = judged(sent, answer);
    const match = ({ item, why }: (typeof same)[number]): PhotoMatch => ({ ...item, why });
    return { same: same.map(match), similar: similar.map(match) };
  }
}
