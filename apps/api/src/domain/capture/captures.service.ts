import { Injectable } from '@nestjs/common';
import type { Attributes } from '@app/shared';
import type { Principal } from '@marinoscar/platform-api/core';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { attributesSchema, getCategory, productAttributes } from '../catalog/categories';
import { inHousehold, lockActiveProduct, toDate } from '../catalog/catalog.scope';
import { EvidenceService } from '../evidence/evidence.service';
import { PlacesService } from '../places/places.service';
import { captureError, captureNotFound, naming, photoNotFound, proposalNotFound, transition } from './capture.errors';
import { dropFailedGroups, queueGroups, startLooking } from './capture.groups';
import { InvoicePages } from './invoice.pages';
import type { PartPlan } from './invoice.map';
import { CaptureMatching } from './capture.matching';
import { CaptureReader } from './capture.reader';
import { CaptureRecovery } from './capture.recovery';
import { LIMITS, lockSession, settleSession } from './capture.scope';
import {
  EDITABLE_FIELDS,
  type BulkInput,
  type CapturePurpose,
  type CaptureSubject,
  type CreateCaptureInput,
  type LabelPhotoInput,
  type Match,
  type Question,
  type UpdateCaptureInput,
  type ProposalWebInput,
  type UpdateProposalInput,
} from './capture.schemas';
import type { CaptureView } from './capture.view';
import { ProposalPhotosService } from './proposal-photos.service';
import { followUpQuestion } from './identify.map';
import { enqueueLabel } from './label.job';
import { enqueueReread } from './photo-reread';
import { enqueuePlace } from './place.job';
import { isMatchQuestion } from './matcher';

/** A change of one of these is matched again. */
const MATCHED_FIELDS = ['name', 'brand', 'model', 'categoryId', 'attributes', 'extraDetails', 'labelText', 'productId'] as const;

