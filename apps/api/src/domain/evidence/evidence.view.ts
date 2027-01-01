import type { Prisma } from '@prisma/client';

import { LINK_TARGET_KEYS, type EvidenceKind } from './evidence.schemas';

export const LINK_SELECT = {
  id: true,
  productId: true,
  assetId: true,
  lotId: true,
  placeId: true,
  movementId: true,
  page: true,
  region: true,
  field: true,
  isMain: true,
} satisfies Prisma.EvidenceLinkSelect;

export const EVIDENCE_SELECT = {
  id: true,
  kind: true,
  title: true,
  mimeType: true,
  sizeBytes: true,
  takenOn: true,
  createdAt: true,
  storageObjectId: true,
  createdBy: { select: { id: true, displayName: true, providerDisplayName: true } },
  object: { select: { storageKey: true, storageProvider: true, bucket: true, mimeType: true } },
  links: { select: LINK_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.EvidenceSelect;

export type EvidenceRow = Prisma.EvidenceGetPayload<{ select: typeof EVIDENCE_SELECT }>;
type LinkRow = Prisma.EvidenceLinkGetPayload<{ select: typeof LINK_SELECT }>;

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EvidenceLinkView {
  id: string;
  productId: string | null;
  assetId: string | null;
  lotId: string | null;
  placeId: string | null;
  movementId: string | null;
  page: number | null;
  region: Region | null;
  field: string | null;
  isMain: boolean;
}

/**
 * How a picture is shown. Sizes, colour and framing arrive with the previews
 * (#66); until then the one address is the original, and only for images a
 * browser can draw.
 */
export interface Picture {
  evidenceId: string;
  width: number | null;
  height: number | null;
  color: string | null;
  backdrop: 'photo' | 'white' | null;
  focus: Region | null;
  urls: { '320': string | null; '960': string | null; '1920': string | null };
}

export interface EvidenceView {
  id: string;
  kind: EvidenceKind;
  title: string | null;
  mimeType: string;
  sizeBytes: number;
  takenOn: string | null;
  createdAt: Date;
  createdBy: { id: string; name: string | null } | null;
  previewState: 'pending' | 'ready' | 'failed' | 'none';
  picture: Picture | null;
  links: EvidenceLinkView[];
}

const DRAWABLE = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const isDrawable = (mimeType: string) => DRAWABLE.has(mimeType);

export function linkView(row: LinkRow): EvidenceLinkView {
  return { ...row, region: row.region as Region | null };
}

export function evidenceView(row: EvidenceRow, originalUrl: string | null): EvidenceView {
  return {
    id: row.id,
    kind: row.kind as EvidenceKind,
    title: row.title,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    takenOn: row.takenOn?.toISOString().slice(0, 10) ?? null,
    createdAt: row.createdAt,
    createdBy: row.createdBy && { id: row.createdBy.id, name: row.createdBy.displayName ?? row.createdBy.providerDisplayName },
    previewState: 'none',
    picture: isDrawable(row.mimeType)
      ? {
          evidenceId: row.id,
          width: null,
          height: null,
          color: null,
          backdrop: null,
          focus: null,
          urls: { '320': null, '960': null, '1920': originalUrl },
        }
      : null,
    links: row.links.map(linkView),
  };
}

/** The target columns of a link, the one that is set. */
export function targetOf(link: Partial<Record<(typeof LINK_TARGET_KEYS)[number], string | null>>) {
  const key = LINK_TARGET_KEYS.find((candidate) => link[candidate]);
  if (!key) throw new Error('A link has no target');
  return { key, id: link[key] as string };
}
