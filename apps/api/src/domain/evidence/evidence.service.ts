import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { AVATAR_PURPOSE, AVATARS_KEY_PREFIX, UPLOADS_KEY_PREFIX } from '@marinoscar/platform-api/storage';
import { JobsService } from '@marinoscar/platform-api/jobs';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { evidenceError, evidenceNotFound, fileNotFound, linkNotFound } from './evidence.errors';
import { EVIDENCE_LINK_SECONDS, EVIDENCE_MAX_BYTES, EVIDENCE_PREVIEW_JOB, EvidenceFiles, PDF_PAGE_MAX_BYTES, PDF_PAGE_MAX_SIDE, PDF_PAGE_MIME_TYPES, type StoredFile, type RemovePayload } from './evidence.files';
import { canBeMain, hasMain, itemTarget, lockItems, promoteMain, type ItemTarget } from './evidence.main';
import { applyFocus } from './evidence.focus';
import { EvidencePictures, isDrawable, previewIds, previewObjects } from './evidence.pictures';
import { EvidencePreviews } from './evidence.previews';
import { renderPicture, type Rendered } from './evidence.render';
import { sniffMimeType } from './evidence.sniff';
import { LINK_TARGETS, LINK_TARGET_KEYS, type CreateEvidenceInput, type CreateLinkInput, type ListEvidenceQuery } from './evidence.schemas';
import {
  EVIDENCE_SELECT,
  LINK_SELECT,
  evidenceView,
  linkView,
  targetOf,
  type EvidenceLinkView,
  type EvidenceRow,
  type EvidenceView,
} from './evidence.view';
import type { Picture, Region } from '../picture-source';

interface Household {
  orgId: string;
  userId: string;
}

const prismaCode = (error: unknown) => (error instanceof Prisma.PrismaClientKnownRequestError ? error.code : undefined);

/** The household is the signed-in person's active organization, never a request value. */
function householdOf(principal: Principal): Household {
  if (!principal.activeOrgId) throw new BadRequestException('Select an organization first');
  return { orgId: principal.activeOrgId, userId: principal.userId };
}

/**
 * A file that may become evidence: uploaded through the objects API, and not a
 * profile picture, which another record points at.
 */
function isOrdinaryUpload(object: { storageKey: string; metadata: Prisma.JsonValue }): boolean {
  const purpose = object.metadata && typeof object.metadata === 'object' && !Array.isArray(object.metadata) ? object.metadata.purpose : undefined;
  return object.storageKey.startsWith(UPLOADS_KEY_PREFIX) && !object.storageKey.startsWith(AVATARS_KEY_PREFIX) && purpose !== AVATAR_PURPOSE;
}

