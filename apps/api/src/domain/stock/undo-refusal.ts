import type { MovementKind } from './movements.schemas';

/** A later change to the same lot or asset: what it did, and when. */
export interface LaterLine {
  kind: MovementKind;
  delta: number;
  balanceAfter: number;
  occurredAt: Date;
}

const VERBS: Record<MovementKind, string> = {
  receive: 'added',
  use: 'used',
  move: 'moved',
  adjust: 'counted as gone',
  dispose: 'got rid of',
};

/** "Dec 14", as the calendar reads where the thing is. */
const day = (time: Date, timeZone: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(time);

/** Why an undo is refused, as a sentence. `later` is newest first. */
export function undoRefusal(later: readonly LaterLine[], asset: boolean, timeZone = 'UTC'): string {
  // What took from it: an amount that left, or a lot or asset that went elsewhere whole.
  const taken = later.find((line) => line.delta < 0 || (line.kind === 'move' && line.delta === 0));
  if (!taken) return asset ? 'This has changed since, so it cannot be undone.' : 'There are not enough left to undo this.';
  const verb = VERBS[taken.kind];
  if (asset) return `This was ${verb} on ${day(taken.occurredAt, timeZone)}.`;
  const count = taken.delta < 0 ? -taken.delta : taken.balanceAfter;
  return `${count} of these ${count === 1 ? 'was' : 'were'} ${verb} on ${day(taken.occurredAt, timeZone)}.`;
}
