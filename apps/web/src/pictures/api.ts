// The evidence routes this screen calls, and the shapes they answer with.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { Rect } from './framing';

export type EvidenceKind = 'photo' | 'invoice' | 'manual' | 'warranty' | 'other';

/** The contract's `Picture`: what `<Picture>` needs to draw one. */
export interface PictureData {
  evidenceId: string;
  width: number | null;
  height: number | null;
  /** `#rrggbb`, holds the space while loading. */
  color: string | null;
  backdrop: 'photo' | 'white' | null;
  focus: Rect | null;
  urls: { '320': string | null; '960': string | null; '1920': string | null };
}

export interface EvidenceLink {
  id: string;
  productId: string | null;
  assetId: string | null;
  placeId: string | null;
  lotId?: string | null;
  movementId?: string | null;
  purchaseId?: string | null;
  /** The page of a document, from 1, and the part of it, as fractions of the page. */
  page?: number | null;
  region?: Rect | null;
  /** The detail of the record this link proves. */
  field?: string | null;
  isMain: boolean;
}

export interface Evidence {
  id: string;
  kind: EvidenceKind;
  title: string | null;
  mimeType: string;
  createdAt: string;
  /** `pending` while the API makes the small versions. */
  previewState?: 'pending' | 'ready' | 'failed' | 'none';
  createdBy?: { id: string; name: string | null } | null;
  takenOn?: string | null;
  picture: PictureData | null;
  links: EvidenceLink[];
}

/** What a main picture belongs to. */
export interface Subject {
  type: 'product' | 'asset' | 'place';
  id: string;
}

export const getEvidence = (api: PlatformApiClient, id: string) => api.get<Evidence>(`/evidence/${encodeURIComponent(id)}`);

export const listEvidence = async (api: PlatformApiClient, { type, id }: Subject): Promise<Evidence[]> =>
  (await api.get<{ items: Evidence[] }>(`/evidence?${type}Id=${encodeURIComponent(id)}&pageSize=100`)).items;

export const setMainPicture = (api: PlatformApiClient, { type, id }: Subject, evidenceId: string) =>
  api.put(`/inventory/${type}s/${encodeURIComponent(id)}/main-picture`, { evidenceId });

export const saveFocus = (api: PlatformApiClient, evidenceId: string, focus: Rect | null) =>
  api.patch<Evidence>(`/evidence/${encodeURIComponent(evidenceId)}/focus`, { focus });

const KINDS: Record<EvidenceKind, string> = { photo: 'Photo', invoice: 'Invoice', manual: 'Manual', warranty: 'Warranty', other: 'File' };

export const isDocument = (evidence: Pick<Evidence, 'kind' | 'mimeType'>) =>
  evidence.mimeType === 'application/pdf' || ['invoice', 'manual', 'warranty'].includes(evidence.kind);

export const kindLabel = (evidence: Pick<Evidence, 'kind'>) => KINDS[evidence.kind];

export function addedLabel(createdAt: string): string {
  const date = new Date(createdAt);
  if (date.toDateString() === new Date().toDateString()) return 'today';
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year });
}

/** The text alternative: the title, or the kind and the date. */
export const altText = (evidence: Evidence) => evidence.title ?? `${kindLabel(evidence)}, added ${addedLabel(evidence.createdAt)}`;
