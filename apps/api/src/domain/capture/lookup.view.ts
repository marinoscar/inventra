/** A lookup as the screens read it: for a proposal in a review, or for an item. Pure. */
import type { Attributes } from '@app/shared';

import { plan, type Known, type LookupResult, type PlannedValue } from './lookup.map';

export interface LookupRow {
  id: string;
  status: string;
  code: string | null;
  result: unknown;
}

export interface WebView {
  lookupId: string;
  status: 'waiting' | 'done' | 'skipped' | 'failed';
  /** Why there are no details, as a code. */
  reason: string | null;
  /** Two products fit: their names, to ask which one. */
  choices: string[];
  choice: number | null;
  values: Array<PlannedValue & { ticked: boolean }>;
}

export function webView(row: LookupRow, known: Known, choice: number | null = null, picks: Record<string, boolean> = {}): WebView {
  const products = (row.result as LookupResult | null)?.products ?? [];
  const chosen = products.length === 1 ? products[0] : products[choice ?? -1];
  const values = chosen ? plan(known, chosen.values).map((value) => ({ ...value, ticked: picks[value.field] ?? value.change !== 'differs' })) : [];
  return {
    lookupId: row.id,
    status: row.status as WebView['status'],
    reason: row.status === 'done' && products.length === 0 ? 'NOTHING_FOUND' : row.code,
    choices: products.length > 1 ? products.map((product) => product.label) : [],
    choice: products.length > 1 ? choice : null,
    values,
  };
}

interface ProposalValues {
  name: string;
  brand: string | null;
  model: string | null;
  description: string | null;
  categoryId: string | null;
  attributes: unknown;
  extraDetails: unknown;
  editedFields: string[];
  webChoice: number | null;
  webPicks: unknown;
}

/** What was typed or read from the photo is kept; only the AI's own description may be bettered. */
export const proposalKnown = (row: ProposalValues): Known => ({
  name: row.name,
  brand: row.brand,
  model: row.model,
  description: row.description,
  categoryId: row.categoryId,
  attributes: row.attributes as Attributes,
  extraDetails: row.extraDetails as Known['extraDetails'],
  kept: (field) => field !== 'description' || row.editedFields.includes('description'),
});

export const proposalWeb = (row: ProposalValues, lookup: LookupRow): WebView =>
  webView(lookup, proposalKnown(row), row.webChoice, row.webPicks as Record<string, boolean>);

/**
 * The proposal with its ticked web values, for accepting it. `urls` is the page
 * of each, by fact name. A value a person ticked over their own counts as said.
 */
export function withWeb<P extends ProposalValues>(row: P, lookup: LookupRow): { proposal: P; urls: Map<string, string>; chosen: Set<string> } {
  const proposal = { ...row, attributes: { ...(row.attributes as Attributes) }, extraDetails: [...(row.extraDetails as Known['extraDetails'])] };
  const urls = new Map<string, string>();
  const chosen = new Set<string>();
  for (const { field, value, url, ticked, change } of proposalWeb(row, lookup).values) {
    if (!ticked) continue;
    if (field.startsWith('attributes.')) proposal.attributes[field.slice(11)] = value;
    else if (field.startsWith('extra:')) {
      const label = field.slice(6);
      proposal.extraDetails = [...proposal.extraDetails.filter((each) => each.label.toLowerCase() !== label.toLowerCase()), { label, value: String(value) }];
    } else Object.assign(proposal, { [field]: value });
    urls.set(field, url);
    if (change === 'differs') chosen.add(field);
  }
  return { proposal: proposal as P, urls, chosen };
}
