import { Module } from '@nestjs/common';

/**
 * Properties and the places inside them: a house, a room, a shelf, a box.
 *
 * Owns:
 * - Property: a site a household manages.
 * - Place: a node in one property's tree.
 *
 * Rules:
 * - A place has one parent, and moving it never creates a cycle.
 * - A place that holds something cannot be deleted.
 * - Where an item is belongs to stock; this context never stores item quantities.
 *
 * Status: skeleton, no routes or tables yet. Built by E01, issue #2.
 */
@Module({})
export class PlacesModule {}
