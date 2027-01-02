// A proposal as a form holds it (text), and what changed, as the API takes it.
import type { Attributes } from '@app/shared';

import { formValues, toAttributes } from '../inventory/itemApi';
import type { ExtraDetail, Proposal, ProposalPatch, TrackAs } from './api';

export interface Draft {
  name: string;
  quantity: string;
  categoryId: string;
  attributes: Record<string, string>;
  brand: string;
  model: string;
  description: string;
  usedFor: string;
  looks: string;
  alsoCalled: string;
  labelText: string;
  expiresOn: string;
  trackAs: TrackAs;
  extraDetails: ExtraDetail[];
  /** '' : the same place as the rest. */
  placeId: string;
  /** '' : a new item. */
  productId: string;
}

export const draftOf = (p: Proposal): Draft => ({
  name: p.name,
  quantity: String(p.quantity),
  categoryId: p.categoryId ?? '',
  attributes: formValues(p.attributes),
  brand: p.brand ?? '',
  model: p.model ?? '',
  description: p.description ?? '',
  usedFor: p.usedFor ?? '',
  looks: p.looks ?? '',
  alsoCalled: p.alsoCalled.join(', '),
  labelText: p.labelText ?? '',
  expiresOn: p.expiresOn ?? '',
  trackAs: p.trackAs,
  extraDetails: p.extraDetails,
  placeId: p.placeId ?? '',
  productId: p.productId ?? '',
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const listed = (text: string) =>
  text
    .split(',')
    .map((each) => each.trim())
    .filter(Boolean);

/** Only the values the person changed. Empty when nothing did. */
export function patchOf(proposal: Proposal, draft: Draft): ProposalPatch {
  const before = draftOf(proposal);
  const patch: ProposalPatch = {};
  const changed = (key: keyof Draft) => !same(before[key], draft[key]);
  if (changed('name')) patch.name = draft.name.trim();
  if (changed('quantity')) patch.quantity = Number(draft.quantity);
  if (changed('categoryId')) patch.categoryId = draft.categoryId || null;
  if (changed('attributes') || patch.categoryId !== undefined) {
    patch.attributes = toAttributes(draft.categoryId, draft.attributes) as Attributes;
  }
  for (const key of ['brand', 'model', 'description', 'usedFor', 'looks', 'labelText', 'expiresOn'] as const) {
    if (changed(key)) patch[key] = draft[key].trim() || null;
  }
  if (changed('alsoCalled')) patch.alsoCalled = listed(draft.alsoCalled);
  if (changed('extraDetails')) patch.extraDetails = draft.extraDetails.filter((each) => each.label.trim() && each.value.trim());
  if (changed('trackAs')) patch.trackAs = draft.trackAs;
  if (changed('placeId')) patch.placeId = draft.placeId || null;
  if (changed('productId')) patch.productId = draft.productId || null;
  return patch;
}

export const hasChanges = (proposal: Proposal, draft: Draft) => Object.keys(patchOf(proposal, draft)).length > 0;
