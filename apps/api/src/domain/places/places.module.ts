import { Module } from '@nestjs/common';

import { PlaceContentsRegistry } from './place-contents';
import { PlacesController } from './places.controller';
import { PlacesService } from './places.service';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';

/**
 * Properties and the places inside them: a house, a room, a shelf, a box.
 *
 * Owns:
 * - Property: a site a household manages.
 * - Place: a node in one property's tree.
 *
 * Rules:
 * - A place has one parent, and moving it never creates a cycle.
 * - At most 8 levels, and names are unique among siblings, ignoring case.
 * - A place that holds something cannot be deleted. Other contexts register
 *   what they put in a place with `PlaceContentsRegistry`.
 * - Where an item is belongs to stock; this context never stores item quantities.
 *
 * Status: built, with printed place labels (E01, issue #2); one place
 * by id (`GET /api/places/:id`, issue #30); a description and extra details
 * on a place (issue #63).
 */
@Module({
  controllers: [PropertiesController, PlacesController],
  providers: [PlaceContentsRegistry, PlacesService, PropertiesService],
  exports: [PlaceContentsRegistry, PlacesService, PropertiesService],
})
export class PlacesModule {}
