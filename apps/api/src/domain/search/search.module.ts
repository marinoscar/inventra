import { Module } from '@nestjs/common';

/**
 * Finds things by name, trait, meaning or photo, and says why they matched.
 *
 * Owns:
 * - Search index entry: derived data that can always be rebuilt.
 *
 * Rules:
 * - Exact facts come from queries; similarity only ranks and suggests.
 * - Search reads other contexts and never changes them.
 * - Text and attribute search work with AI off.
 *
 * Status: skeleton, no routes or tables yet. Built by E06, issue #7.
 */
@Module({})
export class SearchModule {}
