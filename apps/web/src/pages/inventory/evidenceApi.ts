// The evidence routes the item, place and evidence screens call. The API decides
// every rule; this file names the routes and shapes, and matches a file's links
// to the details shown.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import { altText, type Evidence, type EvidenceLink } from '../../pictures/api';
import type { Fact } from './itemApi';
import type { Proof } from './SourceBadge';

export interface EvidencePageData {
  items: Evidence[];
  total: number;
  page: number;
  totalPages: number;
}

export type TargetKey = 'productId' | 'assetId' | 'lotId' | 'placeId' | 'movementId' | 'purchaseId';
export interface Target {
  key: TargetKey;
  id: string;
}
const KEYS: TargetKey[] = ['productId', 'assetId', 'lotId', 'placeId', 'movementId', 'purchaseId'];

export function targetOf(link: Partial<Record<TargetKey, string | null>>): Target | null {
  const key = KEYS.find((candidate) => link[candidate]);
  return key ? { key, id: link[key] as string } : null;
}

export const listFiles = (api: PlatformApiClient, { key, id }: Target) =>
  api.get<EvidencePageData>(`/evidence?${key}=${encodeURIComponent(id)}&pageSize=100`);

export const listStored = (api: PlatformApiClient, page: number) => api.get<EvidencePageData>(`/evidence?page=${page}&pageSize=40`);

export const addLink = (api: PlatformApiClient, evidenceId: string, { key, id }: Target) =>
  api.post<EvidenceLink>(`/evidence/${encodeURIComponent(evidenceId)}/links`, { [key]: id });

export const removeLink = (api: PlatformApiClient, linkId: string) => api.delete(`/evidence/links/${encodeURIComponent(linkId)}`);

export const deleteFile = (api: PlatformApiClient, evidenceId: string, confirmed: boolean) =>
  api.delete(`/evidence/${encodeURIComponent(evidenceId)}${confirmed ? '?confirm=true' : ''}`);

/** A link to the original that works for a few minutes. Never stored. */
export const fileUrl = (api: PlatformApiClient, evidenceId: string) =>
  api.get<{ url: string; expiresAt: string }>(`/evidence/${encodeURIComponent(evidenceId)}/url`);

/** The files that prove one detail of one record. */
export function proofsFor(files: Evidence[], fact: Fact): Proof[] {
  const target = targetOf(fact);
  if (!target) return [];
  return files.flatMap((file) =>
    file.links
      .filter((link) => link.field === fact.field && link[target.key] === target.id)
      .map((link) => ({ evidenceId: file.id, linkId: link.id, title: altText(file), page: link.page ?? null })),
  );
}
