import { useEffect, useState } from 'react';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { UndoMessage } from '../inventory/actions/UndoMessage';
import { clearAdded, peekAdded, undoAdded } from '../inventory/added';
import { newKey, undoRefusal } from '../inventory/movementApi';

/** "Added Claw hammer" with Undo, once, on the place it was added from. */
export function AddedMessage({ pageId, onUndone }: { pageId: string; onUndone: () => void }) {
  const { api } = usePlatformHost();
  const [added, setAdded] = useState(() => peekAdded(pageId));
  const [key] = useState(newKey);
  useEffect(clearAdded, []);
  if (!added) return null;

  return (
    <UndoMessage
      title={`Added ${added.name}`}
      detail={added.placeName ? `In ${added.placeName}.` : 'With no place.'}
      undoable
      onUndo={async () => {
        await undoAdded(api, added, key);
        onUndone();
        return { title: 'Undone.', detail: `${added.name} was taken out again.` };
      }}
      refusal={undoRefusal}
      onClose={() => setAdded(null)}
    />
  );
}
