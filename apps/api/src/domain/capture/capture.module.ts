import { Module } from '@nestjs/common';

/**
 * Turns a photo, document or web lookup into proposals a person reviews.
 *
 * Owns:
 * - Capture session: the photos or documents of one capture.
 * - Proposal: one thing that may have been found.
 *
 * Rules:
 * - A proposal is not inventory. Only an accepted one becomes an item, through the catalog and stock commands.
 * - Identification is a queue job that calls AI on the server.
 * - A similarity score alone never confirms a match.
 *
 * Status: skeleton, no routes or tables yet. Built by E05, issue #6, and E10, issue #58.
 */
@Module({})
export class CaptureModule {}
