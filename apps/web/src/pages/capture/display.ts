// How a proposal reads in the list. Display only: what it is and whether it can
// be added come from the API.
import { CATEGORIES } from '@app/shared';

import { attributeRows, dateLabel } from '../inventory/itemApi';
import type { AlreadyHere, Capture, Proposal } from './api';

export const isOpen = (proposal: Proposal) => proposal.status === 'ready' || proposal.status === 'needs_answer';
export const needsYou = (proposal: Pick<Proposal, 'status'>) => proposal.status === 'needs_answer';

/** What it was matched to has since been archived: the API takes nothing more into it. */
export const isArchived = (proposal: Proposal) => Boolean(proposal.product?.archived);

/** One likely match, not chosen by the person: theirs to check. */
export const isLikely = (proposal: Proposal) =>
  Boolean(proposal.productId) && proposal.match?.outcome === 'likely' && !proposal.editedFields.includes('productId');

/** A matched product the person should look at before adding. */
export const isDoubtful = (proposal: Proposal) => !needsYou(proposal) && (isArchived(proposal) || isLikely(proposal));

export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type Tone = 'primary' | 'warning' | 'neutral';

export function chipOf(proposal: Proposal): { label: string; tone: Tone } | null {
  if (needsYou(proposal)) return { label: 'Needs you', tone: 'warning' };
  if (isArchived(proposal)) return { label: 'Archived item', tone: 'warning' };
  if (isLikely(proposal)) return { label: 'Check', tone: 'warning' };
  if (proposal.productId) return { label: 'Known item', tone: 'primary' };
  if (!proposal.countIsCertain && !proposal.editedFields.includes('quantity')) return { label: 'Check count', tone: 'primary' };
  if (proposal.labelText) return { label: 'Label read', tone: 'primary' };
  return null;
}

/** Counted, and the photos show another number than is kept there. */
export const differs = (here: AlreadyHere) => here.counted && here.seen !== here.held;

/** What is already here as it is listed: a counted thing whose number differs is asked about once. */
export function hereEntries(here: readonly Proposal[]): Proposal[] {
  const asked = new Set<string>();
  return here.filter((proposal) => {
    const found = proposal.alreadyHere!;
    if (!differs(found)) return true;
    const thing = `${found.productId}:${found.scopePlaceId}`;
    return asked.has(thing) ? false : Boolean(asked.add(thing));
  });
}

/** The same product kept somewhere else says where the rest is, not that it is here. */
export const elsewhereText = (proposal: Proposal) => (proposal.heldElsewhere > 0 ? `You have ${proposal.heldElsewhere} in other places` : null);

/** What it was matched to and why; else the most useful thing known about it. */
export function lineOf(proposal: Proposal): string {
  if (proposal.labelReading === 'reading') return 'Reading the photo';
  if (needsYou(proposal)) return proposal.question?.text ?? 'Tap to answer';
  const { product, match } = proposal;
  if (product?.archived) return `${product.name} is archived. Restore it, or say it is different`;
  if (product && isLikely(proposal)) return `Check: matches ${product.name}${match?.reason ? `. ${match.reason}` : ''}`;
  const elsewhere = elsewhereText(proposal);
  if (elsewhere) return elsewhere;
  if (product) {
    const same = product.name === proposal.name;
    const first = same ? (product.held > 0 ? `You have ${product.held} already` : 'Matches what you have') : `Matches ${product.name}`;
    return match?.reason ? `${first}. ${match.reason}` : first;
  }
  const maybe = match && match.outcome !== 'none' ? match.candidates[0] : undefined;
  if (maybe) return `Might be ${maybe.name}`;
  if (proposal.expiresOn) return `Best by ${dateLabel(proposal.expiresOn)}`;
  if (!proposal.countIsCertain) return 'Count from photo';
  const made = [proposal.brand, proposal.model].filter(Boolean).join(' ');
  return made || CATEGORIES.find((category) => category.id === proposal.categoryId)?.label || 'No category';
}

export const countLabel = (proposal: Proposal) => (proposal.productId ? `+${proposal.quantity}` : `${proposal.quantity}`);

/** What an added proposal is now called: the item it went into, when it was a known one. */
export const savedName = (proposal: Proposal) => proposal.product?.name ?? proposal.name;

/**
 * Whether the label says `value`: one of its words, or the whole of it however
 * it is spaced ("9 W" for "9W"). Shown as read only then.
 */
