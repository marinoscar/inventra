/** The rules of the alerts, without I/O. Dates are `YYYY-MM-DD`. */

/** The date and hour it is in `timeZone`; an unknown zone counts as UTC. */
export function localTime(now: Date, timeZone: string): { date: string; hour: number } {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = format(timeZone);
  } catch {
    formatter = format('UTC');
  }
  const parts = Object.fromEntries(formatter.formatToParts(now).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Whole calendar days from `from` to `to`, whatever the clocks did between. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export interface ExpiryStage {
  kind: 'expiring' | 'expired';
  threshold: number;
}

/** Which alert a lot that expires on `expiresOn` calls for on `today`, if any. */
export function expiryStage(expiresOn: string, today: string, daysBefore: number): ExpiryStage | null {
  const left = daysBetween(today, expiresOn);
  if (left < 0) return { kind: 'expired', threshold: -1 };
  if (left === 0) return { kind: 'expiring', threshold: 0 };
  return left <= daysBefore ? { kind: 'expiring', threshold: daysBefore } : null;
}

/** The same stage, even when the setting for the days before has changed since. */
export const stageKey = (kind: string, threshold: number) => `${kind}:${Math.sign(threshold)}`;
