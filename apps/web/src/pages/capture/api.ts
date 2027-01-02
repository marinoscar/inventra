// The capture routes (`/api/captures`, `/api/proposals`) and what they answer
// with. The API decides every rule; this file only names the routes and shapes.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';
import type { Attributes } from '@app/shared';

import type { PictureData } from '../../pictures/api';
import type { Rect } from '../../pictures/framing';
import type { PlaceRef } from '../inventory/itemApi';
import type { PlaceKind } from '../properties/api';
import type { WebFound } from './WebDetails';

export type CaptureStatus = 'processing' | 'ready' | 'done' | 'failed';
export type ProposalStatus = 'ready' | 'needs_answer' | 'accepted' | 'rejected';
export type TrackAs = 'stock' | 'asset';
export type CapturePurpose = 'items' | 'place' | 'invoice';
/** Whether every photo shows the same item, or the photos show several. */
export type CaptureSubject = 'one' | 'several';

/** What was seen of a place, and where it would go. All of it a suggestion. */
export interface PlaceSuggestion {
  names: Array<{ name: string; existing: PlaceRef | null }>;
  kind: PlaceKind;
  description: string | null;
  extraDetails: ExtraDetail[];
  insideOf: string | null;
  inside: { propertyId: string; propertyName: string; parentId: string | null; path: string[] } | null;
  /** Numbered on the first photo in this order, from 1. */
  storageSpots: Array<{ name: string; kind: PlaceKind; box: Rect | null }>;
}

export interface AcceptPlaceInput {
  existingPlaceId?: string;
  propertyId?: string;
  parentId?: string | null;
  name?: string;
  kind?: PlaceKind;
  description?: string | null;
  extraDetails?: ExtraDetail[];
  spots: Array<{ name: string; kind: PlaceKind }>;
  createAnyway?: boolean;
}

export interface AcceptedPlace {
  placeId: string;
  /** False: the photo was added to a place that was there. */
  createdPlace: boolean;
  spots: Array<{ placeId: string; name: string; created: boolean }>;
}

export interface Question {
  /** `choice` is the only kind that takes "Something else" or a photo of the label. */
  kind: 'choice' | 'same_thing' | 'stray_photo' | 'no_photos';
  /** The photo a `stray_photo` question is about. */
  photoId?: string | null;
  text: string;
  detail: string | null;
  options: Array<{ id: string; label: string }>;
}

export interface Match {
  outcome: 'match' | 'likely' | 'possible' | 'none';
  rule: 'barcode' | 'model' | 'attributes' | 'name' | null;
  reason: string | null;
  candidates: Array<{ productId: string; name: string; reason: string | null }>;
}

export interface ExtraDetail {
  label: string;
  value: string;
}

/**
 * The product is already recorded in the capture's place, or inside it. The
 * server works it out on every read; it is never a stored decision.
 */
export interface AlreadyHere {
  productId: string;
  productName: string;
  /** How many are there, places inside included. */
  held: number;
  /** Something counted, so a different number can be set or added. */
  counted: boolean;
  /** How many the photos show: for something counted, over every thing of the capture that is this one. */
  seen: number;
  /** How many of those are not decided yet: what "Add more" adds. */
  toAdd: number;
  /** Why the number is not settled yet. */
  blocked: 'looking' | 'question' | null;
  /** The place looked in: things of one product and scope are one number. */
  scopePlaceId: string;
}

/** What the person says about one that is already here. */
export interface BoughtBefore {
  waiting: number;
  move: number;
  add: number;
  purchases: Array<{ purchaseId: string | null; seller: string | null; purchasedOn: string | null; quantity: number }>;
}

export type BoughtAction = 'bought_here' | 'bought_more';

export type HereAction = 'keep_photos' | 'another' | 'set_count' | 'add_more' | 'leave';

