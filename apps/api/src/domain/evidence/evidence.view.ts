import type { Prisma } from '@prisma/client';

import type { Picture, Region } from '../picture-source';
import { PICTURE_SELECT } from './evidence.pictures';
import { LINK_TARGET_KEYS, type EvidenceKind } from './evidence.schemas';

export const LINK_SELECT = {
  id: true,
  productId: true,
  assetId: true,
  lotId: true,
  placeId: true,
  movementId: true,
  purchaseId: true,
  page: true,
  region: true,
  field: true,
  isMain: true,
} satisfies Prisma.EvidenceLinkSelect;

export const EVIDENCE_SELECT = {
  ...PICTURE_SELECT,
  kind: true,
  title: true,
  sizeBytes: true,
  takenOn: true,
  createdAt: true,
  storageObjectId: true,
  createdBy: { select: { id: true, displayName: true, providerDisplayName: true } },
  links: { select: LINK_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.EvidenceSelect;

export type EvidenceRow = Prisma.EvidenceGetPayload<{ select: typeof EVIDENCE_SELECT }>;
type LinkRow = Prisma.EvidenceLinkGetPayload<{ select: typeof LINK_SELECT }>;

export interface EvidenceLinkView {
  id: string;
  productId: string | null;
  assetId: string | null;
  lotId: string | null;
  placeId: string | null;
  movementId: string | null;
  purchaseId: string | null;
  page: number | null;
  region: Region | null;
  field: string | null;
  isMain: boolean;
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

export function linkView(row: LinkRow): EvidenceLinkView {
  return { ...row, region: row.region as Region | null };
}

export function evidenceView(row: EvidenceRow, picture: Picture | null): EvidenceView {
  return {
    id: row.id,
    kind: row.kind as EvidenceKind,
    title: row.title,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    takenOn: row.takenOn?.toISOString().slice(0, 10) ?? null,
    createdAt: row.createdAt,
    createdBy: row.createdBy && { id: row.createdBy.id, name: row.createdBy.displayName ?? row.createdBy.providerDisplayName },
    previewState: row.previewState as EvidenceView['previewState'],
    picture,
    links: row.links.map(linkView),
  };
}

/** The target columns of a link, the one that is set. */
export function targetOf(link: Partial<Record<(typeof LINK_TARGET_KEYS)[number], string | null>>) {
  const key = LINK_TARGET_KEYS.find((candidate) => link[candidate]);
  if (!key) throw new Error('A link has no target');
  return { key, id: link[key] as string };
}
