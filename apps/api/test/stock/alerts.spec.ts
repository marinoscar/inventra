import { daysBetween, expiryStage, localTime, stageKey } from '../../src/domain/alerts/alerts.rules';

describe('localTime', () => {
  const now = new Date('2026-03-01T23:30:00Z');

  it('is the date and hour of the zone', () => {
    expect(localTime(now, 'UTC')).toEqual({ date: '2026-03-01', hour: 23 });
    expect(localTime(now, 'Pacific/Auckland')).toEqual({ date: '2026-03-02', hour: 12 });
    expect(localTime(now, 'America/Los_Angeles')).toEqual({ date: '2026-03-01', hour: 15 });
    expect(localTime(new Date('2026-03-02T00:10:00Z'), 'UTC').hour).toBe(0);
  });

  it('follows daylight saving changes', () => {
    // 08:00 in New York is 13:00 UTC before the change of March 8, 12:00 after it.
    expect(localTime(new Date('2026-03-07T12:00:00Z'), 'America/New_York').hour).toBe(7);
    expect(localTime(new Date('2026-03-08T12:00:00Z'), 'America/New_York').hour).toBe(8);
    expect(localTime(new Date('2026-11-01T12:00:00Z'), 'America/New_York').hour).toBe(7);
  });

  it('counts an unknown zone as UTC', () => {
    expect(localTime(now, 'Nowhere/At_All')).toEqual({ date: '2026-03-01', hour: 23 });
  });
});

describe('expiryStage', () => {
  const stage = (expiresOn: string) => expiryStage(expiresOn, '2026-03-05', 7);

  it('is due from the days before, on the day and after it', () => {
    expect(stage('2026-03-13')).toBeNull();
    expect(stage('2026-03-12')).toEqual({ kind: 'expiring', threshold: 7 });
    expect(stage('2026-03-06')).toEqual({ kind: 'expiring', threshold: 7 });
    expect(stage('2026-03-05')).toEqual({ kind: 'expiring', threshold: 0 });
    expect(stage('2026-03-04')).toEqual({ kind: 'expired', threshold: -1 });
  });

  it('counts calendar days across a clock change', () => {
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2);
  });

  it('keeps one stage when the days before change', () => {
    expect(stageKey('expiring', 7)).toBe(stageKey('expiring', 10));
    expect(stageKey('expiring', 7)).not.toBe(stageKey('expiring', 0));
  });
});
