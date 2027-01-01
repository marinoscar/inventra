import type { PlannedPageProps } from '../pages/PlannedPage';

/**
 * The MVP destinations that are not built yet. Each entry goes away when its
 * epic ships the page (docs/ROADMAP.md).
 */
export const PLANNED_PAGES = {
  ask: {
    title: 'Ask',
    summary: 'Ask what you own, where it is and how much is left, or say what happened and confirm the change.',
    includes: ['Answers from your own records, with links to the source', 'Changes you review before they are saved', 'What needs your attention today'],
    epic: 8,
  },
  inventory: {
    title: 'Inventory',
    summary: 'Everything you own, added by photo, barcode or hand.',
    includes: ['Assets you track one by one and stock you count', 'Search by name, by trait or by photo', 'Use, add, move and correct, with every change recorded'],
    epic: 3,
  },
  properties: {
    title: 'Properties',
    summary: 'Your homes and the rooms, shelves and boxes inside them.',
    includes: ['Several properties in one household', 'Places inside places, as deep as you need', 'Printed labels that open a place'],
    epic: 2,
  },
} as const satisfies Record<string, PlannedPageProps>;
