// What the message after an action says. Every number in it is the server's.
import { amount } from '../itemApi';
import type { MovementResult } from '../movementApi';
import { lotPlace } from './lots';

/** "Shelf B has 2", from the lot as the server left it. */
export function lotHas(result: MovementResult, lotId: string | null | undefined, unit: string): string | undefined {
  const lot = result.lots.find((each) => each.id === lotId);
  return lot && `${lotPlace(lot)} has ${amount(lot.quantity, unit)}`;
}

/** " 8 left." when the server says what the product's total now is. */
export const totalNow = (result: MovementResult, unit: string, words: string) =>
  result.total === null ? '' : ` ${amount(result.total, unit)} ${words}.`;
