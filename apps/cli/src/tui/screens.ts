import type { TuiScreenRegistration } from '@marinoscar/platform-cli/tui';

/** The Inventory group's screens. Loaded only when opened: no ink at import. */
export const INVENTORY_SCREENS: TuiScreenRegistration[] = [
  { route: 'find', label: 'Find', order: 101, load: async () => (await import('./find.js')).FindScreen },
  { route: 'places', label: 'Places', order: 102, load: async () => (await import('./places.js')).PlacesScreen },
];
