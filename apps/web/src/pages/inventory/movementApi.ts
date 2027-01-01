// The history of what happened to things, as the API keeps it
// (`/api/movements`). The word "movement" is for the code; screens say history.
import { isPlatformApiError, type PlatformApiClient } from '@marinoscar/platform-web/core';

import type { Lot, PlaceRef } from './itemApi';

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

/** What every change answers with: the entry it wrote, and the server's balances after it. */
export interface MovementResult {
  movement: Movement;
  /** Every lot the change touched, used-up ones included. */
  lots: Array<Lot & { productId: string }>;
  /** The product's stock after it; null when no single product is concerned. */
  total: number | null;
}

/** A new idempotency key. `randomUUID` only exists on https and localhost, and a home server may be neither. */
export const newKey = (): string =>
  globalThis.crypto.randomUUID?.() ??
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** One change. The same key sent again records nothing new. */
export const postMovement = (api: PlatformApiClient, path: string, body: object, key: string) =>
  api.post<MovementResult>(`/movements/${path}`, body, { headers: { 'Idempotency-Key': key } });

// An empty object, not no body: a retry after a token refresh says the body is
// JSON, and the server refuses an empty one.
export const undoMovement = (api: PlatformApiClient, id: string, key: string) =>
  postMovement(api, `${encodeURIComponent(id)}/undo`, {}, key);

/** Why an undo was refused, in words. */
export function undoRefusal(error: unknown): string {
  if (!isPlatformApiError(error)) return 'Could not reach the server. Try again.';
  if (error.code === 'ALREADY_UNDONE') return 'This was already undone.';
  if (error.code === 'UNDO_IS_FINAL') return 'An undo cannot be undone. Do the action again instead.';
  // `UNDO_NOT_POSSIBLE` says in its message what happened since.
  return error.message;
}
