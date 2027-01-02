import { BadRequestException, ConflictException, HttpException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

import { nextStatus, type ProposalAction, type ProposalStatus } from './proposal-state';

const CODES = {
  PROPOSAL_STATE: { status: 409, message: 'This was already decided, or still needs an answer.' },
  CAPTURE_STATE: { status: 409, message: 'This capture is not in a state that allows that.' },
  PHOTOS_BEING_READ: { status: 409, message: 'The photos are still being read. Wait a moment, then add it.' },
  CAPTURE_TOO_MANY_PAGES: { status: 400, message: 'A document can have at most 20 pages.' },
  CAPTURE_SAME_UNANSWERED: { status: 409, message: 'Say whether it is the one you already have.' },
  CAPTURE_LINE_RECORDED: { status: 409, message: 'This line is already on that purchase, so nothing was added.' },
  CAPTURE_NOT_A_PHOTO: { status: 400, message: 'Only photos can be captured.' },
  CAPTURE_UNKNOWN_ANSWER: { status: 400, message: 'That is not one of the choices.' },
  CAPTURE_ASSET_QUANTITY: { status: 400, message: 'Things tracked one by one need a whole number from 1 to 40.' },
  ALREADY_HERE: { status: 409, message: 'This is already here, so nothing was added. Check the list again.' },
  NOT_ALREADY_HERE: { status: 409, message: 'This is no longer listed as already here. Check the list again.' },
  CAPTURE_NOT_COUNTED: { status: 409, message: 'This is tracked one by one, so there is no count to set.' },
  ALREADY_HERE_CHANGED: { status: 409, message: 'The number changed since you saw it, so nothing was done. Check it again.' },
  CAPTURE_STILL_LOOKING: { status: 409, message: 'Some photos are still being looked at. Set the count when they are done.' },
  BOUGHT_BEFORE: { status: 409, message: 'Some of this has no place yet. Say whether these are the ones, then add it.' },
  BOUGHT_BEFORE_CHANGED: { status: 409, message: 'What has no place changed since you saw it, so nothing was done. Check it again.' },
  CAPTURE_NEEDS_PLACE: { status: 409, message: 'Say where they are first.' },
  CAPTURE_PLACE_EXISTS: { status: 409, message: 'You already have a place with this name. Add the photo to it?' },
} as const;

export type CaptureErrorCode = keyof typeof CODES;

for (const [code, { status, message }] of Object.entries(CODES)) {
  registerErrorCode({ code, status, description: message });
}

export function captureError(code: CaptureErrorCode, details?: Record<string, unknown>) {
  const { status, message } = CODES[code];
  const body = { code, message, ...(details ? { details } : {}) };
  return status === 400 ? new BadRequestException(body) : new ConflictException(body);
}

/** Another household's record answers the same as a missing one. */
export const captureNotFound = () => new NotFoundException('Capture not found');
export const photoNotFound = () => new NotFoundException('Photo not found');
export const proposalNotFound = () => new NotFoundException('Proposal not found');
export const acceptNotFound = () => new NotFoundException('Accept not found');

/** The state after `action`, or 409 `PROPOSAL_STATE`. */
export function transition(proposal: { id: string; status: string }, action: ProposalAction): ProposalStatus {
  const next = nextStatus(proposal.status as ProposalStatus, action);
  if (!next) throw captureError('PROPOSAL_STATE', { proposalId: proposal.id, status: proposal.status, action });
  return next;
}

/** Runs one proposal's part of an all-or-nothing command, so that a refusal names it (`details.proposalId`). */
export async function naming<T>(proposalId: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const response = error.getResponse();
    const body = (typeof response === 'string' ? { message: response } : response) as { details?: object };
    throw new HttpException({ ...body, details: { ...body.details, proposalId } }, error.getStatus());
  }
}
