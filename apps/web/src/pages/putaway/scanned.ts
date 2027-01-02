// A place label is read by the phone's camera app, which opens `/l/:code`.
// While the put-away screen is open, that label fills in its place instead.
const KEY = 'inventra.put-away';
const FRESH_MS = 10 * 60_000;

export interface PutAwayDraft {
  chosen: string[];
}

export function holdPutAway(draft: PutAwayDraft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...draft, at: Date.now() }));
  } catch {
    // Without storage a label opens its place, as usual.
  }
}

export function heldPutAway(): PutAwayDraft | null {
  try {
    const held = JSON.parse(localStorage.getItem(KEY) ?? 'null') as (PutAwayDraft & { at: number }) | null;
    return held && Date.now() - held.at < FRESH_MS && Array.isArray(held.chosen) ? held : null;
  } catch {
    return null;
  }
}

export function dropPutAway(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