/** A line of a receipt or order: what was printed, its total, and how many was worked out. */
export interface DocumentLine {
  photoId: string;
  page: number;
  box: Rect | null;
  text: string;
  kind: 'item' | 'service' | 'gift_card';
  amount: number | null;
  unit: string | null;
  reason: string | null;
  warrantyUntil: string | null;
  /** The fields that are only likely. */
  likely: string[];
  same: boolean | null;
}

export interface DocumentHeader {
  seller: string | null;
  orderNumber: string | null;
  invoiceNumber: string | null;
  purchasedOn: string | null;
  currency: string | null;
  total: number | null;
  returnBy: string | null;
}

export interface DocumentInfo extends DocumentHeader {
  /** The header fields a person changed. */
  edited: string[];
  sources: Array<{ field: string; photoId: string; page: number; box: Rect | null }>;
  extras: Array<{ kind: 'shipping' | 'tax' | 'discount'; label: string; amount: number }>;
  sum: number;
  /** What the total says beyond the lines, tax and shipping; null when it adds up. */
  difference: number | null;
  dateInFuture: boolean;
  purchaseId: string | null;
  /** The purchase this document is already recorded as. */
  recorded: { purchaseId: string; lines: string[] } | null;
  /** By product id: the one the household already has. */
  owned: Record<string, { assetId: string; place: string | null }>;
}

export interface Proposal {
  line?: DocumentLine | null;
  id: string;
  sessionId: string;
  photoId: string | null;
  box: Rect | null;
  /** Every photo of the item, the main one first. */
  photos: Array<{ photoId: string; box: Rect | null }>;
  /** Which photo a value was read from: `name`, `brand`, `model`, `expiresOn`, `attr:<key>` or `extra:<label>`. */
  sources: Array<{ field: string; photoId: string }>;
  /** The item is being read again after its photos changed, or could not be. */
  photoReading: 'reading' | 'failed' | null;
  position: number;
  status: ProposalStatus;
  name: string;
  description: string | null;
  looks: string | null;
  usedFor: string | null;
  alsoCalled: string[];
  labelText: string | null;
  brand: string | null;
  model: string | null;
  categoryId: string | null;
  attributes: Attributes;
  extraDetails: ExtraDetail[];
  quantity: number;
  countIsCertain: boolean;
  trackAs: TrackAs;
  placeId: string | null;
  place: PlaceRef | null;
  expiresOn: string | null;
  match: Match | null;
  productId: string | null;
  product: { id: string; name: string; held: number; archived: boolean } | null;
  alreadyHere: AlreadyHere | null;
  /** How many of the same product are outside this place; 0 if none. */
  heldElsewhere: number;
  /** Some of it has no place yet: asked before it is added. */
  boughtBefore?: BoughtBefore | null;
  question: Question | null;
  /** What the web says about it; null: not looked up. */
  web?: WebFound | null;
  /** A photo of the label is being read, or could not be. */
  labelReading: 'reading' | 'failed' | null;
  editedFields: string[];
  accepted: { acceptId: string; productId: string; assetIds: string[] } | null;
  decidedBy: { id: string; name: string | null } | null;
}

export interface CapturePhoto {
  id: string;
  evidenceId: string;
  position: number;
  picture: PictureData | null;
  /** Added to one item after the capture began, often of its label; kept with it like the others. */
  isLabel?: boolean;
}

export type GroupStatus = 'waiting' | 'working' | 'done' | 'failed';

/** A few photos read together. A failed one never loses what the others found. */
export interface CaptureGroup {
  id: string;
  position: number;
  status: GroupStatus;
  failureCode: string | null;
  photoIds: string[];
}

/** How far the reading of the photos is. */
export interface CaptureProgress {
  donePhotos: number;
  totalPhotos: number;
  found: number;
}

