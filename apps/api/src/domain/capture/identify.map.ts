/**
 * The model's objects as proposals. Pure: no database, no Nest, so it is tested
 * and measured on its own. Everything here is data from a photo: it is cut to
 * size and checked, and nothing in it is obeyed.
 */
import { CATEGORIES, EXTRA_DETAIL_LIMITS, UNITS, type AttributeDefinition, type Attributes, type CategoryDefinition } from '@app/shared';

import type { NewProposal, ParsedProposal as Parsed, Question } from './capture.schemas';
import type { IdentifiedObject, IdentifyResult } from './identify.schema';

/** Below this the proposal asks before it can be added. */
export const CONFIDENCE_TO_ASK = 0.6;
/** Things tracked one by one come to at most this many in one proposal. */
export const MAX_ASSETS = 40;
const ATTRIBUTE_TEXT = 300;

type Box = { x: number; y: number; w: number; h: number };

export const cut = (value: string | null | undefined, max: number): string | null => value?.trim().slice(0, max).trim() || null;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const round = (value: number) => Math.round(value * 1e4) / 1e4;

/** The part of `box` inside the picture; null when nothing is. */
export function insideBox(box: Box | null): Box | null {
  if (!box) return null;
  const x = round(clamp(box.x, 0, 1));
  const y = round(clamp(box.y, 0, 1));
  const w = round(clamp(box.x + box.w, 0, 1) - x);
  const h = round(clamp(box.y + box.h, 0, 1) - y);
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** The value as the attribute holds it, or undefined when it does not fit. */
function attributeValue(definition: AttributeDefinition, raw: string): string | number | boolean | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  switch (definition.type) {
    case 'text':
      return value.length <= ATTRIBUTE_TEXT ? value : undefined;
    case 'choice': {
      const plain = (text: string) => text.toLowerCase().replace(/[\s.]+/g, '_');
      return definition.choices?.find((choice) => plain(choice) === plain(value) || plain(UNITS[choice as keyof typeof UNITS]?.label ?? '') === plain(value));
    }
    case 'boolean':
      if (/^(true|yes)$/i.test(value)) return true;
      return /^(false|no)$/i.test(value) ? false : undefined;
    case 'number': {
      // "9", "9 W", "2700K": a number, perhaps followed by the attribute's own unit.
      const match = /^(\d+(?:\.\d+)?)\s*([a-z]*)$/i.exec(value);
      if (!match || (match[2] && match[2].toLowerCase() !== definition.unit?.toLowerCase())) return undefined;
      const number = Number(match[1]);
      return number <= 1_000_000_000 ? number : undefined;
    }
  }
}

/**
 * The attributes the category takes; every other one is kept as an extra
 * detail, so accepting never refuses the proposal and nothing is lost.
 */
function split(category: CategoryDefinition | undefined, pairs: IdentifiedObject['attributes']) {
  const attributes: Attributes = {};
  const left: Array<{ key: string; value: string }> = [];
  for (const pair of pairs) {
    const definition = category?.attributes.find((candidate) => candidate.key === pair.key);
    const value = definition && attributeValue(definition, pair.value);
    if (value === undefined || pair.key in attributes) left.push(pair);
    else attributes[pair.key] = value;
  }
  // A number whose unit is picked means nothing without it, and the reverse.
  for (const { key, unitKey } of category?.attributes ?? []) {
    if (!unitKey || key in attributes === unitKey in attributes) continue;
    for (const alone of [key, unitKey]) {
      if (!(alone in attributes)) continue;
      left.push({ key: alone, value: String(attributes[alone]) });
      delete attributes[alone];
    }
  }
  const label = (key: string) => category?.attributes.find((candidate) => candidate.key === key)?.label ?? key.replaceAll('_', ' ');
  return { attributes, left: left.map(({ key, value }) => ({ label: label(key), value })) };
}

export function extraDetails(pairs: ReadonlyArray<{ label: string; value: string }>) {
  const kept: Array<{ label: string; value: string }> = [];
  const seen = new Set<string>();
  for (const pair of pairs) {
    const label = cut(pair.label, EXTRA_DETAIL_LIMITS.label);
    const value = cut(pair.value, EXTRA_DETAIL_LIMITS.value);
    if (!label || !value || seen.has(`${label} ${value}`.toLowerCase())) continue;
    seen.add(`${label} ${value}`.toLowerCase());
    kept.push({ label, value });
  }
  return kept.slice(0, EXTRA_DETAIL_LIMITS.count);
}

