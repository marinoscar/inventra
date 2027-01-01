import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { registerErrorCode } from '@marinoscar/platform-api/core';

const CODES = {
  EVIDENCE_TYPE_NOT_ALLOWED: { status: 400, message: 'Only JPEG, PNG, WebP, HEIC and PDF files can be kept.' },
  EVIDENCE_TOO_LARGE: { status: 400, message: 'A file can be at most 25 MB.' },
  EVIDENCE_NOT_CHECKABLE: {
    status: 400,
    message: 'This photo could not be checked for the place it was taken. Save a new copy of it and try again.',
  },
  EVIDENCE_NOT_READY: { status: 409, message: 'The upload has not finished yet. Try again in a moment.' },
  EVIDENCE_NOT_A_PHOTO: { status: 400, message: 'Only a photo can be framed or used as a main picture.' },
  EVIDENCE_PREVIEW_NOT_WANTED: { status: 409, message: 'Only a PDF without a preview takes one.' },
  EVIDENCE_PREVIEW_INVALID: { status: 400, message: 'The preview must be a JPEG, PNG or WebP picture of at most 5 MB and 4096 px a side.' },
  EVIDENCE_IN_USE: { status: 409, message: 'Deleting this file removes what supports other records.' },
} as const;

export type EvidenceErrorCode = keyof typeof CODES;

for (const [code, { status, message }] of Object.entries(CODES)) {
  registerErrorCode({ code, status, description: message });
}

export function evidenceError(code: EvidenceErrorCode, details?: Record<string, unknown>) {
  const { status, message } = CODES[code];
  const body = { code, message, ...(details ? { details } : {}) };
  return status === 400 ? new BadRequestException(body) : new ConflictException(body);
}

/** Another household's record answers the same as a missing one. */
export const evidenceNotFound = () => new NotFoundException('Evidence not found');
export const linkNotFound = () => new NotFoundException('Link not found');
export const fileNotFound = () => new NotFoundException('File not found');
