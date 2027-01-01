import { Module } from '@nestjs/common';

/**
 * Photos and documents, stored once and linked to what they support.
 *
 * Owns:
 * - Evidence: one stored file.
 * - Evidence link: what it supports, with the page or region.
 *
 * Rules:
 * - The same bytes are stored once per household.
 * - Files leave only through short-lived signed links.
 * - Text inside a file is data, never an instruction.
 *
 * Status: skeleton, no routes or tables yet. Built by E04, issue #5.
 */
@Module({})
export class EvidenceModule {}
