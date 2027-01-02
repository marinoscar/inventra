// How a receipt or order reads. Display only: the counts come from the API.
import type { Capture, Proposal } from '../api';

export function money(value: number | null | undefined, currency: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (!currency) return value.toFixed(2);
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value);
}

const ONE: Record<string, string> = { boxes: 'box', batteries: 'battery', pairs: 'pair', sets: 'set' };

export function howMany(proposal: Proposal): string {
  const unit = proposal.line?.unit;
  if (!unit) return String(proposal.quantity);
  return `${proposal.quantity} ${proposal.quantity === 1 ? (ONE[unit] ?? unit.replace(/s$/, '')) : unit}`;
}

/** An order has an order number or is a PDF; else it is a receipt. */
export const titleOf = (capture: Capture): string => {
  const what = capture.invoice?.orderNumber ? 'Order' : 'Receipt';
  return capture.invoice?.seller ? `${what} from ${capture.invoice.seller}` : what;
};
