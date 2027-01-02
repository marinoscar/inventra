import { useState } from 'react';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey, undoMovement, undoRefusal } from '../movementApi';
import type { Recorded } from './types';
import { UndoMessage } from './UndoMessage';

export { MESSAGE_MS } from './UndoMessage';

/** What happened, with the server's new balance, and Undo for ten seconds. */
export function MovementMessage({ recorded, onUndone, onClose }: { recorded: Recorded; onUndone: () => void; onClose: () => void }) {
  const { api } = usePlatformHost();
  const [key] = useState(newKey);
  const { movement } = recorded.result;

  const undo = async () => {
    const { total } = await undoMovement(api, movement.id, key);
    onUndone();
    return { title: total === null ? 'Undone.' : `Undone. ${total} in total.` };
  };

  return (
    <UndoMessage title={recorded.title} detail={recorded.detail} undoable={movement.undoable} onUndo={undo} refusal={undoRefusal} onClose={onClose} />
  );
}