type Proposal = Prisma.ProposalGetPayload<object>;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Starting, correcting, rejecting and retrying, one proposal or many. Accepting is `CaptureAcceptService`. */
@Injectable()
export class CapturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: JobsService,
    private readonly places: PlacesService,
    private readonly evidence: EvidenceService,
    private readonly reader: CaptureReader,
    private readonly matching: CaptureMatching,
    private readonly recovery: CaptureRecovery,
    private readonly photos: ProposalPhotosService,
    private readonly pages: InvoicePages,
  ) {}

  /** A PDF is a document; photos are things unless the person, or the first look, says otherwise. */
  async create(principal: Principal, { evidenceIds, placeId, purpose: asked, subject, placeFromHere, lookUp }: CreateCaptureInput): Promise<CaptureView> {
    const files = await this.evidence.describe(principal, evidenceIds);
    let pdf = false;
    for (const id of evidenceIds) {
      const file = files.get(id);
      // Another household's file answers the same as a missing one.
      if (!file) throw photoNotFound();
      if (file.mimeType === 'application/pdf' && asked !== 'place') pdf = true;
      else if (!file.mimeType.startsWith('image/')) throw captureError('CAPTURE_NOT_A_PHOTO', { evidenceId: id });
    }
    const purpose = pdf ? 'invoice' : asked;
    // Before the transaction: counting pages reads the files.
    const parts = purpose === 'invoice' ? await this.pages.plan(principal.activeOrgId!, evidenceIds.map((id) => ({ evidenceId: id, mimeType: files.get(id)!.mimeType }))) : [];
    // A receipt starts without a place, never with the last one used.
    const startAt = purpose === 'invoice' && !placeFromHere ? null : placeId;
    const sessionId = await inHousehold(this.prisma, principal, async (tx, orgId) => {
      if (startAt) await this.places.lockUsable(tx, startAt);
      const { id } = await tx.captureSession.create({
        data: {
          orgId,
          userId: principal.userId,
          placeId: startAt,
          purpose,
          subject: purpose === 'items' ? subject : undefined,
          lookUp,
          invoice: placeFromHere ? { keepPlace: true } : undefined,
        },
        select: { id: true },
      });
      await tx.capturePhoto.createMany({
        data: evidenceIds.map((evidenceId, index) => ({ orgId, sessionId: id, evidenceId, position: index + 1 })),
      });
      await startLooking(this.jobs, tx, orgId, id, purpose, subject, await this.pages.withPhotos(tx, id, parts));
      return id;
    });
    return this.reader.get(principal, sessionId);
  }

  /**
   * A screen is showing this capture: while it is still processing, that is
   * remembered, so that the person who stays is not also notified.
   */
  async watch(principal: Principal, sessionId: string): Promise<CaptureView> {
    await inHousehold(this.prisma, principal, (tx) =>
      tx.captureSession.updateMany({ where: { id: sessionId, status: 'processing' }, data: { watchedAt: new Date() } }),
    );
    return this.reader.get(principal, sessionId);
  }

  /** Where the things go before they are added, and what the photos are for. */
  async update(principal: Principal, sessionId: string, { placeId, purpose }: UpdateCaptureInput): Promise<CaptureView> {
    const parts = purpose === 'invoice' ? await this.pages.planFor(principal, sessionId) : [];
    await inHousehold(this.prisma, principal, async (tx, orgId) => {
      // The capture first, then the place: the order accepting takes them in.
      await lockSession(tx, sessionId);
      await this.recovery.failAbandonedCapture(tx, sessionId);
      if (placeId) await this.places.lockUsable(tx, placeId);
      if (placeId !== undefined) await tx.captureSession.update({ where: { id: sessionId }, data: { placeId } });
      if (purpose) await this.changePurpose(principal, tx, orgId, sessionId, purpose, placeId === undefined, parts);
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  /**
   * The person says the photos are for something else. What was already found for
   * that purpose is kept and shown again; else the photos are looked at.
   */
  private async changePurpose(
    principal: Principal,
    tx: Prisma.TransactionClient,
    orgId: string,
    sessionId: string,
    purpose: CapturePurpose,
    noPlaceNamed: boolean,
    parts: PartPlan[],
  ): Promise<void> {
    const session = await tx.captureSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { purpose: true, subject: true, status: true, placeResult: true, invoice: true, _count: { select: { proposals: true } } },
    });
    if (session.purpose === purpose) return;
    const saved = await tx.captureAccept.count({ where: { sessionId, undoneAt: null } });
    if (session.status === 'processing' || saved > 0) throw captureError('CAPTURE_STATE');
    // Lines of a document and things in a photo never mix: what was found is read afresh.
    if (purpose === 'invoice' || session.purpose === 'invoice') {
      const keepPlace = (session.invoice as { keepPlace?: boolean } | null)?.keepPlace;
      await tx.proposal.deleteMany({ where: { sessionId } });
      await tx.captureGroup.deleteMany({ where: { sessionId } });
      await tx.captureSession.update({
        where: { id: sessionId },
        data: { purpose, status: 'processing', failureCode: null, finishedAt: null, watchedAt: null, userId: principal.userId, ...(purpose === 'invoice' && !keepPlace ? { placeId: null } : {}) },
      });
      await startLooking(this.jobs, tx, orgId, sessionId, purpose, session.subject as CaptureSubject, await this.pages.withPhotos(tx, sessionId, parts));
      return;
    }
    const found = purpose === 'place' ? session.placeResult !== null : session._count.proposals > 0;
    // Where things were going is not what the photographed place is in (it may be
    // that very place). A capture already read as a place keeps its parent.
    if (purpose === 'place' && session.placeResult === null && noPlaceNamed) {
      await tx.captureSession.update({ where: { id: sessionId }, data: { placeId: null } });
    }
    await tx.captureSession.update({
      where: { id: sessionId },
      data: found
        ? { purpose, status: 'ready', failureCode: null }
        : { purpose, status: 'processing', failureCode: null, finishedAt: null, watchedAt: null, userId: principal.userId },
    });
    if (found) await settleSession(tx, sessionId);
    else await startLooking(this.jobs, tx, orgId, sessionId, purpose, session.subject as CaptureSubject);
  }

  /**
   * Looks again at what failed, or whose job is gone: the failed groups of an
   * items capture, whatever the others are doing, or a failed place.
   */
  async retry(principal: Principal, sessionId: string): Promise<CaptureView> {
    await inHousehold(this.prisma, principal, async (tx, orgId) => {
      await lockSession(tx, sessionId);
      await this.recovery.failAbandonedCapture(tx, sessionId);
      const { purpose, status } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true, status: true } });
      if (purpose !== 'place') {
        if (!(await queueGroups(this.jobs, tx, orgId, sessionId, { status: 'failed' }))) throw captureError('CAPTURE_STATE');
      } else {
        if (status !== 'failed') throw captureError('CAPTURE_STATE');
        await enqueuePlace(this.jobs, tx, orgId, sessionId);
      }
      await tx.captureSession.update({
        where: { id: sessionId },
        data: { status: 'processing', failureCode: null, finishedAt: null, watchedAt: null, userId: principal.userId },
      });
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  /** Stops waiting for what failed: its groups leave the open work, and a failed place is done. */
  async dismissFailed(principal: Principal, sessionId: string): Promise<CaptureView> {
    await inHousehold(this.prisma, principal, async (tx) => {
      await lockSession(tx, sessionId);
      await this.recovery.failAbandonedCapture(tx, sessionId);
      const { purpose } = await tx.captureSession.findUniqueOrThrow({ where: { id: sessionId }, select: { purpose: true } });
      if (purpose !== 'place') {
        if (!(await dropFailedGroups(tx, sessionId))) throw captureError('CAPTURE_STATE');
        await settleSession(tx, sessionId);
        return;
      }
      const { count } = await tx.captureSession.updateMany({
        where: { id: sessionId, status: 'failed' },
        data: { status: 'done', failureCode: null },
      });
      if (count === 0) throw captureError('CAPTURE_STATE');
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  /** Corrects values, or answers the question. What the person changed is remembered. */
  async updateProposal(principal: Principal, proposalId: string, patch: UpdateProposalInput): Promise<CaptureView> {
    const sessionId = await inHousehold(this.prisma, principal, async (tx, orgId) => {
      const row = await this.lockProposal(tx, proposalId);
      const { rematch, photoAnswer } = await this.correct(tx, orgId, principal, row, patch);
      if (rematch) await this.matching.run(tx, { id: row.id });
      if (photoAnswer) await this.photos.answer(tx, orgId, principal.userId, row.id, photoAnswer);
      return row.sessionId;
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  /** Which product the web found is meant, and which of its details are wanted. Stored with the proposal, added only with it. */
  async setWeb(principal: Principal, proposalId: string, { choice, picks }: ProposalWebInput): Promise<CaptureView> {
    const sessionId = await inHousehold(this.prisma, principal, async (tx) => {
      const row = await this.lockProposal(tx, proposalId);
      transition(row, 'edit');
      await tx.proposal.update({
        where: { id: row.id },
        data: {
          ...(choice !== undefined ? { webChoice: choice } : {}),
          ...(picks ? { webPicks: { ...(row.webPicks as Record<string, boolean>), ...picks } } : {}),
        },
      });
      return row.sessionId;
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  async reject(principal: Principal, proposalId: string): Promise<CaptureView> {
    const sessionId = await inHousehold(this.prisma, principal, async (tx) => {
      const row = await this.lockProposal(tx, proposalId);
      await this.refuse(tx, principal, row);
      await settleSession(tx, row.sessionId);
      return row.sessionId;
    });
    return this.reader.get(principal, sessionId);
  }

  /** One change to many proposals of one capture, by the rules of the single ones: all or nothing. */
  async bulk(principal: Principal, sessionId: string, { proposalIds, change }: BulkInput): Promise<CaptureView> {
    await inHousehold(this.prisma, principal, async (tx, orgId) => {
      await lockSession(tx, sessionId);
      const rows = await tx.proposal.findMany({ where: { id: { in: proposalIds }, sessionId }, orderBy: { position: 'asc' } });
      if (rows.length !== proposalIds.length) throw proposalNotFound();
      const rematch: string[] = [];
      for (const row of rows) {
        await naming(row.id, async () => {
          if ('reject' in change) await this.refuse(tx, principal, row);
          else if ((await this.correct(tx, orgId, principal, row, change)).rematch) rematch.push(row.id);
        });
      }
      if (rematch.length) await this.matching.run(tx, { id: { in: rematch } });
      await settleSession(tx, sessionId);
    }, undefined, LIMITS);
    return this.reader.get(principal, sessionId);
  }

  private async refuse(tx: Prisma.TransactionClient, principal: Principal, row: Proposal): Promise<void> {
    await tx.proposal.update({
      where: { id: row.id },
      data: { status: transition(row, 'reject'), labelReading: null, photoReading: null, decidedByUserId: principal.userId, decidedAt: new Date() },
    });
  }

  /**
   * Writes a person's values or answer on one proposal. The caller then matches
   * it again (`rematch`) and applies an answer about its photos (`photoAnswer`).
   */
  private async correct(
    tx: Prisma.TransactionClient,
    orgId: string,
    principal: Principal,
    row: Proposal,
    patch: UpdateProposalInput,
  ): Promise<{ rematch: boolean; photoAnswer?: string }> {
    const { answer: given, ...sent } = patch;
    // A question about the photos is not answered with values: `ProposalPhotosService` does it.
    const asked = row.question as Question | null;
    const aboutPhotos = given && asked && (asked.kind ?? 'choice') !== 'choice';
    if (aboutPhotos && !('optionId' in given && asked.options.some((option) => option.id === given.optionId))) {
      throw captureError('CAPTURE_UNKNOWN_ANSWER');
    }
    const answer = aboutPhotos ? undefined : given;
    let values: Omit<UpdateProposalInput, 'answer'> = sent;
    if (answer && 'optionId' in answer) {
      const option = (row.question as Question | null)?.options.find((candidate) => candidate.id === answer.optionId);
      if (!option) throw captureError('CAPTURE_UNKNOWN_ANSWER');
      values = { ...option.values, ...sent };
    } else if (answer && isMatchQuestion(row.question as Question | null) && values.productId === undefined) {
      // "Something else": none of the products offered.
      values = { ...sent, productId: null };
    }
    const status = transition(row, answer ? 'answer' : 'edit');
    if (values.placeId) await this.places.lockUsable(tx, values.placeId);
    if (values.productId) await lockActiveProduct(tx, values.productId);

    const current: Record<string, unknown> = {
      ...row,
      quantity: row.quantity.toNumber(),
      expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null,
    };
    const edited = new Set(row.editedFields);
    // A choice of "which product" counts even when it is what was suggested.
    for (const field of EDITABLE_FIELDS) {
      const value = values[field];
      if (value === undefined) continue;
      if (field === 'attributes') continue;
      if (field === 'productId' || !same(value, current[field])) edited.add(field);
    }

    let attributes: Attributes | undefined;
    const categoryId = values.categoryId === undefined ? row.categoryId : values.categoryId;
    if (values.attributes !== undefined) {
      attributes = productAttributes(categoryId, values.attributes).attributes;
    } else if (categoryId !== row.categoryId) {
      // Attributes of the old category that the new one does not know are dropped.
      const category = categoryId ? getCategory(categoryId) : undefined;
      const fits = category && attributesSchema(category).safeParse(row.attributes);
      attributes = fits?.success ? fits.data : {};
    }
    if (attributes) {
      const before = row.attributes as Attributes;
      for (const key of new Set([...Object.keys(before), ...Object.keys(attributes)])) {
        if (before[key] !== attributes[key]) edited.add(`attributes.${key}`);
      }
    }

    // A count given by a person is certain.
    const countIsCertain = row.countIsCertain || values.quantity !== undefined;
    const next =
      answer && row.question
        ? followUpQuestion(row.question as Question, {
            name: values.name ?? row.name,
            categoryId: categoryId ?? null,
            quantity: values.quantity ?? row.quantity.toNumber(),
            countIsCertain,
            confidence: row.confidence ?? 1,
            editedFields: [...edited],
          })
        : null;

    const { expiresOn, ...columns } = values;
    const after = await tx.proposal.update({
      where: { id: row.id },
      data: {
        ...columns,
        attributes,
        expiresOn: toDate(expiresOn),
        status: next ? transition({ id: row.id, status }, 'ask') : status,
        countIsCertain,
        question: answer ? (next ?? Prisma.DbNull) : undefined,
        editedFields: [...edited],
      },
    });
    // "It is different": what was offered is not offered for this thing again.
    if (values.productId === null) {
      const offered = ((row.match as Match | null)?.candidates ?? []).map((candidate) => candidate.productId);
      if (offered.length) await this.matching.reject(tx, orgId, principal.userId, offered, after, row);
    }
    return {
      rematch: Boolean(answer) || MATCHED_FIELDS.some((field) => values[field] !== undefined),
      photoAnswer: aboutPhotos && 'optionId' in given ? given.optionId : undefined,
    };
  }

  /**
   * One more photo of one proposal, often of its label: kept with the item and
   * read by a job, which corrects what the person has not.
   */
  async readLabel(principal: Principal, proposalId: string, { evidenceId }: LabelPhotoInput): Promise<CaptureView> {
    const file = (await this.evidence.describe(principal, [evidenceId])).get(evidenceId);
    if (!file) throw photoNotFound();
    if (!file.mimeType.startsWith('image/')) throw captureError('CAPTURE_NOT_A_PHOTO', { evidenceId });
    const sessionId = await inHousehold(this.prisma, principal, async (tx, orgId) => {
      const row = await this.lockProposal(tx, proposalId);
      transition(row, 'edit');
      const { sessionId } = row;
      let photo = await tx.capturePhoto.findFirst({ where: { sessionId, evidenceId }, select: { id: true } });
      if (!photo) {
        const { _max } = await tx.capturePhoto.aggregate({ where: { sessionId }, _max: { position: true } });
        photo = await tx.capturePhoto.create({
          data: { orgId, sessionId, evidenceId, position: (_max.position ?? 0) + 1, isLabel: true },
          select: { id: true },
        });
      }
      await this.photos.attach(tx, orgId, row.id, photo.id);
      await tx.proposal.update({ where: { id: row.id }, data: { labelPhotoId: photo.id, labelReading: 'reading' } });
      await enqueueLabel(this.jobs, tx, { orgId, sessionId, proposalId: row.id, photoId: photo.id, userId: principal.userId });
      // A reading on its way was sent the photos as they were, and will be dropped: read them all again.
      if (row.photoReading === 'reading') await enqueueReread(this.jobs, tx, { orgId, sessionId, proposalId: row.id, userId: principal.userId });
      return sessionId;
    });
    return this.reader.get(principal, sessionId);
  }

  /** The proposal as it is once its capture is locked. */
  private async lockProposal(tx: Prisma.TransactionClient, proposalId: string) {
    const find = () => tx.proposal.findUnique({ where: { id: proposalId } });
    const seen = await find();
    if (!seen) throw proposalNotFound();
    await lockSession(tx, seen.sessionId);
    const row = await find();
    if (!row) throw proposalNotFound();
    return row;
  }
}
