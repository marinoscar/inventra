import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Principal } from '@marinoscar/platform-api/core';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { PictureRegistry, type Picture, type PictureSource, type PictureTarget, type Region } from '../picture-source';
import { EvidenceFiles, type StoredFile } from './evidence.files';
import { PREVIEW_SIZES } from './evidence.render';

const FILE_SELECT = { storageKey: true, storageProvider: true, bucket: true, mimeType: true } satisfies Prisma.StorageObjectSelect;

export const PICTURE_SELECT = {
  id: true,
  mimeType: true,
  width: true,
  height: true,
  color: true,
  backdrop: true,
  focus: true,
  previewState: true,
  previews: true,
  object: { select: FILE_SELECT },
} satisfies Prisma.EvidenceSelect;

export type PictureRow = Prisma.EvidenceGetPayload<{ select: typeof PICTURE_SELECT }>;

const DRAWABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const isDrawable = (mimeType: string) => DRAWABLE.has(mimeType);

/** The `previews` column: which storage object holds each size. */
export type PreviewObjects = Partial<Record<`${(typeof PREVIEW_SIZES)[number]}`, string>>;
export const previewObjects = (previews: Prisma.JsonValue): PreviewObjects => (previews as PreviewObjects | null) ?? {};
export const previewIds = (previews: Prisma.JsonValue): string[] => [...new Set(Object.values(previewObjects(previews)))];

/**
 * Evidence as pictures: signs the links of any number of them with one read of
 * the store's rows, and answers the other contexts' `picture` (`PictureRegistry`).
 */
@Injectable()
export class EvidencePictures implements PictureSource, OnModuleInit {
  private readonly logger = new Logger(EvidencePictures.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: EvidenceFiles,
    private readonly registry: PictureRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async mains(principal: Principal, records: readonly (readonly PictureTarget[])[]): Promise<(Picture | null)[]> {
    const none = () => records.map(() => null);
    const { activeOrgId: orgId, userId } = principal;
    if (!orgId || !principal.permissions.includes('inventory:read')) return none();
    const targets = records.flat();
    if (targets.length === 0) return none();
    const ids = new Map<PictureTarget['key'], string[]>();
    for (const { key, id } of targets) ids.set(key, [...(ids.get(key) ?? []), id]);

    const links = await this.prisma.runInOrg(
      orgId,
      (tx) =>
        tx.evidenceLink.findMany({
          where: { isMain: true, OR: [...ids].map(([key, list]) => ({ [key]: { in: [...new Set(list)] } })) },
          select: { productId: true, assetId: true, lotId: true, placeId: true, evidence: { select: PICTURE_SELECT } },
        }),
      { userId },
    );
    const mains = new Map<string, PictureRow>();
    for (const link of links) {
      for (const key of ids.keys()) if (link[key]) mains.set(`${key}:${link[key]}`, link.evidence);
    }
    const chosen = records.map((record) => record.map(({ key, id }) => mains.get(`${key}:${id}`)).find(Boolean) ?? null);
    const pictures = await this.of(orgId, chosen.filter((row) => row !== null));
    return chosen.map((row) => (row && pictures.get(row.id)) ?? null);
  }

  /**
   * The picture of each file that has one: its small versions, or until they are
   * made the original where a browser can draw it. Storage that cannot sign
   * leaves a picture without addresses; the record is still read.
   */
  async of(orgId: string, rows: readonly PictureRow[]): Promise<Map<string, Picture>> {
    const wanted = rows.flatMap((row) => (row.previewState === 'ready' ? previewIds(row.previews) : []));
    const stored = wanted.length
      ? await this.prisma.runInOrg(orgId, (tx) => tx.storageObject.findMany({ where: { id: { in: wanted } }, select: { id: true, ...FILE_SELECT } }))
      : [];
    const byId = new Map<string, StoredFile>(stored.map((object) => [object.id, object]));
    const signed = new Map<string, Promise<string | null>>();
    const sign = (file: StoredFile | undefined) => {
      if (!file) return Promise.resolve(null);
      let url = signed.get(file.storageKey);
      if (!url) {
        url = this.files.signedUrl(file).catch((error: unknown) => {
          this.logger.warn(`Could not sign a picture: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        });
        signed.set(file.storageKey, url);
      }
      return url;
    };

    const pictures = await Promise.all(
      rows.map(async (row) => {
        const ready = row.previewState === 'ready';
        if (!ready && !isDrawable(row.mimeType)) return null;
        const objects = ready ? previewObjects(row.previews) : {};
        const [small, medium, large] = await Promise.all(PREVIEW_SIZES.map((size) => sign(byId.get(objects[`${size}`] ?? ''))));
        const urls = { '320': small!, '960': medium!, '1920': ready ? large! : await sign(row.object as StoredFile) };
        const picture: Picture = {
          evidenceId: row.id,
          width: row.width,
          height: row.height,
          color: row.color,
          backdrop: row.backdrop as Picture['backdrop'],
          focus: row.focus as Region | null,
          urls,
        };
        return [row.id, picture] as const;
      }),
    );
    return new Map(pictures.filter((entry) => entry !== null));
  }
}
