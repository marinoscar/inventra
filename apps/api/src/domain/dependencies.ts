/**
 * Which domain contexts each context may import. Facts flow up: places and the
 * catalog know nothing about photos or chat, and the two AI-facing contexts
 * (capture, ask) reach inventory only through the contexts that own its rules.
 */
export const DOMAIN_DEPENDENCIES = {
  places: [],
  catalog: [],
  stock: ['places', 'catalog'],
  evidence: [],
  alerts: ['places', 'catalog', 'stock'],
  capture: ['places', 'catalog', 'stock', 'evidence'],
  search: ['places', 'catalog', 'stock', 'evidence'],
  ask: ['places', 'catalog', 'stock', 'evidence', 'capture', 'search'],
} as const satisfies Record<string, readonly string[]>;

export type DomainContext = keyof typeof DOMAIN_DEPENDENCIES;
