import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import { AVATAR_PURPOSE, AVATARS_KEY_PREFIX, UPLOADS_KEY_PREFIX } from '@marinoscar/platform-api/storage';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { evidenceError, evidenceNotFound, fileNotFound, linkNotFound } from './evidence.errors';
import { EVIDENCE_LINK_SECONDS, EVIDENCE_MAX_BYTES, EvidenceFiles, type StoredFile } from './evidence.files';
import { canBeMain, hasMain, itemTarget, lockItems, promoteMain, type ItemTarget } from './evidence.main';
import { LINK_TARGETS, LINK_TARGET_KEYS, type CreateEvidenceInput, type CreateLinkInput, type ListEvidenceQuery } from './evidence.schemas';
import {
  EVIDENCE_SELECT,
  LINK_SELECT,
  evidenceView,
  isDrawable,
  linkView,
  targetOf,
  type EvidenceLinkView,
  type EvidenceRow,
  type EvidenceView,
} from './evidence.view';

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
  private readonly logger = new Logger(EvidenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: EvidenceFiles,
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
    if (found.evidence) return { ...(await this.view(found.evidence)), duplicate: true };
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
          const { count } = await tx.storageObject.updateMany({ where: { id: objectId, uploadedById: userId, status: 'ready' }, data: { uploadedById: null } });
          if (count === 0) return null;
          return tx.evidence.create({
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
            },
            select: EVIDENCE_SELECT,
          });
        });
      } catch (error) {
        // Another request stored the same bytes first.
        if (prismaCode(error) !== 'P2002') throw error;
      }
    }
    if (created) return { ...(await this.view(created)), duplicate: false };

    const existing = await bySha();
    if (!existing) throw fileNotFound();
    if (existing.storageObjectId !== objectId) await this.files.remove({ objectId, orgId, userId });
    return { ...(await this.view(existing)), duplicate: true };
  }

  async list(principal: Principal, query: ListEvidenceQuery) {
    const { page, pageSize } = query;
    const key = LINK_TARGET_KEYS.find((candidate) => query[candidate]);
    const where: Prisma.EvidenceWhereInput = key ? { links: { some: { [key]: query[key] } } } : {};
    const { rows, total } = await this.run(householdOf(principal), async (tx) => ({
      rows: await tx.evidence.findMany({
        where,
        select: EVIDENCE_SELECT,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      total: await tx.evidence.count({ where }),
    }));
    const items = await Promise.all(rows.map((row) => this.view(row)));
    return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
  }

  async detail(principal: Principal, id: string): Promise<EvidenceView> {
    return this.view(await this.run(householdOf(principal), (tx) => this.find(tx, id)));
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
  async addLink(principal: Principal, evidenceId: string, input: CreateLinkInput): Promise<EvidenceLinkView> {
    const household = householdOf(principal);
    const { orgId } = household;
    const target = targetOf(input);
    const id = target.id.toLowerCase();
    const item = itemTarget(target);
    try {
      return await this.run(household, async (tx) => {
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
        if (same) return linkView(same);
        const isMain = item !== null && canBeMain(evidence) && !(await hasMain(tx, item));
        return linkView(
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
      });
    } catch (error) {
      if (prismaCode(error) === 'P2003') throw new NotFoundException(`${LINK_TARGETS[target.key]} not found`);
      throw error;
    }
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
   * Deletes a file and its bytes. While it supports anything, only when the
   * caller has seen what and confirms.
   */
  async remove(principal: Principal, id: string, confirm: boolean): Promise<void> {
    const household = householdOf(principal);
    const objectId = await this.run(household, async (tx) => {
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
      return evidence.storageObjectId;
    });
    await this.files.remove({ objectId, ...household });
  }

  private async find(tx: Prisma.TransactionClient, id: string): Promise<EvidenceRow> {
    const row = await tx.evidence.findUnique({ where: { id }, select: EVIDENCE_SELECT });
    if (!row) throw evidenceNotFound();
    return row;
  }

  /** Storage that cannot sign leaves a picture without an address; the record is still read. */
  private async view(row: EvidenceRow): Promise<EvidenceView> {
    let url: string | null = null;
    if (isDrawable(row.mimeType)) {
      try {
        url = await this.files.signedUrl(row.object as StoredFile);
      } catch (error) {
        this.logger.warn(`Could not sign evidence ${row.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return evidenceView(row, url);
  }
}

function sameRegion(stored: Prisma.JsonValue, given: CreateLinkInput['region']): boolean {
  const region = stored as CreateLinkInput['region'] | null;
  if (!region || !given) return !region && !given;
  return region.x === given.x && region.y === given.y && region.w === given.w && region.h === given.h;
}