@Injectable()
export class EvidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly files: EvidenceFiles,
    private readonly pictures: EvidencePictures,
    private readonly jobs: JobsService,
    private readonly previews: EvidencePreviews,
  ) {}

  private run<T>({ orgId, userId }: Household, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.runInOrg(orgId, work, { userId });
  }

  /**
   * Makes an upload evidence of the household. The upload stops being the
   * uploader's: from then on only these routes reach it, and it stays when that
   * person leaves. The same bytes again answer with what is there.
   */
  async register(principal: Principal, input: CreateEvidenceInput): Promise<EvidenceView & { duplicate: boolean }> {
    const household = householdOf(principal);
    const { orgId, userId } = household;
    const objectId = input.storageObjectId.toLowerCase();
    const found = await this.run(household, async (tx) => {
      const evidence = await tx.evidence.findFirst({ where: { storageObjectId: objectId }, select: EVIDENCE_SELECT });
      if (evidence) return { evidence, object: null };
      return { evidence: null, object: await tx.storageObject.findUnique({ where: { id: objectId } }) };
    });
    // Sent twice: the file is already this household's evidence.
    if (found.evidence) return { ...(await this.view(household, found.evidence)), duplicate: true };
    const { object } = found;
    if (!object || object.uploadedById !== userId || !isOrdinaryUpload(object)) throw fileNotFound();
    if (object.status !== 'ready') throw evidenceError('EVIDENCE_NOT_READY');
    if (object.size > BigInt(EVIDENCE_MAX_BYTES)) throw evidenceError('EVIDENCE_TOO_LARGE');
    const { sha256, sizeBytes, mimeType } = await this.files.inspect(object);

    const bySha = () => this.run(household, (tx) => tx.evidence.findUnique({ where: { orgId_sha256: { orgId, sha256 } }, select: EVIDENCE_SELECT }));
    let created: EvidenceRow | null = null;
    if (!(await bySha())) {
      try {
        created = await this.run(household, async (tx) => {
          // Taken over only if it is still this person's.
          const { count } = await tx.storageObject.updateMany({
            where: { id: objectId, uploadedById: userId, status: 'ready' },
            data: { uploadedById: null, size: BigInt(sizeBytes) },
          });
          if (count === 0) return null;
          // Nothing here draws a PDF's pages: the browser may send page 1 (`setPdfPreview`).
          const preview = mimeType !== 'application/pdf';
          const evidence = await tx.evidence.create({
            data: {
              orgId,
              storageObjectId: objectId,
              sha256,
              kind: input.kind,
              mimeType,
              sizeBytes,
              title: input.title,
              takenOn: input.takenOn ? new Date(`${input.takenOn}T00:00:00Z`) : null,
              createdByUserId: userId,
              previewState: preview ? 'pending' : 'none',
            },
            select: EVIDENCE_SELECT,
          });
          if (preview) {
            // In the same transaction: a kept photo always has its job.
            await this.jobs.enqueueWithin(tx, {
              type: EVIDENCE_PREVIEW_JOB,
              reason: 'upload',
              subjectType: 'evidence',
              subjectId: evidence.id,
              payload: { evidenceId: evidence.id, orgId },
              orgId,
            });
          }
          return evidence;
        });
      } catch (error) {
        // Another request stored the same bytes first.
        if (prismaCode(error) !== 'P2002') throw error;
      }
    }
    if (created) return { ...(await this.view(household, created)), duplicate: false };

    const existing = await bySha();
    if (!existing) throw fileNotFound();
    if (existing.storageObjectId !== objectId) await this.files.remove({ objectId, orgId, userId });
    return { ...(await this.view(household, existing)), duplicate: true };
  }

  /**
   * Takes page 1 of a PDF as the browser drew it. It is untrusted: the caller's
   * own finished upload, really a picture, small, and only for a PDF that has no
   * preview. The upload itself is removed; the small versions made from it are
   * stored like any other.
   */
  async setPdfPreview(principal: Principal, id: string, storageObjectId: string): Promise<EvidenceView> {
    const household = householdOf(principal);
    const { orgId, userId } = household;
    const objectId = storageObjectId.toLowerCase();
    const { evidence, object } = await this.run(household, async (tx) => ({
      evidence: await this.find(tx, id),
      object: await tx.storageObject.findUnique({ where: { id: objectId } }),
    }));
    const wanted = () => evidenceError('EVIDENCE_PREVIEW_NOT_WANTED');
    if (evidence.mimeType !== 'application/pdf' || evidence.previewState !== 'none') throw wanted();
    if (!object || object.uploadedById !== userId || !isOrdinaryUpload(object)) throw fileNotFound();
    if (object.status !== 'ready') throw evidenceError('EVIDENCE_NOT_READY');
    const rendered = await this.renderPage(object);

    // Claimed, so that two requests never write the same files.
    const claim = await this.run(household, (tx) =>
      tx.evidence.updateMany({ where: { id: evidence.id, previewState: 'none' }, data: { previewState: 'pending' } }),
    );
    if (claim.count === 0) throw wanted();
    try {
      if (!(await this.previews.keep(orgId, evidence.id, rendered))) throw evidenceNotFound();
    } catch (error) {
      await this.run(household, (tx) => tx.evidence.updateMany({ where: { id: evidence.id }, data: { previewState: 'none' } }));
      throw error;
    }
    await this.files.remove({ objectId, orgId, userId });
    return this.view(household, await this.run(household, (tx) => this.find(tx, id)));
  }

  private async renderPage(object: StoredFile & { size: bigint }): Promise<Rendered> {
    const invalid = () => evidenceError('EVIDENCE_PREVIEW_INVALID');
    if (object.size > BigInt(PDF_PAGE_MAX_BYTES)) throw invalid();
    // The row's size is what the uploader said: the bytes are counted too.
    const bytes = await this.files.read(object);
    if (bytes.length > PDF_PAGE_MAX_BYTES || !PDF_PAGE_MIME_TYPES.includes(sniffMimeType(bytes) ?? '')) throw invalid();
    try {
      return await renderPicture(bytes, PDF_PAGE_MAX_SIDE);
    } catch {
      throw invalid();
    }
  }

  async list(principal: Principal, query: ListEvidenceQuery) {
    const { page, pageSize } = query;
    const key = LINK_TARGET_KEYS.find((candidate) => query[candidate]);
    const where: Prisma.EvidenceWhereInput = key ? { links: { some: { [key]: query[key] } } } : {};
    const household = householdOf(principal);
    const { rows, total } = await this.run(household, async (tx) => ({
      rows: await tx.evidence.findMany({
        where,
        select: EVIDENCE_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      total: await tx.evidence.count({ where }),
    }));
    const pictures = await this.pictures.of(household.orgId, rows);
    const items = rows.map((row) => evidenceView(row, pictures.get(row.id) ?? null));
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async detail(principal: Principal, id: string): Promise<EvidenceView> {
    const household = householdOf(principal);
    return this.view(household, await this.run(household, (tx) => this.find(tx, id)));
  }

  /**
   * Where the thing is in a photo, as a person framed it. `null` gives the
   * automatic frame back.
   */
  async setFocus(principal: Principal, id: string, focus: Region | null): Promise<EvidenceView> {
    const household = householdOf(principal);
    const row = await this.run(household, async (tx) => {
      const evidence = await this.find(tx, id);
      if (!isDrawable(evidence.mimeType) && evidence.previewState !== 'ready') throw evidenceError('EVIDENCE_NOT_A_PHOTO');
      if (focus) {
        await tx.evidence.update({ where: { id: evidence.id }, data: { focus: { ...focus }, focusSource: 'person' } });
      } else {
        const { autoFocus } = await tx.evidence.findUniqueOrThrow({ where: { id: evidence.id }, select: { autoFocus: true } });
        await tx.evidence.update({
          where: { id: evidence.id },
          data: { focus: autoFocus ?? Prisma.DbNull, focusSource: autoFocus ? 'auto' : null },
        });
      }
      return this.find(tx, id);
    });
    return this.view(household, row);
  }

  /**
   * Makes one of a record's photos its main picture. In one transaction, under
   * the record's lock, so there are never two.
   */
  async setMainPicture(principal: Principal, target: ItemTarget, evidenceId: string, outer?: Prisma.TransactionClient): Promise<void> {
    const household = householdOf(principal);
    const item = { key: target.key, id: target.id.toLowerCase() };
    const work = async (tx: Prisma.TransactionClient) => {
      const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM evidence WHERE id = ${evidenceId}::uuid FOR SHARE`;
      if (held.length === 0) throw evidenceNotFound();
      await lockItems(tx, household.orgId, [item]);
      const evidence = await this.find(tx, evidenceId);
      const links = evidence.links.filter((link) => link[item.key] === item.id);
      // Not this record's photo, or not this household's record.
      if (links.length === 0) throw linkNotFound();
      if (!canBeMain(evidence)) throw evidenceError('EVIDENCE_NOT_A_PHOTO');
      if (links.some((link) => link.isMain)) return;
      await tx.evidenceLink.updateMany({ where: { [item.key]: item.id, isMain: true }, data: { isMain: false } });
      await tx.evidenceLink.update({ where: { id: links[0]!.id }, data: { isMain: true } });
    };
    await (outer ? work(outer) : this.run(household, work));
  }

  /** A link to the original that works for a few minutes. */
  async url(principal: Principal, id: string): Promise<{ url: string; expiresAt: Date }> {
    const row = await this.run(householdOf(principal), (tx) => this.find(tx, id));
    const expiresAt = new Date(Date.now() + EVIDENCE_LINK_SECONDS * 1000);
    return { url: await this.files.signedUrl(row.object as StoredFile), expiresAt };
  }

  /**
   * Says what a file supports. The database refuses a target that is not the
   * household's. The same link twice is the same link.
   */
  async addLink(
    principal: Principal,
    evidenceId: string,
    input: CreateLinkInput,
    outer?: Prisma.TransactionClient,
  ): Promise<EvidenceLinkView> {
    return (await this.linkOnce(principal, evidenceId, input, outer)).link;
  }

  /** `addLink`, saying whether this call made the link, for a caller that may take it back. */
  async linkOnce(
    principal: Principal,
    evidenceId: string,
    input: CreateLinkInput,
    outer?: Prisma.TransactionClient,
  ): Promise<{ link: EvidenceLinkView; created: boolean }> {
    const household = householdOf(principal);
    const { orgId } = household;
    const target = targetOf(input);
    const id = target.id.toLowerCase();
    const item = itemTarget(target);
    try {
      const work = async (tx: Prisma.TransactionClient) => {
        // The file first, then the item: the order every command takes them in.
        const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM evidence WHERE id = ${evidenceId}::uuid FOR SHARE`;
        if (held.length === 0) throw evidenceNotFound();
        await lockItems(tx, orgId, item ? [item] : []);
        const evidence = await this.find(tx, evidenceId);
        const same = evidence.links.find(
          (link) =>
            link[target.key] === id &&
            link.page === (input.page ?? null) &&
            link.field === (input.field ?? null) &&
            sameRegion(link.region, input.region),
        );
        if (same) return { link: linkView(same), created: false };
        const isMain = item !== null && canBeMain(evidence) && !(await hasMain(tx, item));
        const link = linkView(
          await tx.evidenceLink.create({
            data: {
              orgId,
              evidenceId: evidence.id,
              [target.key]: id,
              page: input.page,
              region: input.region,
              field: input.field,
              isMain,
            },
            select: LINK_SELECT,
          }),
        );
        return { link, created: true };
      };
      return await (outer ? work(outer) : this.run(household, work));
    } catch (error) {
      if (prismaCode(error) === 'P2003') throw new NotFoundException(`${LINK_TARGETS[target.key]} not found`);
      throw error;
    }
  }

  /** For another context: the stored file behind each of these, those of the household only. */
  filesOf(tx: Prisma.TransactionClient, ids: readonly string[]) {
    return tx.evidence.findMany({ where: { id: { in: [...ids] } }, select: { id: true, storageObjectId: true, mimeType: true } });
  }

  /** For another context, in its transaction: a purchase one of these files supports. */
  async purchaseShownBy(tx: Prisma.TransactionClient, evidenceIds: readonly string[]): Promise<string | null> {
    const link = await tx.evidenceLink.findFirst({
      where: { evidenceId: { in: [...evidenceIds] }, purchaseId: { not: null } },
      select: { purchaseId: true },
      orderBy: { createdAt: 'asc' },
    });
    return link?.purchaseId ?? null;
  }

  /** For another context, in its transaction: these files are a shop's documents, never an item's picture. */
  async markInvoices(tx: Prisma.TransactionClient, ids: readonly string[]): Promise<void> {
    await tx.evidence.updateMany({ where: { id: { in: [...ids] } }, data: { kind: 'invoice' } });
  }

  /** For a job or command of another context that reads a PDF: the file as stored. */
  async pdfBytes(orgId: string, id: string): Promise<Buffer | null> {
    const row = await this.prisma.runInOrg(orgId, (tx) =>
      tx.evidence.findFirst({ where: { id, mimeType: 'application/pdf' }, select: { object: { select: { storageKey: true, storageProvider: true, bucket: true, mimeType: true } } } }),
    );
    return row ? this.files.read(row.object as StoredFile) : null;
  }

  /** For another context, in its transaction: the files that support these purchases. */
  async filesForPurchases(tx: Prisma.TransactionClient, purchaseIds: readonly string[]) {
    const links = await tx.evidenceLink.findMany({
      where: { purchaseId: { in: [...purchaseIds] } },
      select: { purchaseId: true, evidenceId: true, evidence: { select: { kind: true, title: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return links.map(({ purchaseId, evidenceId, evidence }) => ({ purchaseId: purchaseId!, evidenceId, ...evidence }));
  }

  /**
   * For another context: which of these are files of the household, with their
   * type and picture. An id that is not there has no entry.
   */
  async describe(principal: Principal, ids: readonly string[]): Promise<Map<string, { mimeType: string; picture: Picture | null }>> {
    const household = householdOf(principal);
    const rows = await this.run(household, (tx) => tx.evidence.findMany({ where: { id: { in: [...ids] } }, select: EVIDENCE_SELECT }));
    const pictures = await this.pictures.of(household.orgId, rows);
    return new Map(rows.map((row) => [row.id, { mimeType: row.mimeType, picture: pictures.get(row.id) ?? null }]));
  }

  /** For another context, in its transaction: the products and assets these files are already proof of. */
  itemsShownBy(tx: Prisma.TransactionClient, evidenceIds: readonly string[]) {
    return tx.evidenceLink.findMany({
      where: { evidenceId: { in: [...evidenceIds] }, OR: [{ productId: { not: null } }, { assetId: { not: null } }] },
      select: { evidenceId: true, productId: true, assetId: true, region: true },
    });
  }

  /** For another context, in its transaction: whether any proof was filed since then. */
  async linkedSince(tx: Prisma.TransactionClient, since: Date): Promise<boolean> {
    return (await tx.evidenceLink.count({ where: { createdAt: { gte: since } }, take: 1 })) > 0;
  }

  /**
   * For a job of another context that sends a photo to a model: the largest
   * small version (the right way up, no metadata), made from the original when
   * the preview job has not run yet. HEIC is decoded too. A file that cannot be
   * decoded is left out.
   */
  async forModel(orgId: string, ids: readonly string[]): Promise<Array<{ evidenceId: string; mimeType: string; bytes: Buffer }>> {
    const file = { storageKey: true, storageProvider: true, bucket: true, mimeType: true } as const;
    const found = await this.prisma.runInOrg(orgId, async (tx) => {
      const rows = await tx.evidence.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, previewState: true, previews: true, object: { select: file } },
      });
      const largest = rows.map((row) => (row.previewState === 'ready' ? previewObjects(row.previews)['1920'] : undefined));
      const stored = await tx.storageObject.findMany({
        where: { id: { in: largest.filter((id) => id !== undefined) } },
        select: { id: true, ...file },
      });
      return rows.map((row, index) => ({ row, preview: stored.find((object) => object.id === largest[index]) }));
    });

    const pictures: Array<{ evidenceId: string; mimeType: string; bytes: Buffer }> = [];
    // In the order asked for.
    for (const id of ids) {
      const match = found.find(({ row }) => row.id === id);
      if (!match) continue;
      if (match.preview) {
        pictures.push({ evidenceId: id, mimeType: 'image/webp', bytes: await this.files.read(match.preview as StoredFile) });
        continue;
      }
      const bytes = await this.files.read(match.row.object as StoredFile);
      let rendered: Rendered;
      try {
        rendered = await renderPicture(bytes);
      } catch {
        continue;
      }
      pictures.push({ evidenceId: id, mimeType: 'image/webp', bytes: rendered.files.at(-1)!.bytes });
    }
    return pictures;
  }

  /**
   * For another context that sends the caller's own finished upload to a model
   * without keeping it (search by picture): the right way up, no metadata.
   */
  async uploadForModel(principal: Principal, storageObjectId: string): Promise<{ mimeType: string; bytes: Buffer }> {
    const { object } = await this.ownUpload(principal, storageObjectId.toLowerCase());
    if (object.size > BigInt(EVIDENCE_MAX_BYTES)) throw evidenceError('EVIDENCE_TOO_LARGE');
    let rendered: Rendered;
    try {
      rendered = await renderPicture(await this.files.read(object as StoredFile));
    } catch {
      throw evidenceError('EVIDENCE_TYPE_NOT_ALLOWED');
    }
    return { mimeType: 'image/webp', bytes: rendered.files.at(-1)!.bytes };
  }

  /** Removes such an upload, unless it has been kept since (`register` takes it over). */
  async discardUpload({ objectId, orgId, userId }: RemovePayload): Promise<void> {
    const object = await this.prisma.runInOrg(orgId, (tx) => tx.storageObject.findUnique({ where: { id: objectId } }), { userId });
    if (object?.uploadedById === userId && isOrdinaryUpload(object)) await this.files.removeNow({ objectId, orgId, userId });
  }

  private async ownUpload(principal: Principal, objectId: string) {
    const household = householdOf(principal);
    const object = await this.run(household, (tx) => tx.storageObject.findUnique({ where: { id: objectId } }));
    if (!object || object.uploadedById !== household.userId || !isOrdinaryUpload(object)) throw fileNotFound();
    if (object.status !== 'ready') throw evidenceError('EVIDENCE_NOT_READY');
    return { household, object };
  }

  /** Where a model saw the things in a photo. Never over a person's own frame. */
  async frameByAi(orgId: string, evidenceId: string, region: Region): Promise<void> {
    await this.prisma.runInOrg(orgId, (tx) => applyFocus(tx, evidenceId, region, 'ai'));
  }

  async removeLink(principal: Principal, linkId: string): Promise<void> {
    const household = householdOf(principal);
    await this.run(household, async (tx) => {
      const find = () => tx.evidenceLink.findUnique({ where: { id: linkId }, select: LINK_SELECT });
      const before = await find();
      if (!before) throw linkNotFound();
      const item = itemTarget(targetOf(before));
      await lockItems(tx, household.orgId, item ? [item] : []);
      // Read again: it may have become the main picture while we waited.
      const link = await find();
      if (!link) throw linkNotFound();
      const { count } = await tx.evidenceLink.deleteMany({ where: { id: linkId } });
      if (count === 0) throw linkNotFound();
      if (item && link.isMain) await promoteMain(tx, item);
    });
  }

  /**
   * For another context, in its transaction: takes back links it made. One that
   * is already gone is nothing to do. The files stay.
   */
  async removeLinks(principal: Principal, linkIds: readonly string[], tx: Prisma.TransactionClient): Promise<void> {
    if (linkIds.length === 0) return;
    const { orgId } = householdOf(principal);
    const find = () => tx.evidenceLink.findMany({ where: { id: { in: [...linkIds] } }, select: LINK_SELECT });
    const items = (await find()).flatMap((link) => itemTarget(targetOf(link)) ?? []);
    await lockItems(tx, orgId, items);
    // Read again: one may have become the main picture while we waited.
    const links = await find();
    await tx.evidenceLink.deleteMany({ where: { id: { in: links.map((link) => link.id) } } });
    for (const link of links) {
      const item = link.isMain ? itemTarget(targetOf(link)) : null;
      if (item) await promoteMain(tx, item);
    }
  }

  /**
   * Deletes a file, its small versions and their bytes. While it supports anything, only when the
   * caller has seen what and confirms.
   */
  async remove(principal: Principal, id: string, confirm: boolean): Promise<void> {
    const household = householdOf(principal);
    const objectIds = await this.run(household, async (tx) => {
      // No link can be added while this decides.
      const held = await tx.$queryRaw<unknown[]>`SELECT 1 FROM evidence WHERE id = ${id}::uuid FOR UPDATE`;
      if (held.length === 0) throw evidenceNotFound();
      const before = await this.find(tx, id);
      const items = before.links.map((link) => itemTarget(targetOf(link))).filter((item): item is ItemTarget => item !== null);
      await lockItems(tx, household.orgId, items);
      const evidence = await this.find(tx, id);
      if (evidence.links.length > 0 && !confirm) {
        throw evidenceError('EVIDENCE_IN_USE', {
          links: evidence.links.map(linkView),
          // The facts among them: which field of which record loses its proof.
          facts: evidence.links.flatMap((link) => {
            const target = targetOf(link);
            return link.field ? [{ field: link.field, [target.key]: target.id }] : [];
          }),
        });
      }
      await tx.evidence.delete({ where: { id: evidence.id } });
      for (const link of evidence.links) {
        const item = link.isMain ? itemTarget(targetOf(link)) : null;
        if (item) await promoteMain(tx, item);
      }
      // Read under the row lock, which the preview job also takes.
      return [evidence.storageObjectId, ...previewIds(evidence.previews)];
    });
    for (const objectId of objectIds) await this.files.remove({ objectId, ...household });
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<EvidenceRow> {
    const row = await tx.evidence.findUnique({ where: { id }, select: EVIDENCE_SELECT });
    if (!row) throw evidenceNotFound();
    return row;
  }

  private async view({ orgId }: Household, row: EvidenceRow): Promise<EvidenceView> {
    const pictures = await this.pictures.of(orgId, [row]);
    return evidenceView(row, pictures.get(row.id) ?? null);
  }
}

function sameRegion(stored: Prisma.JsonValue, given: CreateLinkInput['region']): boolean {
  const region = stored as CreateLinkInput['region'] | null;
  if (!region || !given) return !region && !given;
  return region.x === given.x && region.y === given.y && region.w === given.w && region.h === given.h;
}