export interface Capture {
  invoice?: DocumentInfo | null;
  id: string;
  purpose: CapturePurpose;
  subject: CaptureSubject;
  suggestedPurpose: CapturePurpose | null;
  placeSuggestion: PlaceSuggestion | null;
  status: CaptureStatus;
  failureCode: string | null;
  placeId: string | null;
  place: PlaceRef | null;
  createdAt: string;
  photos: CapturePhoto[];
  proposals: Proposal[];
  /** `action`: an answer to "already here"; null: an add. */
  accepts: Array<{ id: string; action: HereAction | BoughtAction | null; quantity: number | null; proposalIds: string[]; placeId: string | null; createdAt: string; undoneAt: string | null }>;
  groups: CaptureGroup[];
  progress: CaptureProgress;
  /** Things seen beyond what one capture holds. */
  notShown: number;
}

export type ReviewSection = 'ready' | 'working' | 'needs_hand';

/** One batch on "To review". */
export interface ReviewBatch {
  id: string;
  section: ReviewSection;
  purpose: CapturePurpose;
  subject: CaptureSubject;
  createdAt: string;
  place: PlaceRef | null;
  photoCount: number;
  cover: PictureData | null;
  /** The first thing's name. */
  title: string | null;
  /** `ready` does not count what is already here; `open` does. */
  counts: { total: number; open: number; ready: number; questions: number; accepted: number; alreadyHere: number };
  progress: CaptureProgress;
  failed: { photos: number; code: string | null } | null;
  /** No group of it has been started. */
  waiting: boolean;
}

