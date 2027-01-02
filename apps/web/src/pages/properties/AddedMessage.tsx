import { useEffect, useState } from 'react';

import { UndoMessage } from '../inventory/actions/UndoMessage';
import { clearAdded, peekAdded } from '../inventory/added';
import { undoRefusal } from '../inventory/movementApi';

/** "Added Claw hammer" with Undo, once, on the place it was added from. */
export function AddedMessage({ pageId, onUndone }: { pageId: string; onUndone: () => void }) {
  const [added, setAdded] = useState(() => peekAdded(pageId));
  useEffect(clearAdded, []);
  if (!added) return null;

  return (
    <UndoMessage
      title={added.title}
      detail={added.detail}
      undoable
      onUndo={async () => {
        await added.undo();
        onUndone();
        return { title: 'Undone.', detail: added.undone };
      }}
      refusal={undoRefusal}
      onClose={() => setAdded(null)}
    />
  );
}
