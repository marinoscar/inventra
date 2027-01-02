/**
 * What a photo of a label changes on a proposal. Pure. A value the person
 * changed stays, and a value the label does not show is not cleared.
 */
import { CATEGORIES, type Attributes } from '@app/shared';

import { attributesSchema } from '../catalog/categories';
import type { NewProposal } from './capture.schemas';
import { extraDetails } from './identify.map';

export interface LabelTarget {
  name: string;
  brand: string | null;
  model: string | null;
  categoryId: string | null;
  attributes: Attributes;
  extraDetails: Array<{ label: string; value: string }>;
  labelText: string | null;
  expiresOn: string | null;
  confidence: number | null;
  editedFields: readonly string[];
}

const typedAttributes = (edited: ReadonlySet<string>) => [...edited].some((field) => field.startsWith('attributes.'));

/** The values to write: `read` is the one object the model saw on the label. */
export function mergeLabel(target: LabelTarget, read: NewProposal): Omit<LabelTarget, 'editedFields'> {
  const edited = new Set(target.editedFields);
  const pick = <K extends 'name' | 'brand' | 'model' | 'categoryId' | 'labelText' | 'expiresOn'>(field: K): LabelTarget[K] =>
    (edited.has(field) ? target[field] : ((read[field] as LabelTarget[K] | undefined) ?? target[field]));

  const categoryId = typedAttributes(edited) ? (target.categoryId ?? pick('categoryId')) : pick('categoryId');
  const category = CATEGORIES.find((candidate) => candidate.id === categoryId);
  const merged: Attributes = { ...target.attributes, ...(read.attributes as Attributes | undefined) };
  for (const field of edited) {
    if (!field.startsWith('attributes.')) continue;
    const key = field.slice('attributes.'.length);
    if (target.attributes[key] === undefined) delete merged[key];
    else merged[key] = target.attributes[key];
  }
  // Only what the category takes; if the two readings do not fit together, what was there.
  const fits = (attributes: Attributes) => {
    const known = Object.fromEntries(
      Object.entries(attributes).filter(([key]) => category?.attributes.some((definition) => definition.key === key)),
    );
    const parsed = category && attributesSchema(category).safeParse(known);
    return parsed?.success ? parsed.data : null;
  };

  const seen = new Set((read.extraDetails ?? []).map((detail) => detail.label.toLowerCase()));
  return {
    name: pick('name'),
    brand: pick('brand'),
    model: pick('model'),
    categoryId,
    attributes: fits(merged) ?? fits(target.attributes) ?? {},
    extraDetails: edited.has('extraDetails')
      ? target.extraDetails
      : extraDetails([...(read.extraDetails ?? []), ...target.extraDetails.filter((detail) => !seen.has(detail.label.toLowerCase()))]),
    labelText: pick('labelText'),
    expiresOn: pick('expiresOn'),
    confidence: Math.max(target.confidence ?? 0, read.confidence ?? 0),
  };
}

export interface RereadTarget extends LabelTarget {
  description: string | null;
  looks: string | null;
  usedFor: string | null;
  alsoCalled: string[];
  quantity: number;
  countIsCertain: boolean;
}

/**
 * The values to write once an item was read again with other photos. Unlike a
 * label, the reading replaces what was there, including with nothing, because
 * what a photo that left had said may no longer be true. A value a person
 * changed stays, always; so do the name and category when none was read.
 */
export function mergeReread(target: RereadTarget, read: NewProposal): Omit<RereadTarget, 'editedFields'> {
  const edited = new Set(target.editedFields);
  type Plain = 'name' | 'description' | 'looks' | 'usedFor' | 'alsoCalled' | 'labelText' | 'brand' | 'model' | 'expiresOn';
  const pick = <K extends Plain>(field: K): RereadTarget[K] => (edited.has(field) ? target[field] : ((read[field] ?? (field === 'alsoCalled' ? [] : null)) as RereadTarget[K]));
  // A typed attribute belongs to the category it was typed under: another reading does not move it.
  const kept = edited.has('categoryId') || (typedAttributes(edited) && target.categoryId !== null);
  const categoryId = kept ? target.categoryId : (read.categoryId ?? target.categoryId);
  const category = CATEGORIES.find((candidate) => candidate.id === categoryId);
  const merged: Attributes = { ...(read.attributes as Attributes | undefined) };
  for (const field of edited) {
    if (!field.startsWith('attributes.')) continue;
    const key = field.slice('attributes.'.length);
    if (target.attributes[key] === undefined) delete merged[key];
    else merged[key] = target.attributes[key];
  }
  // Only what the category takes; if the two do not fit together, what was there.
  const fits = (attributes: Attributes) => {
    const known = Object.fromEntries(Object.entries(attributes).filter(([key]) => category?.attributes.some((definition) => definition.key === key)));
    const parsed = category && attributesSchema(category).safeParse(known);
    return parsed?.success ? parsed.data : null;
  };
  return {
    name: pick('name'),
    description: pick('description'),
    looks: pick('looks'),
    usedFor: pick('usedFor'),
    alsoCalled: pick('alsoCalled'),
    labelText: pick('labelText'),
    brand: pick('brand'),
    model: pick('model'),
    expiresOn: pick('expiresOn'),
    categoryId,
    attributes: fits(merged) ?? fits(target.attributes) ?? {},
    extraDetails: edited.has('extraDetails') ? target.extraDetails : (read.extraDetails ?? []),
    quantity: edited.has('quantity') ? target.quantity : (read.quantity ?? target.quantity),
    countIsCertain: edited.has('quantity') || (read.countIsCertain ?? true),
    confidence: read.confidence ?? null,
  };
}
