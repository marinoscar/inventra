import { useRef, useState } from 'react';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { newKey, postMovement, type MovementResult } from '../movementApi';

export interface MovementFailure {
  message: string;
  /** What is there now, when there was not enough. */
  available?: number;
}

function failureOf(error: unknown): MovementFailure {
  if (!isPlatformApiError(error)) return { message: 'Could not reach the server. Try again: it is recorded only once.' };
  if (error.code === 'NOT_ENOUGH_STOCK') {
    const available = (error.details as { available?: number | string } | undefined)?.available;
    if (available !== undefined) return { message: `Not enough. There are ${Number(available)} there now.`, available: Number(available) };
  }
  if (error.code === 'IDEMPOTENCY_KEY_REUSED') return { message: 'This was already saved. Close this and look at the history.' };
  if (error.code === 'NOTHING_TO_MOVE') return { message: 'There is nothing there to move.' };
  return { message: error.message };
}

/**
 * One change, sent from one opened dialog. The idempotency key is made when the
 * dialog opens and kept for every try, so a double tap or a lost answer cannot
 * record twice.
 */
export function useMovement() {
  const { api } = usePlatformHost();
  const [key] = useState(newKey);
  const sending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<MovementFailure | null>(null);

  /** Resolves to the server's answer, or null when it was not recorded (or is already on its way). */
  const record = async (path: 'receive' | 'use' | 'move' | 'adjust' | 'dispose' | 'move-all', body: object): Promise<MovementResult | null> => {
    if (sending.current) return null;
    sending.current = true;
    setSaving(true);
    setFailure(null);
    try {
      return await postMovement(api, path, body, key);
    } catch (e) {
      sending.current = false;
      setSaving(false);
      setFailure(failureOf(e));
      return null;
    }
  };

  return { record, saving, failure };
}
