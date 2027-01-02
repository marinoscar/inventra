import { Injectable } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { inHousehold } from '../catalog/catalog.scope';
import { captureError, photoNotFound, proposalNotFound, transition } from './capture.errors';
import { CaptureMatching } from './capture.matching';
import { CaptureReader } from './capture.reader';
import { CaptureRecovery } from './capture.recovery';
import type { MovePhotoInput, ProposalPhotosInput, Question } from './capture.schemas';
import { LIMITS, lockSession, settleSession } from './capture.scope';
import type { CaptureView } from './capture.view';
import { PENDING_GROUP_STATUSES, PERSON_POSITION } from './group-state';
import { noPhotosQuestion, questionFor, strayQuestion } from './identify.map';
import { enqueueReread } from './photo-reread';
import { OPEN_STATUSES } from './proposal-state';

type Tx = Prisma.TransactionClient;
const INCLUDE = { photos: { orderBy: [{ position: 'asc' }, { photoId: 'asc' }] } } satisfies Prisma.ProposalInclude;
type Row = Prisma.ProposalGetPayload<{ include: typeof INCLUDE }>;

/** What a household and person the change is made for. */
interface Context {
  tx: Tx;
  orgId: string;
  userId: string;
  sessionId: string;
}

const askable = (question: Question | null) => ({
  question: question ?? Prisma.DbNull,
  status: question ? 'needs_answer' : 'ready',
});

/** The next doubt about the values, once nothing is asked about the photos. */
const nextDoubt = (row: Pick<Row, 'name' | 'categoryId' | 'quantity' | 'countIsCertain' | 'confidence' | 'editedFields'>) =>
  questionFor({
    name: row.name,
    categoryId: row.categoryId,
    quantity: row.quantity.toNumber(),
    countIsCertain: row.countIsCertain || row.editedFields.includes('quantity'),
    confidence: row.editedFields.includes('name') ? 1 : (row.confidence ?? 1),
  });

/** "a hammer" as a name: "Hammer". */
const nameOf = (looksLike: string) => {
  const words = looksLike.replace(/^(a|an|some)\s+/i, '').trim();
  return words && words !== 'something else' ? `${words[0]!.toUpperCase()}${words.slice(1)}`.slice(0, 200) : 'New item';
};

/**
 * Which photos belong to which item. Moving photos, answering the questions
 * about them, and reading again the items that changed. Every change locks the
 * capture first, and none touches inventory.
 */
