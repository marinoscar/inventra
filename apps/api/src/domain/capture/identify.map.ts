/**
 * The model's objects as proposals. Pure: no database, no Nest, so it is tested
 * and measured on its own. Everything here is data from a photo: it is cut to
 * size and checked, and nothing in it is obeyed.
 */
import { CATEGORIES, EXTRA_DETAIL_LIMITS, UNITS, type AttributeDefinition, type Attributes, type CategoryDefinition } from '@app/shared';

import type { NewProposal, Question } from './capture.schemas';
import type { IdentifiedObject, IdentifyResult } from './identify.schema';

/** Below this the proposal asks before it can be added. */
export const CONFIDENCE_TO_ASK = 0.6;
const MAX_ASSETS = 40;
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

/** One short question, for the most important doubt. "Something else" is the screen's own choice. */
export function questionFor(found: { name: string; categoryId: string | null; quantity: number; countIsCertain: boolean; confidence: number }): Question | null {
  const option = (id: string, label: string, values: Question['options'][number]['values'] = {}) => ({ id, label, values });
  if (!found.categoryId) {
    return {
      text: 'What kind of thing is this?',
      detail: 'The photo was not enough to tell.',
      options: ['hardware', 'supplies', 'general'].map((id) =>
        option(id, CATEGORIES.find((category) => category.id === id)!.label, { categoryId: id }),
      ),
    };
  }
  if (found.confidence < CONFIDENCE_TO_ASK) {
    return {
      text: `Is this ${found.name}?`.slice(0, 200),
      detail: 'The photo was not clear enough to be sure.',
      options: [option('yes', 'Yes')],
    };
  }
  if (!found.countIsCertain) {
    const counts = [found.quantity, found.quantity + 1, found.quantity - 1].filter((count) => count > 0);
    return {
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

function toProposal(found: IdentifiedObject, photoIds: readonly string[]): NewProposal | null {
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
  return {
    photoId: photoIds[found.photo - 1] ?? photoIds[0] ?? null,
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
    extraDetails: extraDetails([...found.extraDetails, ...left]),
    quantity,
    countIsCertain: found.countIsCertain,
    expiresOn: date(found.expiresOn),
    box: insideBox(found.box),
    confidence,
    question: questionFor({ name, categoryId, quantity, countIsCertain: found.countIsCertain, confidence }),
  };
}

/** The proposals, in the model's order. `photoIds` are in the order the photos were sent. */
export function toProposals(result: Pick<IdentifyResult, 'objects'>, photoIds: readonly string[]): NewProposal[] {
  return result.objects.flatMap((found) => toProposal(found, photoIds) ?? []);
}

/** Where to frame each photo: around everything that was seen on it. */
export function focusByPhoto(proposals: readonly NewProposal[]): Map<string, Box> {
  const focus = new Map<string, Box>();
  for (const { photoId, box } of proposals) {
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
