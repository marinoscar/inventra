// What was just added, carried back to the place it was added from: what to say
// there, and the server command that takes it back.

export interface Added {
  /** The page the message is for. */
  pageId: string;
  title: string;
  detail: string;
  /** What is said once it was taken back. */
  undone: string;
  /** Safe to try again. */
  undo: () => Promise<unknown>;
}

let pending: Added | null = null;

export function leaveAdded(added: Added): void {
  pending = added;
}

/** What is waiting for this page. Read it while rendering, then `clearAdded` in an effect. */
export const peekAdded = (pageId: string): Added | null => (pending?.pageId === pageId ? pending : null);

export function clearAdded(): void {
  pending = null;
}
