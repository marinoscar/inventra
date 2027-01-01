import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CODES = {
  NOT_ENOUGH_STOCK: { status: 409, message: 'There is not that much here.' },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: 'This Idempotency-Key was already used for a different request.' },
  IDEMPOTENCY_KEY_REQUIRED: { status: 400, message: 'Send an Idempotency-Key header of 1 to 80 characters.' },
  NOTHING_TO_MOVE: { status: 409, message: 'There is nothing in this place to move.' },
  ALREADY_THERE: { status: 409, message: 'It is already in that place.' },
} as const;

export type StockErrorCode = keyof typeof CODES;

for (const [code, { status, message }] of Object.entries(CODES)) {
  registerErrorCode({ code, status, description: message });
}

export function stockError(code: StockErrorCode, details?: Record<string, unknown>) {
  const { status, message } = CODES[code];
  const body = { code, message, ...(details ? { details } : {}) };
  return status === 400 ? new BadRequestException(body) : new ConflictException(body);
}

/** Another household's record answers the same as a missing one. */
export const lotNotFound = () => new NotFoundException('Lot not found');
