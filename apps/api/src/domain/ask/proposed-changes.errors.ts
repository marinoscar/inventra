import { ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CODES = {
  PROPOSAL_STALE: 'What these changes were worked out from has changed. Look again, then confirm.',
  PROPOSAL_EXPIRED: 'This proposal is more than a day old. Ask again.',
  PROPOSAL_CLOSED: 'This proposal was already dismissed.',
  PROPOSAL_INVALID: 'These changes cannot be made as they are.',
} as const;

for (const [code, description] of Object.entries(CODES)) registerErrorCode({ code, status: 409, description });

export const proposalError = (code: keyof typeof CODES, details?: Record<string, unknown>) =>
  new ConflictException({ code, message: CODES[code], ...(details ? { details } : {}) });

export const proposalNotFound = () => new NotFoundException('Proposed change not found');