export function onLabel(value: string, labelText: string | null): boolean {
  if (!labelText) return false;
  const label = labelText.toLowerCase();
  const words = value.toLowerCase().split(/\s+/);
  if (words.some((word) => word.length > 1 && label.includes(word))) return true;
  const letters = [...words.join('')].map((letter) => letter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Not inside a longer word or number: "9 W" is not read from "19W".
  return letters.length > 1 && new RegExp(`(?<![\\p{L}\\p{N}.,])${letters.join('\\s*')}(?![\\p{L}\\p{N}])`, 'u').test(label);
}

/** Where it will go: its own place, else the capture's. */
export const placeOf = (proposal: Proposal, capture: Capture) => proposal.place ?? capture.place;

const NO_MODEL = 'No AI model you can use can look at photos. Add a key under Settings > AI Keys, or ask the administrator.';

const FAILURES: Record<string, string> = {
  AI_DISABLED: 'AI is off, so the photos were not looked at.',
  AI_KEY_REQUIRED: 'An AI key is needed before photos can be looked at. Add one under Settings > AI Keys, or ask the administrator.',
  AI_MODEL_NOT_ENABLED: NO_MODEL,
  AI_MODEL_NOT_REACHABLE: NO_MODEL,
  AI_CAPABILITY_UNSUPPORTED: NO_MODEL,
  UNREADABLE_RESULT: 'The answer could not be read.',
  IDENTIFY_NOT_AVAILABLE: 'Looking at photos is not available yet.',
};

export function failureText(code: string | null): string {
  if (code && FAILURES[code]) return FAILURES[code];
  if (isLimit(code)) return 'The AI limit has been reached. Try again later.';
  return 'Something went wrong while looking at the photos.';
}

export const isReading = (proposal: Proposal) => proposal.photoReading === 'reading';

/** The photos no item holds: the reading named none of them, so they are the person's to place. */
export function unassigned(capture: Capture) {
  if (capture.photos.length <= 1) return [];
  // A photo still to be read, or one that could not be, is not left over.
  const unread = new Set(capture.groups.filter((each) => each.status !== 'done').flatMap((each) => each.photoIds));
  return capture.photos.filter((photo) => !unread.has(photo.id) && !capture.proposals.some((each) => each.photos.some((mine) => mine.photoId === photo.id)));
}

/** Whether the photos are still being read. */
export const isWorking = (capture: Capture) =>
  capture.status === 'processing' || capture.groups.some((each) => each.status === 'waiting' || each.status === 'working');

/** What a capture may be added from: the API takes nothing else. */
export const isAddable = (proposal: Proposal) => proposal.status === 'ready' && !isArchived(proposal) && !isReading(proposal);

/** Too much for one screen of cards: it gets the list with filters and bulk actions. */
export const isLarge = (capture: Capture) => capture.proposals.length > 5 || capture.groups.length > 1;

export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export const isLimit = (code: string | null) => Boolean(code && /LIMIT|BUDGET|QUOTA/.test(code));

/** A photo's number, as the questions and sources say it. */
export const photoNumber = (capture: Capture, photoId: string) => capture.photos.find((each) => each.id === photoId)?.position;

/** How many details are filled in, as the one-item view lists them. */
export function detailCount(proposal: Proposal): number {
  const made = proposal.brand || proposal.model ? 1 : 0;
  return made + attributeRows(proposal).length + (proposal.usedFor ? 1 : 0) + proposal.extraDetails.length + (proposal.expiresOn ? 1 : 0);
}

/** The line on a grouped card; anything to look at is said as the list says it. */
export function cardLine(proposal: Proposal, { category: always = false } = {}): string {
  if (proposal.labelReading === 'reading' || isDoubtful(proposal)) return lineOf(proposal);
  const { product, match } = proposal;
  const category = CATEGORIES.find((each) => each.id === proposal.categoryId)?.label;
  const maybe = !product && match && match.outcome !== 'none' ? match.candidates[0] : undefined;
  const elsewhere = elsewhereText(proposal);
  if (elsewhere) return elsewhere;
  const first = product
    ? product.held > 0
      ? [`You have ${product.held}`, always && category].filter(Boolean).join('. ')
      : 'Matches what you have'
    : maybe
      ? `Might be ${maybe.name}`
      : ['New', category].filter(Boolean).join('. ');
  const details = detailCount(proposal);
  return details ? `${first}. ${count(details, 'detail', 'details')}` : first;
}
