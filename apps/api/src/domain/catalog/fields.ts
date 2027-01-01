import { z } from 'zod';

/** Shapes shared by the catalog's and stock's schemas. */
export const id = z.uuid().toLowerCase();
export const text = (max: number) => z.string().trim().min(1).max(max);
export const date = z.iso.date();
/** The `updatedAt` the caller read; a stale one is refused. */
export const updatedAt = z.iso.datetime();
/** At most 12 digits, 3 of them decimals, as the columns hold. */
export const amount = z.number().max(999_999_999.999).multipleOf(0.001);

export const somethingToChange = (patch: object) => Object.keys(patch).some((key) => key !== 'updatedAt');
export const NOTHING = { message: 'Nothing to update' };

/** The facts for a record just created: every field the caller gave a value. */
export const given = (input: Record<string, unknown>, fields: readonly string[]) =>
  fields
    .filter((field) => {
      const value = input[field];
      return value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0);
    })
    .map((field) => ({ field, changed: true }));

const plain = (value: unknown): string => JSON.stringify(value instanceof Date ? value.toISOString() : (value ?? null));

/**
 * The facts for a change: the fields whose value differs, plus (when a person
 * checked the thing) every field they looked at.
 */
export function written(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: readonly string[],
  all = false,
) {
  return fields
    .map((field) => {
      const value = after[field];
      return { field, changed: plain(before[field]) !== plain(value), cleared: value === null || value === undefined };
    })
    .filter((write) => all || write.changed);
}
