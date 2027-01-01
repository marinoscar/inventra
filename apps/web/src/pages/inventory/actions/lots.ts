// How the lots of one product are offered in a form. The API decides what a
// change does; this only chooses what is picked first and what it is called.
import { dateLabel, placeName, type Lot } from '../itemApi';

const dated = (a: string | null, b: string | null) => (a ?? '9999').localeCompare(b ?? '9999');

/** Held lots, the one to take from first: open, then the first to expire, then the oldest. */
export const pickOrder = (lots: Lot[]) =>
  lots
    .filter((lot) => lot.quantity > 0)
    .sort((a, b) => Number(b.state === 'open') - Number(a.state === 'open') || dated(a.expiresOn, b.expiresOn) || dated(a.acquiredOn, b.acquiredOn));

export const lotPlace = (lot: Pick<Lot, 'place'>) => (lot.place ? placeName(lot.place.path) : 'No place yet');

/** "Utility room, Shelf B (4)", with the property and dates only when needed to tell lots apart. */
export function lotLabel(lot: Lot, lots: Lot[]): string {
  const manyHomes = new Set(lots.flatMap((each) => each.place?.propertyId ?? [])).size > 1;
  const name = (each: Lot) => [manyHomes ? each.place?.propertyName : null, lotPlace(each)].filter(Boolean).join(', ');
  const twins = lots.filter((each) => name(each) === name(lot)).length > 1;
  const apart = twins
    ? [lot.state === 'open' ? 'open' : 'sealed', lot.expiresOn && `expires ${dateLabel(lot.expiresOn)}`].filter(Boolean).join(', ')
    : '';
  return `${name(lot)}${apart ? `, ${apart}` : ''} (${lot.quantity})`;
}

/** Why this lot was picked, when there was a choice. */
export function pickedBecause(lot: Lot, lots: Lot[]): string | undefined {
  if (lots.length < 2 || lot.id !== lots[0]?.id) return undefined;
  if (lot.state === 'open') return 'Picked first: it is open.';
  if (lot.expiresOn) return `Picked first: it expires first, on ${dateLabel(lot.expiresOn)}.`;
  return undefined;
}
