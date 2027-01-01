/** How a fact is known, weakest first (docs/DOMAIN-MODEL.md, "Sources of a fact"). */
export const FACT_SOURCES = ['inferred', 'stated', 'read', 'observed'] as const;
export type FactSource = (typeof FACT_SOURCES)[number];

const strength = (source: FactSource) => FACT_SOURCES.indexOf(source);

/**
 * The source to record for a field after a write, or null to keep what is
 * recorded. A weaker source never replaces a stronger one. The one exception is
 * a person changing the value (`stated`): the earlier proof was about the old
 * value, so the new one is only as good as their word. A null for a CHANGED
 * value from any other source means the value must not be written either.
 */
export function nextSource(current: FactSource | undefined, incoming: FactSource, valueChanged: boolean): FactSource | null {
  if (!current || strength(incoming) >= strength(current)) return incoming;
  return valueChanged && incoming === 'stated' ? incoming : null;
}
