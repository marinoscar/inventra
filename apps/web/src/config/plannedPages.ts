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
} as const satisfies Record<string, PlannedPageProps>;
