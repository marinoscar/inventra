// The history of what happened to things, as the API keeps it
// (`/api/movements`). The word "movement" is for the code; screens say history.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import type { PlaceRef } from './itemApi';

export type MovementKind = 'receive' | 'use' | 'move' | 'adjust' | 'dispose';

export interface MovementLine {
  lotId: string | null;
  assetId: string | null;
  productId: string;
  productName: string;
  delta: number;
  fromPlace: PlaceRef | null;
  toPlace: PlaceRef | null;
  balanceAfter: number;
}

export interface Movement {
  id: string;
  kind: MovementKind;
  /** The amount the entry is about, as the server counted it. */
  quantity: number;
  note: string | null;
  via: string;
  occurredAt: string;
  createdAt: string;
  actor: { id: string; name: string | null } | null;
  lines: MovementLine[];
  undoesId: string | null;
  undoneById: string | null;
  undoable: boolean;
}

export interface MovementPage {
  items: Movement[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/** What one history card is about. */
export type HistorySubject = { productId: string } | { assetId: string };

export const HISTORY_PAGE_SIZE = 10;

export function listMovements(api: PlatformApiClient, subject: HistorySubject, page = 1): Promise<MovementPage> {
  const query = new URLSearchParams({ ...subject, page: String(page), pageSize: String(HISTORY_PAGE_SIZE) });
  return api.get<MovementPage>(`/movements?${query.toString()}`);
}