const date = (value: string | null): string | null => {
  const text = value?.trim() ?? '';
  const parsed = new Date(`${text}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(text) ? text : null;
};

type Photo = { photoId: string; box: Box | null };
type Source = { field: string; photoId: string };
type Read = Omit<NewProposal, 'photos' | 'sources'> & { photos: Photo[]; sources: Source[] };

const READ_FIELDS = ['name', 'brand', 'model', 'expiresOn'] as const;

/** The noun a person would count: "Claw hammer" is a hammer, "Box of screws" a box. */
function noun(name: string): string {
  const head = name.split(/,|\(| with | of | for /i)[0]!.trim().split(/\s+/).at(-1) ?? '';
  return /^\p{L}{2,}$/u.test(head) ? head.toLowerCase() : 'thing';
}

function plural(word: string): string {
  if (/(x|ch|sh|ss)$/.test(word)) return `${word}es`;
  if (word.endsWith('s')) return word;
  return /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`;
}

/** Two objects of the model that may be one thing, kept together until a person says. */
export function sameThingQuestion(name: string, split: NonNullable<Question['split']>): Question {
  const word = noun(name);
  return {
    kind: 'same_thing',
    text: `One ${word} or two?`.slice(0, 200),
    detail: 'Two photos may show the same thing.',
    options: [
      { id: 'same', label: 'The same one', values: {} },
      { id: 'two', label: `Two ${plural(word)}`.slice(0, 100), values: {} },
    ],
    split,
  };
}

/** A photo that shows something else than the one thing it was sent as. */
export function strayQuestion(name: string, strays: NonNullable<Question['strays']>): Question {
  const { photoId, number, looksLike } = strays[0]!;
  return {
    kind: 'stray_photo',
    text: `Photo ${number} looks like ${looksLike}. Keep it with the ${noun(name)}?`.slice(0, 200),
    detail: null,
    options: [
      { id: 'keep', label: 'Keep it', values: {} },
      { id: 'separate', label: 'Separate item', values: {} },
    ],
    photoId,
    strays,
  };
}

/** An item whose photos were all moved away, but that holds something a person typed. */
export const noPhotosQuestion = (): Question => ({
  kind: 'no_photos',
  text: 'No photos left. Keep this item?',
  detail: 'What you typed would be lost with it.',
  options: [
    { id: 'keep', label: 'Keep it', values: {} },
    { id: 'remove', label: 'Remove it', values: {} },
  ],
});

/** One short question, for the most important doubt. "Something else" is the screen's own choice. */
export function questionFor(found: { name: string; categoryId: string | null; quantity: number; countIsCertain: boolean; confidence: number }): Question | null {
  const option = (id: string, label: string, values: Question['options'][number]['values'] = {}) => ({ id, label, values });
  const kind = 'choice' as const;
  if (!found.categoryId) {
    return {
      kind,
      text: 'What kind of thing is this?',
      detail: 'The photo was not enough to tell.',
      options: ['hardware', 'supplies', 'general'].map((id) =>
        option(id, CATEGORIES.find((category) => category.id === id)!.label, { categoryId: id }),
      ),
    };
  }
  if (found.confidence < CONFIDENCE_TO_ASK) {
    return {
      kind,
      text: `Is this ${found.name}?`.slice(0, 200),
      detail: 'The photo was not clear enough to be sure.',
      options: [option('yes', 'Yes')],
    };
  }
  if (!found.countIsCertain) {
    const counts = [found.quantity, found.quantity + 1, found.quantity - 1].filter((count) => count > 0);
    return {
      kind,
      text: 'How many are there?',
      detail: 'Some may be hidden in the photo.',
      options: counts.map((count, index) => option(`count${index}`, String(count), { quantity: count })),
    };
  }
  return null;
}

type Doubtful = Parameters<typeof questionFor>[0] & { editedFields: readonly string[] };

/**
 * The next doubt once one of `questionFor`'s questions is answered, in the order
 * it asks them: category, sureness, count. Null for any other question (which
 * product it is), and when nothing is left. `found` already holds the answer.
 */
export function followUpQuestion(answered: Question, found: Doubtful): Question | null {
  const asked = answered.options.some((option) => option.values.categoryId)
    ? 'category'
    : answered.options.some((option) => option.values.quantity !== undefined)
      ? 'count'
      : answered.options[0]?.id === 'yes'
        ? 'confidence'
        : null;
  if (asked === null || asked === 'count') return null;
  // Somebody who named it, or said yes, is sure of what it is; one who counted, of how many.
  const sure = asked === 'confidence' || found.editedFields.includes('name');
  return questionFor({
    ...found,
    // "Something else" may leave it without a category: that was answered, not asked again.
    categoryId: found.categoryId ?? 'general',
    confidence: sure ? 1 : found.confidence,
    countIsCertain: found.countIsCertain || found.editedFields.includes('quantity'),
  });
}

function toProposal(found: IdentifiedObject, photoIds: readonly string[]): Read | null {
  const name = cut(found.name, 200);
  if (!name) return null;
  const category = CATEGORIES.find((candidate) => candidate.id === found.category?.trim().toLowerCase());
  const { attributes, left } = split(category, found.attributes);
  let quantity = Math.round(clamp(found.quantity, 0, 999_999) * 1000) / 1000 || 1;
  // Things kept one by one come in whole numbers.
  if (category?.trackedAs === 'asset') quantity = clamp(Math.round(quantity), 1, MAX_ASSETS);
  const confidence = clamp(found.confidence, 0, 1);
  const categoryId = category?.id ?? null;
  const alsoCalled = [...new Set(found.alsoCalled.flatMap((other) => cut(other, 200) ?? []))].slice(0, 8);
  const main = photoIds[found.photo - 1];
  // A number that names no photo is dropped; a photo named twice is one photo.
  const photos = new Map<string, Box | null>();
  if (main) photos.set(main, insideBox(found.box));
  for (const seen of found.photos ?? []) {
    const photoId = photoIds[seen.photo - 1];
    if (photoId && !photos.get(photoId)) photos.set(photoId, insideBox(seen.box));
  }
  if (photos.size === 0 && photoIds.length === 1) photos.set(photoIds[0]!, insideBox(found.box));
  const photoId = (main ?? photos.keys().next().value) ?? null;
  const details = extraDetails([...found.extraDetails, ...left]);
  const expiresOn = date(found.expiresOn);
  const values: Record<(typeof READ_FIELDS)[number], unknown> = { name, brand: cut(found.brand, 120), model: cut(found.model, 120), expiresOn };
  const plain = (text: string) => text.trim().toLowerCase();
  /** The field of the proposal a source names; null when nothing of it was kept. */
  const fieldOf = (field: string): string | null => {
    const read = READ_FIELDS.find((candidate) => plain(candidate) === plain(field));
    if (read) return values[read] ? read : null;
    const key = field.trim().replace(/^(attr|attributes|extra)[:.]/i, '');
    if (key in attributes) return `attr:${key}`;
    const label = category?.attributes.find((candidate) => candidate.key === key)?.label ?? key;
    const detail = details.find((candidate) => plain(candidate.label) === plain(label));
    return detail ? `extra:${detail.label}` : null;
  };
  const sources = new Map<string, string>();
  for (const source of found.sources ?? []) {
    const from = photoIds[source.photo - 1];
    const field = fieldOf(source.field);
    if (from && field && !sources.has(field)) sources.set(field, from);
  }
  return {
    photoId,
    photos: [...photos].map(([id, box]) => ({ photoId: id, box })),
    sources: [...sources].map(([field, from]) => ({ field, photoId: from })),
    name,
    description: cut(found.description, 2000),
    looks: cut(found.looks, 500),
    usedFor: cut(found.usedFor, 500),
    alsoCalled,
    labelText: cut(found.labelText, 1000),
    brand: cut(found.brand, 120),
    model: cut(found.model, 120),
    categoryId,
    attributes,
    extraDetails: details,
    quantity,
    countIsCertain: found.countIsCertain,
    expiresOn,
    box: (photoId ? photos.get(photoId) : insideBox(found.box)) ?? null,
    confidence,
    question: questionFor({ name, categoryId, quantity, countIsCertain: found.countIsCertain, confidence }),
  };
}

/** What the person said the photos are of, and the number of each photo on the screen. */
export interface Said {
  subject?: 'one' | 'several';
  /** Per photo of `photoIds`; else its place in the list, from 1. */
  numbers?: readonly number[];
}

/** Everything is one thing: the first object, with every photo that is not a stray. */
function oneThing(result: Pick<IdentifyResult, 'objects' | 'strayPhotos'>, photoIds: readonly string[], numbers?: readonly number[]): NewProposal[] {
  const first = result.objects.find((found) => cut(found.name, 200));
  const read = first && toProposal(first, photoIds);
  if (!read) return [];
  const strays = new Map<string, NonNullable<Question['strays']>[number]>();
  for (const stray of result.strayPhotos ?? []) {
    const photoId = photoIds[stray.photo - 1];
    // The photo the object was read from is not a stray.
    if (!photoId || photoId === read.photoId) continue;
    strays.set(photoId, { photoId, number: numbers?.[stray.photo - 1] ?? stray.photo, looksLike: cut(stray.looksLike, 80) ?? 'something else' });
  }
  const seen = new Map(read.photos.map((photo) => [photo.photoId, photo.box]));
  // A stray stays with the item, unframed, until the person says.
  const photos = photoIds.map((photoId) => ({ photoId, box: strays.has(photoId) ? null : (seen.get(photoId) ?? null) }));
  return [
    {
      ...read,
      photos,
      sources: read.sources.filter((source) => !strays.has(source.photoId)),
      question: strays.size ? strayQuestion(read.name, [...strays.values()]) : read.question,
    },
  ];
}

/**
 * The proposals, in the model's order. `photoIds` are in the order the photos
 * were sent. Two objects the model could not tell apart become one proposal that
 * asks, holding what "two" needs.
 */
export function toProposals(
  result: Pick<IdentifyResult, 'objects'> & Partial<Pick<IdentifyResult, 'strayPhotos'>>,
  photoIds: readonly string[],
  { subject = 'several', numbers }: Said = {},
): NewProposal[] {
  if (subject === 'one') return oneThing({ objects: result.objects, strayPhotos: result.strayPhotos ?? [] }, photoIds, numbers);
  const read = result.objects.map((found) => toProposal(found, photoIds));
  result.objects.forEach((found, index) => {
    const later = read[index];
    const earlier = found.maybeSameAs == null || found.maybeSameAs > index ? null : read[found.maybeSameAs - 1];
    // One question a proposal; and only across photos: two things in one photo are two.
    if (!later || !earlier || earlier.question?.split) return;
    const has = new Set(earlier.photos.map((photo) => photo.photoId));
    const other = later.photos.filter((photo) => !has.has(photo.photoId));
    if (other.length === 0 || other.length !== later.photos.length) return;
    earlier.question = sameThingQuestion(earlier.name, {
      photoIds: other.map((photo) => photo.photoId),
      quantity: later.quantity ?? 1,
      countIsCertain: later.countIsCertain ?? true,
    });
    earlier.photos = [...earlier.photos, ...other];
    earlier.quantity = Math.max(earlier.quantity ?? 1, later.quantity ?? 1);
    read[index] = null;
  });
  return read.flatMap((proposal: Read | null) => proposal ?? []);
}

/**
 * One thing with more photos than the model is sent: the rest are its photos
 * too, kept and unframed.
 */
export function withRest(proposals: readonly NewProposal[], photoIds: readonly string[]): NewProposal[] {
  const [first, ...others] = proposals;
  if (!first || photoIds.length === 0) return [...proposals];
  return [{ ...first, photos: [...(first.photos ?? []), ...photoIds.map((photoId) => ({ photoId, box: null }))] }, ...others];
}

/**
 * A proposal once some photos were deleted while it was read: they are not
 * linked or asked about, and with none left it goes with them (null).
 */
export function withoutLostPhotos(proposal: Parsed, kept: ReadonlySet<string>): Parsed | null {
  const seen = proposal.photos.length || !proposal.photoId ? proposal.photos : [{ photoId: proposal.photoId, box: proposal.box }];
  const photos = seen.filter((photo) => kept.has(photo.photoId));
  if (photos.length === 0) return seen.length ? null : proposal;
  const main = photos.find((photo) => photo.photoId === proposal.photoId) ?? photos[0]!;
  let { question } = proposal;
  const doubt = () => questionFor({ ...proposal, confidence: proposal.confidence ?? 1 });
  if (question?.split) {
    const photoIds = question.split.photoIds.filter((id) => kept.has(id));
    question = photoIds.length ? { ...question, split: { ...question.split, photoIds } } : doubt();
  } else if (question?.strays) {
    const strays = question.strays.filter((stray) => kept.has(stray.photoId));
    question = strays.length ? strayQuestion(proposal.name, strays) : doubt();
  }
  return { ...proposal, photos, photoId: main.photoId, box: main.box, sources: proposal.sources.filter((source) => kept.has(source.photoId)), question };
}

/** Where to frame each photo: around everything that was seen on it. */
export function focusByPhoto(proposals: readonly NewProposal[]): Map<string, Box> {
  const focus = new Map<string, Box>();
  const seen = proposals.flatMap((proposal): Array<{ photoId?: string | null; box?: Box | null }> => (proposal.photos?.length ? proposal.photos : [proposal]));
  for (const { photoId, box } of seen) {
    if (!photoId || !box) continue;
    const seen = focus.get(photoId) ?? box;
    const x = Math.min(seen.x, box.x);
    const y = Math.min(seen.y, box.y);
    focus.set(photoId, {
      x,
      y,
      w: round(Math.max(seen.x + seen.w, box.x + box.w) - x),
      h: round(Math.max(seen.y + seen.h, box.y + box.h) - y),
    });
  }
  return focus;
}
