// One history entry as a plain sentence. Every number comes from the server; this
// only chooses the words.
import { amount, placeName, type PlaceRef } from './itemApi';
import type { HistorySubject, Movement, MovementLine } from './movementApi';

export interface Entry {
  title: string;
  /** Where it happened, and what was noted. */
  detail: string;
}

const NO_PLACE = 'No place yet';
const named = (place: PlaceRef | null | undefined) => (place ? placeName(place.path) : NO_PLACE);

/** Where a move went. Another property is named by itself: "Lake cabin". */
function destination(from: PlaceRef | null | undefined, to: PlaceRef | null | undefined): string {
  if (!to) return 'no place';
  return from && from.propertyId !== to.propertyId ? to.propertyName : placeName(to.path);
}

/** The lines about what this card shows; a move of a whole place has lines for other things too. */
function linesFor(movement: Movement, subject: HistorySubject): MovementLine[] {
  const own = movement.lines.filter((line) =>
    'assetId' in subject ? line.assetId === subject.assetId : line.productId === subject.productId,
  );
  return own.length ? own : movement.lines;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** How much of this card's thing the entry is about. */
function quantityOf(movement: Movement, lines: MovementLine[]): number {
  if (lines.length === movement.lines.length) return movement.quantity;
  // A move lists what left and what arrived; a lot moved whole is one line with no difference.
  return sum(lines.map((line) => (line.delta > 0 ? line.delta : line.delta === 0 ? line.balanceAfter : 0)));
}

export function describe(movement: Movement, subject: HistorySubject, unit: string): Entry {
  const lines = linesFor(movement, subject);
  const first = lines[0];
  const asset = 'assetId' in subject;
  const of = asset ? '' : ` ${amount(quantityOf(movement, lines), unit)}`;
  const from = lines.find((line) => line.fromPlace)?.fromPlace;
  const to = (lines.find((line) => line.delta > 0 && line.toPlace) ?? lines.find((line) => line.toPlace))?.toPlace;
  const net = sum(lines.map((line) => line.delta));
  const note = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join('. ');
  const where = (place: PlaceRef | null | undefined) => note(named(place), movement.note);

  if (movement.kind === 'move') {
    const back = movement.undoesId ? ' back' : '';
    return { title: `Moved${of}${back} to ${destination(from, to)}`, detail: note(`From ${named(from)}`, movement.note) };
  }
  if (movement.kind === 'adjust') {
    const now = first?.balanceAfter ?? 0;
    const before = now - (first?.delta ?? 0);
    const title = before === now ? `Count checked, ${amount(now, unit)}` : `Count fixed, ${before} to ${amount(now, unit)}`;
    return { title, detail: where(first?.toPlace ?? first?.fromPlace) };
  }
  if (movement.undoesId) {
    const title = net > 0 ? `Undone:${of} put back` : `Undone:${of} taken off`;
    return { title: asset ? 'Undone: brought back' : title, detail: where(to ?? from) };
  }
  if (movement.kind === 'receive') return { title: `Added${of}`, detail: where(to ?? from) };
  if (movement.kind === 'use') return { title: `Used${of}`, detail: where(from ?? to) };
  return { title: asset ? 'Got rid of it' : `Got rid of${of}`, detail: where(from ?? to) };
}

/** "Dec 12", with the year when it is not this one. */
export function historyDate(time: string, now = new Date()): string {
  const date = new Date(time);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date);
}
