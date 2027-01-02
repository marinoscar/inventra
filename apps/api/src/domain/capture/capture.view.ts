import { CATEGORIES, type Attributes } from '@app/shared';
import type { Prisma } from '@prisma/client';

import type { PlaceRef } from '../catalog/holdings';
import type { Picture, Region } from '../picture-source';
import { NOT_COMPARED, type PlaceHolding, type Standing } from './already-here';
import { invoiceView, type LineData, type OwnedThing, type PartPlan, type Recorded } from './invoice.map';
import type { AlreadyHereAction, CapturePurpose, CaptureSubject, Match, Question } from './capture.schemas';
import { placeSuggestion, type Directory, type PlaceResult } from './place.map';
import { proposalWeb, type LookupRow } from './lookup.view';
import { progressOf, type GroupStatus } from './group-state';
import type { ProposalStatus } from './proposal-state';

const PERSON = { select: { id: true, displayName: true, providerDisplayName: true } } as const;

export const PROPOSAL_INCLUDE = {
  decidedBy: PERSON,
  photos: { orderBy: [{ position: 'asc' }, { photoId: 'asc' }] },
} satisfies Prisma.ProposalInclude;
export type ProposalRow = Prisma.ProposalGetPayload<{ include: typeof PROPOSAL_INCLUDE }>;

