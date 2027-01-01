import { Module } from '@nestjs/common';

/**
 * What things are: products, and the individual assets a person tracks.
 *
 * Owns:
 * - Product: a reusable identity with a category and typed attributes.
 * - Asset: one physical thing with its own identity and life.
 *
 * Rules:
 * - A product never has a quantity or a place.
 * - Attributes are checked by a versioned category definition, never free-form JSON.
 *   Anything else is an extra detail: searchable, and no rule depends on it.
 * - An inferred fact is stored as inferred until a person or a document confirms it.
 *
 * Status: skeleton, no routes or tables yet. Built by E02, issue #3.
 */
@Module({})
export class CatalogModule {}
