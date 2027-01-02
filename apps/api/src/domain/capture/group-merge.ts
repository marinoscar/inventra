/**
 * The same thing seen by two groups. `matcher.ts` decides: a barcode or a brand
 * and model number make them one, whatever is still asked about either; a likely
 * match makes one that asks "One or two?", unless one of the two already has a
 * question. Counts are never added. Nothing a person decided or typed is lost.
 */
import type { Attributes } from '@app/shared';
import { Prisma } from '@prisma/client';

import { transition } from './capture.errors';
import type { Question } from './capture.schemas';
import { sameThingQuestion } from './identify.map';
import { barcodesOf, isMatchQuestion, matchThing, type MatchSubject } from './matcher';
import { OPEN_STATUSES } from './proposal-state';

export interface Mergeable extends MatchSubject {
  id: string;
  position: number;
  status: string;
  question: Question | null;
  editedFields: readonly string[];
  labelPhotoId: string | null;
  labelReading: string | null;
  photoReading: string | null;
}

export interface Merge {
  keeperId: string;
  goneId: string;
  /** False: a person is asked whether they are one or two. */
  sure: boolean;
}

/** Open and not being read. */
const comparable = (row: Mergeable) => (OPEN_STATUSES as readonly string[]).includes(row.status) && !row.photoReading;

/** "One or two?" is waiting on it. */
const splits = (row: Pick<Mergeable, 'question'>) => row.question?.kind === 'same_thing';

/** Which product it is, is asked again by matching; any other question is the item's own. */
const asksSomething = (row: Mergeable) => row.question !== null && !isMatchQuestion(row.question);

/** Nothing a person gave it: it can be folded into another. */
const untouched = (row: Mergeable) => row.editedFields.length === 0 && !row.labelPhotoId && !row.labelReading;

/** `fresh` are the proposals of the group that just finished, `others` those of the other groups. Each is merged once at most. */
export function planMerges(fresh: readonly Mergeable[], others: readonly Mergeable[]): Merge[] {
  const pool = new Map(others.filter(comparable).map((row) => [row.id, row]));
  const merges: Merge[] = [];
  for (const row of [...fresh].filter(comparable).sort((a, b) => a.position - b.position)) {
    const candidates = [...pool.values()].map((other) => ({ ...other, codes: barcodesOf(other) }));
    const { outcome, rule, candidates: found } = matchThing(row, candidates);
    if (outcome !== 'match' && outcome !== 'likely') continue;
    const [other] = found.map(({ productId }) => pool.get(productId)!).sort((a, b) => a.position - b.position);
    const [keeper, gone] = other!.position < row.position ? [other!, row] : [row, other!];
    const sure = rule === 'barcode' || rule === 'model';
    if (!untouched(gone)) continue;
    // One item holds one "One or two?"; a second is not made, nor an own question written over.
    if (sure ? splits(gone) && asksSomething(keeper) : asksSomething(keeper) || asksSomething(gone)) continue;
    pool.delete(other!.id);
    merges.push({ keeperId: keeper.id, goneId: gone.id, sure });
  }
  return merges;
}

const INCLUDE = { photos: { orderBy: [{ position: 'asc' }, { photoId: 'asc' }] } } satisfies Prisma.ProposalInclude;
type Row = Prisma.ProposalGetPayload<{ include: typeof INCLUDE }>;

const mergeable = (row: Row): Mergeable => ({
  ...row,
  attributes: row.attributes as Attributes,
  extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
  question: row.question as Question | null,
});

/** Merges what a group just saved with what the others found. The caller holds the capture's lock. */
export async function mergeAcrossGroups(tx: Prisma.TransactionClient, sessionId: string, groupId: string): Promise<void> {
  const rows = await tx.proposal.findMany({
    where: { sessionId, groupId: { not: null }, status: { in: [...OPEN_STATUSES] } },
    include: INCLUDE,
    orderBy: { position: 'asc' },
  });
  const merges = planMerges(
    rows.filter((row) => row.groupId === groupId).map(mergeable),
    rows.filter((row) => row.groupId !== groupId).map(mergeable),
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const { keeperId, goneId, sure } of merges) await merge(tx, byId.get(keeperId)!, byId.get(goneId)!, sure);
}

/** The photos move to the keeper, which stands for both from now on. */
async function merge(tx: Prisma.TransactionClient, keeper: Row, gone: Row, sure: boolean): Promise<void> {
  const had = new Set(keeper.photos.map((photo) => photo.photoId));
  const moved = gone.photos.filter((photo) => !had.has(photo.photoId));
  const last = Math.max(0, ...keeper.photos.map((photo) => photo.position));
  for (const [index, photo] of moved.entries()) {
    await tx.proposalPhoto.update({ where: { id: photo.id }, data: { proposalId: keeper.id, position: last + index + 1 } });
  }
  await tx.proposal.delete({ where: { id: gone.id } });

  const data: Prisma.ProposalUncheckedUpdateInput = {};
  if (!keeper.photoId && gone.photoId) Object.assign(data, { photoId: gone.photoId, box: gone.box ?? Prisma.DbNull });
  const counted = keeper.editedFields.includes('quantity');
  if (!counted) data.quantity = Prisma.Decimal.max(keeper.quantity, gone.quantity);

  const own = keeper.question as Question | null;
  const theirs = gone.question as Question | null;
  if (!sure && moved.length > 0) {
    data.question = sameThingQuestion(keeper.name, {
      photoIds: moved.map((photo) => photo.photoId),
      quantity: gone.quantity.toNumber(),
      countIsCertain: gone.countIsCertain,
      // What "Two" gives the first one back: the larger count is shown meanwhile.
      ...(counted ? {} : { kept: { quantity: keeper.quantity.toNumber(), countIsCertain: keeper.countIsCertain } }),
    });
    data.status = transition(keeper, 'ask');
  } else if (theirs?.kind === 'same_thing') {
    // Its photos moved with it, so what is asked about them moves too.
    data.question = theirs;
    data.status = own ? keeper.status : transition(keeper, 'ask');
  }
  await tx.proposal.update({ where: { id: keeper.id }, data });
}
