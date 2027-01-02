import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CODES = {
  NOT_ENOUGH_STOCK: { status: 409, message: 'There is not that much here.' },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: 'This Idempotency-Key was already used for a different request.' },
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, message: 'Send an Idempotency-Key header of 1 to 80 characters.' },
  NOTHING_TO_MOVE: { status: 409, message: 'There is nothing in this place to move.' },
  ALREADY_THERE: { status: 409, message: 'It is already in that place.' },
  TOO_MUCH_TO_MOVE: { status: 409, message: 'There is too much here to move at once. Move some of it first.' },
  NOT_WAITING: { status: 409, message: 'Something was moved meanwhile. Nothing was put away.' },
  ALREADY_UNDONE: { status: 409, message: 'This was already undone.' },
  UNDO_IS_FINAL: { status: 409, message: 'An undo cannot be undone. Do the action again instead.' },
  UNDO_NOT_POSSIBLE: { status: 409, message: 'Something changed since, so this cannot be undone.' },
  PURCHASE_EXISTS: { status: 409, message: 'This order from this seller is already recorded. Add to that purchase.' },
  PURCHASE_NEEDS_IDENTITY: { status: 400, message: 'A purchase needs at least the seller, the date or a number.' },
  RETURN_DAYS_NEED_SELLER: { status: 400, message: 'Name the seller to say how many days it allows.' },
} as const;

export type StockErrorCode = keyof typeof CODES;

for (const [code, { status, message }] of Object.entries(CODES)) {
  registerErrorCode({ code, status, description: message });
}

export function stockError(code: StockErrorCode, details?: Record<string, unknown>, sentence?: string) {
  const { status } = CODES[code];
  const message = sentence ?? CODES[code].message;
  const body = { code, message, ...(details ? { details } : {}) };
  return status === 400 ? new BadRequestException(body) : new ConflictException(body);
}

/** Another household's record answers the same as a missing one. */
export const lotNotFound = () => new NotFoundException('Lot not found');
export const movementNotFound = () => new NotFoundException('Movement not found');
export const purchaseNotFound = () => new NotFoundException('Purchase not found');
