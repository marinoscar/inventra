// Which row is looked at, and which things are ticked to be added.
import { useCallback, useState } from 'react';

import type { Proposal } from '../api';

/**
 * Ready things start ticked. Once the list has been shown, what turns up later
 * is not ticked for the person: it is counted as new until they take it.
 */
export function useSelection(all: Proposal[], open: Proposal[], addable: Proposal[]) {
  const [selected, setSelected] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  /** The photo being moved. */
  const [moving, setMoving] = useState<string | null>(null);
  /** The things that were there when the list was first shown, decided ones too; null: not shown yet. */
  const [seen, setSeen] = useState<ReadonlySet<string> | null>(null);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());

  const openIds = open.map((each) => each.id);
  const allIds = all.map((each) => each.id);
  const known = (id: string) => seen === null || seen.has(id);
  const ticked = addable.filter((each) => known(each.id) && !unticked.has(each.id)).map((each) => each.id);
  const fresh = addable.filter((each) => !known(each.id)).length;

  const ids = allIds.join();
  const look = useCallback(() => setSeen((now) => now ?? new Set(ids.split(',').filter(Boolean))), [ids]);
  const takeNew = () => setSeen((now) => new Set([...(now ?? []), ...allIds]));
  /** These are not news to the person: they made them. */
  const see = (made: readonly string[]) => setSeen((now) => now && new Set([...now, ...made]));
  const tick = useCallback((id: string, checked: boolean) => {
    setUnticked((old) => {
      const next = new Set(old);
      if (checked) next.delete(id);
      else next.add(id);
      return next;
    });
    if (checked) setSeen((now) => (now && !now.has(id) ? new Set([...now, id]) : now));
  }, []);
  /** Everything that is ready, what is new included. */
  const tickAll = () => {
    setUnticked(new Set());
    takeNew();
  };
  /** Nothing: a thing with a question stays unticked once answered, too. */
  const tickNone = () => setUnticked(new Set(openIds));

  return { selected, setSelected, photoId, setPhotoId, moving, setMoving, ticked, fresh, look, takeNew, see, tick, tickAll, tickNone };
}

export type Selection = ReturnType<typeof useSelection>;
