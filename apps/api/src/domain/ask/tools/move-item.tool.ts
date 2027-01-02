import type { Principal } from '@marinoscar/platform-api/core';
import { z } from 'zod';

import { id } from '../../catalog/fields';
import { MovementsController } from '../../stock/movements.controller';
import { searchQuerySchema } from '../../search/search.schemas';
import { placeNames, type ToolDeps } from './deps';
import { holds, mayMoveAtOnce, meaningful, sameWords } from './move-policy';
import { proposal } from './proposal';
import { stockChange } from './stock-change';
import { askTool, cut, MAX_ROWS, routePermissions } from './types';

const CALLED = new Set(['name', 'category', 'alsoCalled']);

interface Thing {
  name: string;
  lotId?: string;
  assetId?: string;
  quantity: number;
  at: string[];
  literal: boolean;
}

/** The units and lots that fit these words; `more` when there are too many to list. */
async function things(deps: ToolDeps, principal: Principal, phrase: string): Promise<{ list: Thing[]; more: boolean }> {
  const found = await deps.searches.search(principal, searchQuerySchema.parse({ q: phrase, pageSize: MAX_ROWS }));
  const list: Thing[] = [];
  for (const hit of found.items.filter((item) => item.tier === 'exact')) {
    // Only what a thing is called may move it at once: never "Used for", a description or a label.
    const called = hit.matchedOn.filter((each) => CALLED.has(each.field)).map((each) => each.value);
    const literal = holds([hit.name, hit.category ?? '', ...called], phrase);
    if (hit.assetId) {
      list.push({ name: hit.name, assetId: hit.assetId, quantity: 1, at: hit.places[0]?.path ?? [], literal });
      continue;
    }
    const { lots } = await deps.products.detail(principal, hit.productId);
    for (const lot of lots.filter((each) => each.quantity > 0)) {
      const at = lot.place ? [lot.place.propertyName, ...lot.place.path] : [];
      list.push({ name: hit.name, lotId: lot.id, quantity: lot.quantity, at, literal });
    }
  }
  return { list, more: found.totalPages > 1 };
}

/** Places named exactly so; failing that, those whose names from the property down hold the words. */
async function places(deps: ToolDeps, principal: Principal, phrase: string) {
  const all = await placeNames(deps, principal);
  const named = all.filter((place) => sameWords(place.name, phrase));
  const fitting = named.length
    ? named
    : all.filter((place) => holds(place.path, phrase) && meaningful(phrase).some((word) => holds([place.name], word)));
  return fitting.map((place) => ({ placeId: place.id, name: place.name, path: place.path, named: named.length > 0 }));
}

export const moveItemTool = (deps: ToolDeps) => {
  const permission = routePermissions(MovementsController, 'move');
  return askTool({
    name: 'move_item',
    description:
      'Move a thing to a place. Pass the item and the place in the person\'s own words. It moves at once only when their message asked for exactly that and one item and one place fit; otherwise you get a proposal to confirm, or the choices to ask about. With ids from the choices it only proposes.',
    effect: 'move',
    permission,
    parameters: z.strictObject({
      item: z.string().trim().min(1).max(120).optional(),
      to: z.string().trim().min(1).max(120).optional(),
      lotId: id.optional(),
      assetId: id.optional(),
      toPlaceId: id.optional(),
    }),
    async run(principal, { item, to, lotId, assetId, toPlaceId }, request) {
      if (lotId || assetId || toPlaceId) {
        if (!toPlaceId || !lotId === !assetId) return { error: 'INVALID_ARGUMENTS', message: 'Give toPlaceId and one of lotId or assetId.' };
        return proposal(await stockChange(deps, principal, 'move', { lotId, assetId, toPlaceId }));
      }
      if (!item || !to) return { error: 'INVALID_ARGUMENTS', message: 'Give item and to.' };

      const matches = await things(deps, principal, item);
      const targets = await places(deps, principal, to);
      if (!matches.list.length) return { error: 'ITEM_NOT_FOUND', message: 'Nothing the household has fits that. Use find_items.' };
      if (!targets.length) return { error: 'PLACE_NOT_FOUND', message: 'There is no such place. Use list_places, or propose_place.' };
      if (matches.list.length > 1 || matches.more || targets.length > 1) {
        const itemChoices = cut(matches.list, matches.more);
        const placeChoices = cut(targets);
        return {
          choices: {
            items: itemChoices.rows.map(({ literal: _literal, ...thing }) => thing),
            places: placeChoices.rows.map(({ named: _named, ...place }) => place),
          },
          more: itemChoices.more || placeChoices.more,
        };
      }

      const [thing] = matches.list as [Thing];
      const [place] = targets as [(typeof targets)[number]];
      const subject = thing.assetId ? { assetId: thing.assetId } : { lotId: thing.lotId };
      const asked = request.message;
      if (!asked || !mayMoveAtOnce({ message: asked.text, item, to, items: matches.list, places: targets })) {
        return proposal(await stockChange(deps, principal, 'move', { ...subject, toPlaceId: place.placeId }));
      }
      // One key per message: asking again in the same turn moves nothing twice.
      const done = await deps.movements.move(principal, { ...subject, toPlaceId: place.placeId }, { key: `${request.via}:${asked.id}`.slice(0, 80), via: request.via });
      return { moved: { name: thing.name, quantity: thing.quantity, from: thing.at, to: place.path, movementId: done.movement.id, undoable: done.movement.undoable } };
    },
  });
};