@Injectable()
export class ProposalPhotosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly matching: CaptureMatching,
    private readonly recovery: CaptureRecovery,
    private readonly reader: CaptureReader,
  ) {}

  /** One photo: the open items that show it from now on. */
  async move(principal: Principal, sessionId: string, photoId: string, { proposalIds, somethingElse }: MovePhotoInput): Promise<CaptureView> {
    await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const context = { tx, orgId, userId: principal.userId, sessionId };
        await this.lockItems(context);
        await this.readPhotos(context, [photoId]);
        const rows = await this.openRows(context, proposalIds);
        const wanted = new Set(proposalIds);
        const changes = new Map<Row, string[]>();
        for (const row of rows) {
          const ids = row.photos.map((each) => each.photoId);
          if (ids.includes(photoId) === wanted.has(row.id)) continue;
          changes.set(row, wanted.has(row.id) ? [...ids, photoId] : ids.filter((id) => id !== photoId));
        }
        await this.apply(context, changes);
        if (somethingElse) await this.create(context, 'New item', [{ photoId, box: null }]);
        else if (proposalIds.length === 0) await this.removePhoto(context, photoId);
        await settleSession(tx, sessionId);
      },
      undefined,
      LIMITS,
    );
    return this.reader.get(principal, sessionId);
  }

  /** The full list of one item's photos. A photo added to it leaves the other open items. */
  async set(principal: Principal, proposalId: string, { photoIds }: ProposalPhotosInput): Promise<CaptureView> {
    const sessionId = await inHousehold(
      this.prisma,
      principal,
      async (tx, orgId) => {
        const seen = await tx.proposal.findUnique({ where: { id: proposalId }, select: { sessionId: true } });
        if (!seen) throw proposalNotFound();
        const context = { tx, orgId, userId: principal.userId, sessionId: seen.sessionId };
        await this.lockItems(context);
        const rows = await this.openRows(context, [proposalId]);
        const target = rows.find((row) => row.id === proposalId)!;
        const had = new Set(target.photos.map((each) => each.photoId));
        await this.readPhotos(context, photoIds);
        const added = new Set(photoIds.filter((id) => !had.has(id)));
        const changes = new Map<Row, string[]>();
        if (added.size || had.size !== photoIds.length) changes.set(target, photoIds);
        for (const row of rows) {
          if (row.id === proposalId) continue;
          const kept = row.photos.map((each) => each.photoId).filter((id) => !added.has(id));
          if (kept.length !== row.photos.length) changes.set(row, kept);
        }
        await this.apply(context, changes);
        await settleSession(tx, seen.sessionId);
        return seen.sessionId;
      },
      undefined,
      LIMITS,
    );
    return this.reader.get(principal, sessionId);
  }

  /**
   * An answer to a question about the photos (`same_thing`, `stray_photo`,
   * `no_photos`), inside the caller's transaction with the capture locked.
   */
  async answer(tx: Tx, orgId: string, userId: string, proposalId: string, optionId: string): Promise<void> {
    const row = await tx.proposal.findUniqueOrThrow({ where: { id: proposalId }, include: INCLUDE });
    const context = { tx, orgId, userId, sessionId: row.sessionId };
    const question = row.question as unknown as Question;
    if (question.kind === 'no_photos') {
      if (optionId === 'remove') await tx.proposal.delete({ where: { id: row.id } });
      else await tx.proposal.update({ where: { id: row.id }, data: askable(nextDoubt(row)) });
    } else if (question.kind === 'same_thing') {
      const other = row.photos.filter((each) => question.split?.photoIds.includes(each.photoId));
      // Both sets of photos stay with the one; the counts are not added.
      if (optionId === 'same' || other.length === 0 || other.length === row.photos.length) {
        await tx.proposal.update({ where: { id: row.id }, data: askable(nextDoubt(row)) });
      } else {
        await this.split(context, row, other, question.split!);
      }
    } else {
      const [asked, ...rest] = question.strays ?? [];
      const present = new Set(row.photos.map((each) => each.photoId));
      const strays = rest.filter((stray) => present.has(stray.photoId));
      const next = strays.length ? strayQuestion(row.name, strays) : nextDoubt(row);
      await tx.proposal.update({ where: { id: row.id }, data: askable(next) });
      if (optionId === 'separate' && asked && present.has(asked.photoId) && present.size > 1) {
        await this.apply(context, new Map([[{ ...row, question: next as unknown as Prisma.JsonValue }, [...present].filter((id) => id !== asked.photoId)]]));
        await this.create(context, nameOf(asked.looksLike), [{ photoId: asked.photoId, box: null }]);
      }
    }
    await this.matching.run(tx, { sessionId: row.sessionId, id: row.id });
    await settleSession(tx, row.sessionId);
  }

  /** The label photo is one of the item's photos too, so that it is kept with it. */
  async attach(tx: Tx, orgId: string, proposalId: string, photoId: string): Promise<void> {
    if (await tx.proposalPhoto.count({ where: { proposalId, photoId } })) return;
    const { _max } = await tx.proposalPhoto.aggregate({ where: { proposalId }, _max: { position: true } });
    await tx.proposalPhoto.create({ data: { orgId, proposalId, photoId, position: (_max.position ?? 0) + 1 } });
    await tx.proposal.updateMany({ where: { id: proposalId, photoId: null }, data: { photoId } });
  }

  /**
   * The capture locked, and found to be one whose photos can be moved: while it
   * is still being looked at too, as the lock keeps a finishing group out.
   */
  private async lockItems({ tx, sessionId }: Context): Promise<void> {
    await lockSession(tx, sessionId);
    await this.recovery.failAbandonedCapture(tx, sessionId);
    const { purpose, status } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true, status: true } });
    if (purpose !== 'items' || status === 'failed') throw captureError('CAPTURE_STATE');
  }

  /**
   * These photos are the capture's, and none is still to be read: its group
   * would make items of it again, whatever was arranged before.
   */
  private async readPhotos({ tx, sessionId }: Context, photoIds: readonly string[]): Promise<void> {
    const photos = await tx.capturePhoto.findMany({ where: { id: { in: [...photoIds] }, sessionId }, select: { groupId: true } });
    if (photos.length !== photoIds.length) throw photoNotFound();
    const groupIds = photos.flatMap((photo) => photo.groupId ?? []);
    if (await tx.captureGroup.count({ where: { id: { in: groupIds }, status: { in: PENDING_GROUP_STATUSES } } })) {
      throw captureError('PHOTOS_BEING_READ');
    }
  }

  /** The open items of the capture; each of `named` must be one of them. */
  private async openRows({ tx, sessionId }: Context, named: readonly string[]): Promise<Row[]> {
    const rows = await tx.proposal.findMany({ where: { sessionId }, include: INCLUDE, orderBy: { position: 'asc' } });
    for (const id of named) {
      const row = rows.find((each) => each.id === id);
      if (!row) throw proposalNotFound();
      transition(row, 'edit');
    }
    return rows.filter((row) => (OPEN_STATUSES as readonly string[]).includes(row.status));
  }

  /** Writes the new photos of each item, and reads again the ones left with any. */
  private async apply(context: Context, changes: ReadonlyMap<Row, readonly string[]>): Promise<void> {
    const { tx, orgId, userId, sessionId } = context;
    for (const [row, photoIds] of changes) {
      await tx.proposalPhoto.deleteMany({ where: { proposalId: row.id, photoId: { notIn: [...photoIds] } } });
      for (const photoId of photoIds) {
        if (!row.photos.some((each) => each.photoId === photoId)) await this.attach(tx, orgId, row.id, photoId);
      }
      if (photoIds.length === 0 && row.editedFields.length === 0) {
        // Nothing typed in it: an item without photos is nothing.
        await tx.proposal.delete({ where: { id: row.id } });
        continue;
      }
      const main = row.photoId && photoIds.includes(row.photoId) ? row.photoId : (photoIds[0] ?? null);
      const box = row.photos.find((each) => each.photoId === main)?.box;
      const label = row.labelPhotoId && photoIds.includes(row.labelPhotoId) ? row.labelPhotoId : null;
      await tx.proposal.update({
        where: { id: row.id },
        data: {
          photoId: main,
          box: box ?? Prisma.DbNull,
          labelPhotoId: label,
          labelReading: label ? row.labelReading : null,
          photoReading: photoIds.length ? 'reading' : null,
          ...this.afterMove(row, photoIds),
        },
      });
      if (photoIds.length) await enqueueReread(this.jobs, tx, { orgId, sessionId, proposalId: row.id, userId });
    }
    const ids = [...changes.keys()].map((row) => row.id);
    if (ids.length) await this.matching.run(tx, { id: { in: ids } });
  }

  /** What a move does to a question about the photos: the person has arranged them. */
  private afterMove(row: Row, photoIds: readonly string[]) {
    if (photoIds.length === 0) return askable(noPhotosQuestion());
    const question = row.question as unknown as Question | null;
    if (question?.kind === 'stray_photo') {
      const strays = (question.strays ?? []).filter((stray) => photoIds.includes(stray.photoId));
      if (strays.length === (question.strays ?? []).length) return {};
      return askable(strays.length ? strayQuestion(row.name, strays) : nextDoubt(row));
    }
    if (question?.kind === 'same_thing' || question?.kind === 'no_photos') return askable(nextDoubt(row));
    return {};
  }

  /** A new item from some photos, to be read. Until it is, it asks what it is. */
  private async create(
    { tx, orgId, userId, sessionId }: Context,
    name: string,
    photos: ReadonlyArray<{ photoId: string; box: Prisma.JsonValue | null }>,
    values: Partial<Prisma.ProposalUncheckedCreateInput> = {},
  ): Promise<void> {
    const { _max } = await tx.proposal.aggregate({ where: { sessionId }, _max: { position: true } });
    const question = nextDoubt({
      name,
      categoryId: values.categoryId ?? null,
      quantity: new Prisma.Decimal((values.quantity as number | undefined) ?? 1),
      countIsCertain: values.countIsCertain ?? true,
      confidence: values.confidence ?? null,
      editedFields: [],
    });
    const { id } = await tx.proposal.create({
      data: {
        name,
        ...values,
        orgId,
        sessionId,
        position: Math.max(_max.position ?? 0, PERSON_POSITION) + 1,
        photoId: photos[0]!.photoId,
        box: photos[0]!.box ?? Prisma.DbNull,
        photoReading: 'reading',
        ...askable(question),
      },
      select: { id: true },
    });
    await tx.proposalPhoto.createMany({
      data: photos.map(({ photoId, box }, index) => ({ orgId, proposalId: id, photoId, position: index + 1, box: box ?? Prisma.DbNull })),
    });
    await enqueueReread(this.jobs, tx, { orgId, sessionId, proposalId: id, userId });
    await this.matching.run(tx, { id });
  }

  /** "Two hammers": the second set of photos becomes an item of its own, and both are read. */
  private async split(context: Context, row: Row, other: Row['photos'], second: NonNullable<Question['split']>): Promise<void> {
    const gone = new Set(other.map((each) => each.photoId));
    const kept = row.photos.map((each) => each.photoId).filter((id) => !gone.has(id));
    // The values the two shared; what a person typed stays with the first only.
    const { name, description, looks, usedFor, alsoCalled, labelText, brand, model, categoryId, trackAs, placeId, expiresOn, confidence } = row;
    // The first one counts what it counted alone, unless a person has set it since.
    const own = second.kept && !row.editedFields.includes('quantity') ? second.kept : undefined;
    if (own) await context.tx.proposal.update({ where: { id: row.id }, data: own });
    await this.apply(context, new Map([[own ? { ...row, quantity: new Prisma.Decimal(own.quantity), countIsCertain: own.countIsCertain } : row, kept]]));
    await this.create(context, name, other, {
      description,
      looks,
      usedFor,
      alsoCalled,
      labelText,
      brand,
      model,
      categoryId,
      attributes: row.attributes as Prisma.InputJsonValue,
      extraDetails: row.extraDetails as Prisma.InputJsonValue,
      trackAs,
      placeId,
      expiresOn,
      confidence,
      quantity: second.quantity,
      countIsCertain: second.countIsCertain,
      editedFields: row.editedFields.filter((field) => field === 'trackAs' || field === 'placeId'),
    });
  }

  /** The photo leaves the capture. The stored photo stays; so does the row while a decided item shows it. */
  private async removePhoto({ tx, sessionId }: Context, photoId: string): Promise<void> {
    const used = await tx.proposal.count({
      where: { sessionId, OR: [{ photoId }, { labelPhotoId: photoId }, { photos: { some: { photoId } } }] },
    });
    if (!used) await tx.capturePhoto.delete({ where: { id: photoId } });
  }
}