export const SESSION_INCLUDE = {
  user: PERSON,
  photos: { orderBy: { position: 'asc' } },
  proposals: { include: PROPOSAL_INCLUDE, orderBy: { position: 'asc' } },
  groups: { orderBy: { position: 'asc' } },
  accepts: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.CaptureSessionInclude;
export type SessionRow = Prisma.CaptureSessionGetPayload<{ include: typeof SESSION_INCLUDE }>;

/** What the view needs from the contexts below, already read. */
export interface Lookups {
  places: ReadonlyMap<string, PlaceRef>;
  products: ReadonlyMap<string, KnownProduct>;
  pictures: ReadonlyMap<string, { picture: Picture | null }>;
  /** "Already here", by proposal id. */
  standings: ReadonlyMap<string, Standing>;
  /** The web lookups the proposals name. */
  web: ReadonlyMap<string, LookupRow>;
  /** Read only when a capture is of a place. */
  directory: Directory;
  /** Of a document: the purchase it is already recorded as, by capture id. */
  recorded?: ReadonlyMap<string, Recorded>;
  /** Of a document: the one thing the household has of a product kept one by one. */
  owned?: ReadonlyMap<string, OwnedThing>;
}

/** A product a proposal may add to. */
export interface KnownProduct {
  id: string;
  name: string;
  /** Stock in its lots plus its assets in use. */
  held: number;
  archived: boolean;
  /** How the household keeps it already; null: nothing says. */
  trackedAs: 'stock' | 'asset' | null;
  /** Where it is held, and how much. */
  places: readonly PlaceHolding[];
}

/**
 * How a proposal is stored when accepted: its own choice, else as the known
 * product is kept, else the category's, else stock.
 */
export function trackAsOf(
  proposal: { trackAs: string | null; categoryId: string | null },
  product?: KnownProduct | null,
): 'stock' | 'asset' {
  if (proposal.trackAs) return proposal.trackAs as 'stock' | 'asset';
  if (product?.trackedAs) return product.trackedAs;
  return CATEGORIES.find((category) => category.id === proposal.categoryId)?.trackedAs ?? 'stock';
}

const person = (user: { id: string; displayName: string | null; providerDisplayName: string | null } | null) =>
  user && { id: user.id, name: user.displayName ?? user.providerDisplayName };

/** The photos of a proposal, the main one first. */
export function photosOf(row: Pick<ProposalRow, 'photoId' | 'photos'>) {
  const main = (photo: { photoId: string }) => Number(photo.photoId === row.photoId);
  return [...row.photos].sort((a, b) => main(b) - main(a)).map(({ photoId, box }) => ({ photoId, box: box as Region | null }));
}

/** Only what is still true: a value a person typed, or a photo that left, is no source. */
function sourcesOf(row: ProposalRow) {
  const photos = new Set(row.photos.map((photo) => photo.photoId));
  const edited = (field: string) =>
    row.editedFields.includes(field.startsWith('attr:') ? `attributes.${field.slice(5)}` : field.startsWith('extra:') ? 'extraDetails' : field);
  return (row.sources as Array<{ field: string; photoId: string }>).filter((source) => photos.has(source.photoId) && !edited(source.field));
}

function questionView(question: Question | null) {
  if (!question) return null;
  const { kind, photoId, text, detail, options } = question;
  return { kind: kind ?? 'choice', text, detail, options, ...(photoId ? { photoId } : {}) };
}

/** The groups of an items capture, with the photos of each. */
function groupViews(row: SessionRow) {
  if (row.purpose === 'place') return [];
  return row.groups.map(({ id, position, status, failureCode, part }) => ({
    id,
    position,
    status: status as GroupStatus,
    failureCode,
    photoIds: (part as PartPlan | null)?.photoIds ?? row.photos.filter((photo) => photo.groupId === id).map((photo) => photo.id),
  }));
}

function proposalView(row: ProposalRow, position: number, { places, products, standings, web }: Lookups) {
  const lookup = row.lookupId ? web.get(row.lookupId) : undefined;
  const open = row.status === 'ready' || row.status === 'needs_answer';
  const product = row.productId ? products.get(row.productId) : undefined;
  return {
    id: row.id,
    sessionId: row.sessionId,
    photoId: row.photoId,
    box: row.box as Region | null,
    photos: photosOf(row),
    sources: sourcesOf(row),
    photoReading: (open ? row.photoReading : null) as 'reading' | 'failed' | null,
    position,
    status: row.status as ProposalStatus,
    name: row.name,
    description: row.description,
    looks: row.looks,
    usedFor: row.usedFor,
    alsoCalled: row.alsoCalled,
    labelText: row.labelText,
    brand: row.brand,
    model: row.model,
    categoryId: row.categoryId,
    attributes: row.attributes as Attributes,
    extraDetails: row.extraDetails as Array<{ label: string; value: string }>,
    quantity: row.quantity.toNumber(),
    countIsCertain: row.countIsCertain,
    trackAs: trackAsOf(row, product),
    placeId: row.placeId,
    place: (row.placeId && places.get(row.placeId)) || null,
    expiresOn: row.expiresOn?.toISOString().slice(0, 10) ?? null,
    confidence: row.confidence,
    match: row.match as Match | null,
    productId: row.productId,
    product: product ? { id: product.id, name: product.name, held: product.held, archived: product.archived } : null,
    /** What the web says, shown apart and added only with the proposal. */
    web: open && lookup ? proposalWeb(row, lookup) : null,
    labelReading: (open ? row.labelReading : null) as 'reading' | 'failed' | null,
    question: open ? questionView(row.question as Question | null) : null,
    // `CapturePresence` adds `boughtBefore`: it needs the purchases.
    boughtBefore: null,
    ...(standings.get(row.id) ?? NOT_COMPARED),
    editedFields: row.editedFields,
    accepted:
      row.status === 'accepted' && row.acceptId && row.acceptedProductId
        ? {
            acceptId: row.acceptId,
            productId: row.acceptedProductId,
            lotId: row.acceptedLotId,
            assetIds: row.acceptedAssetIds,
            movementId: row.acceptedMovementId,
          }
        : null,
    line: (row.line as LineData | null) ?? null,
    decidedBy: person(row.decidedBy),
    decidedAt: row.decidedAt,
  };
}

export function captureView(row: SessionRow, lookups: Lookups) {
  const groups = groupViews(row);
  return {
    id: row.id,
    purpose: row.purpose as CapturePurpose,
    subject: row.subject as CaptureSubject,
    suggestedPurpose: row.suggestedPurpose as CapturePurpose | null,
    placeSuggestion:
      row.purpose === 'place' && row.status === 'ready' && row.placeResult
        ? placeSuggestion(row.placeResult as unknown as PlaceResult, row.placeId, lookups.directory)
        : null,
    status: row.status as 'processing' | 'ready' | 'done' | 'failed',
    lookUp: row.lookUp,
    failureCode: row.failureCode,
    placeId: row.placeId,
    place: (row.placeId && lookups.places.get(row.placeId)) || null,
    createdBy: person(row.user),
    model: row.model,
    costUsd: row.costUsd?.toNumber() ?? null,
    createdAt: row.createdAt,
    finishedAt: row.finishedAt,
    photos: row.photos.map(({ id, evidenceId, position, isLabel }) => ({
      id,
      evidenceId,
      position,
      isLabel,
      picture: lookups.pictures.get(evidenceId)?.picture ?? null,
    })),
    // Numbered by rank: the gaps between the groups' numbers are not shown.
    proposals: row.proposals.map((proposal, index) => proposalView(proposal, index + 1, lookups)),
    groups,
    progress: progressOf(groups.map(({ status, photoIds }) => ({ status, photos: photoIds.length })), row.proposals.length),
    invoice: row.purpose === 'invoice' ? invoiceView(row, lookups.recorded?.get(row.id) ?? null, lookups.owned) : null,
    notShown: row.purpose !== 'place' ? row.groups.reduce((sum, group) => sum + group.dropped, 0) : 0,
    accepts: row.accepts.map((accept) => ({
      id: accept.id,
      action: (Array.isArray(accept.result) ? ((accept.result[0] as { action?: AlreadyHereAction | 'bought_here' | 'bought_more' } | undefined)?.action ?? null) : null),
      quantity: (Array.isArray(accept.result) ? ((accept.result[0] as { quantity?: number } | undefined)?.quantity ?? null) : null),
      proposalIds: Array.isArray(accept.result) ? (accept.result as Array<{ proposalId: string }>).map((item) => item.proposalId) : [],
      placeId: Array.isArray(accept.result) ? null : (accept.result as { placeId: string }).placeId,
      createdAt: accept.createdAt,
      undoneAt: accept.undoneAt,
    })),
  };
}

export type CaptureView = ReturnType<typeof captureView>;
export type ProposalView = ReturnType<typeof proposalView>;