export interface ReviewPageData {
  items: ReviewBatch[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  readyCount: number;
}

/** The same change to many proposals at once. All or nothing. */
export type BulkChange = { placeId: string | null } | { categoryId: string | null } | { reject: true };

/** What `PATCH /proposals/:id` takes: any value, and the answer to its question. */
export interface ProposalPatch {
  name?: string;
  description?: string | null;
  looks?: string | null;
  usedFor?: string | null;
  alsoCalled?: string[];
  labelText?: string | null;
  brand?: string | null;
  model?: string | null;
  categoryId?: string | null;
  attributes?: Attributes;
  extraDetails?: ExtraDetail[];
  quantity?: number;
  trackAs?: TrackAs;
  placeId?: string | null;
  expiresOn?: string | null;
  productId?: string | null;
  answer?: { optionId: string } | { other: true };
}

const path = (id: string) => `/captures/${encodeURIComponent(id)}`;

/**
 * A photo added to one item is one of its photos, so it is shown, numbered and
 * moved like the others. A place has no items: one left from before is not its.
 */
const shown = (capture: Capture): Capture =>
  capture.purpose === 'place' ? { ...capture, photos: capture.photos.filter((photo) => !photo.isLabel) } : capture;

export const createCapture = (
  api: PlatformApiClient,
  input: { evidenceIds: string[]; placeId?: string; purpose?: CapturePurpose; subject?: CaptureSubject; placeFromHere?: boolean; lookUp?: boolean },
) =>
  api.post<Capture>('/captures', input).then(shown);
/** What still waits for the person, one entry per batch; the API decides which those are. */
export const listToReview = (api: PlatformApiClient, page = 1, pageSize = 20, placeId?: string) =>
  api.get<ReviewPageData>(`/captures/to-review?page=${page}&pageSize=${pageSize}${placeId ? `&placeId=${encodeURIComponent(placeId)}` : ''}`);
/** One more photo of an item, often of its label: kept with it and read. `labelReading` says how it goes. */
export const readLabelPhoto = (api: PlatformApiClient, id: string, evidenceId: string) =>
  api.post<Capture>(`/proposals/${encodeURIComponent(id)}/label-photo`, { evidenceId }).then(shown);
export const getCapture = (api: PlatformApiClient, id: string) => api.get<Capture>(path(id)).then(shown);
export const setCapturePlace = (api: PlatformApiClient, id: string, placeId: string | null) => api.patch<Capture>(path(id), { placeId }).then(shown);
export const setCapturePurpose = (api: PlatformApiClient, id: string, purpose: CapturePurpose) => api.patch<Capture>(path(id), { purpose }).then(shown);
export const acceptPlace = (api: PlatformApiClient, id: string, input: AcceptPlaceInput, key: string) =>
  api
    .post<{ accept: AcceptedPlace & { id: string }; capture: Capture }>(`${path(id)}/accept-place`, input, { headers: { 'Idempotency-Key': key } })
    .then((answer) => ({ ...answer, capture: shown(answer.capture) }));
export const retryCapture = (api: PlatformApiClient, id: string) => api.post<Capture>(`${path(id)}/retry`).then(shown);
/** Sets aside the photos that could not be read. */
export const dismissFailed = (api: PlatformApiClient, id: string) => api.post<Capture>(`${path(id)}/dismiss-failed`).then(shown);
export const changeProposals = (api: PlatformApiClient, id: string, proposalIds: string[], change: BulkChange) =>
  api.post<Capture>(`${path(id)}/bulk`, { proposalIds, change }).then(shown);
export const acceptProposals = (api: PlatformApiClient, id: string, input: { proposalIds: string[]; placeId?: string | null }, key: string) =>
  api
    .post<{ accept: { id: string; items: Array<{ proposalId: string }> }; capture: Capture }>(`${path(id)}/accept`, input, {
      headers: { 'Idempotency-Key': key },
    })
    .then((answer) => ({ ...answer, capture: shown(answer.capture) }));
export const undoAccept = (api: PlatformApiClient, id: string, acceptId: string) =>
  api.post<Capture>(`${path(id)}/accepts/${encodeURIComponent(acceptId)}/undo`).then(shown);
export const updateProposal = (api: PlatformApiClient, id: string, patch: ProposalPatch) =>
  api.patch<Capture>(`/proposals/${encodeURIComponent(id)}`, patch).then(shown);
/** Which of two products the web found, and the details ticked or not. */
export const setProposalWeb = (api: PlatformApiClient, id: string, body: { choice?: number; picks?: Record<string, boolean> }) =>
  api.put<Capture>(`/proposals/${encodeURIComponent(id)}/web`, body).then(shown);
/**
 * One press on a thing that is already here. `quantity` is the number shown on
 * the button, for "Set the count" and "Add more": the server refuses another
 * one. The same key sent again changes nothing twice.
 */
export const decideAlreadyHere = (api: PlatformApiClient, id: string, input: { action: HereAction; quantity?: number }, key: string) =>
  api.post<Capture>(`/proposals/${encodeURIComponent(id)}/already-here`, input, { headers: { 'Idempotency-Key': key } }).then(shown);
export const answerBought = (api: PlatformApiClient, id: string, input: { answer: 'here' | 'more'; quantity: number; purchaseId?: string | null }, key: string) =>
  api.post<Capture>(`/proposals/${encodeURIComponent(id)}/bought-before`, input, { headers: { 'Idempotency-Key': key } }).then(shown);
export const rejectProposal = (api: PlatformApiClient, id: string) => api.post<Capture>(`/proposals/${encodeURIComponent(id)}/reject`).then(shown);
/** Which open items a photo shows. None and no `somethingElse` takes the photo out of the capture. */
export const movePhoto = (api: PlatformApiClient, id: string, photoId: string, input: { proposalIds: string[]; somethingElse?: boolean }) =>
  api.put<Capture>(`${path(id)}/photos/${encodeURIComponent(photoId)}/items`, input).then(shown);

export const updateDocument = (api: PlatformApiClient, id: string, patch: Partial<DocumentHeader>) => api.patch<Capture>(`${path(id)}/invoice`, patch);
export const answerSame = (api: PlatformApiClient, id: string, same: boolean | null) => api.patch<Capture>(`/proposals/${encodeURIComponent(id)}/line`, { same });
export const acceptDocument = (api: PlatformApiClient, id: string, input: { proposalIds: string[]; placeId?: string | null; purchaseId?: string }, key: string) =>
  api.post<{ accept: { id: string }; capture: Capture }>(`${path(id)}/accept-invoice`, input, { headers: { 'Idempotency-Key': key } });
