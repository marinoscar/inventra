import { undoRefusal } from '../../src/domain/stock/undo-refusal';

const used = [{ kind: 'use' as const, delta: -2, balanceAfter: 2, occurredAt: new Date('2027-12-15T02:00:00Z') }];

describe('undoRefusal', () => {
  it('names the day as the calendar reads where the thing is', () => {
    expect(undoRefusal(used, false, 'America/Costa_Rica')).toBe('2 of these were used on Dec 14.');
    expect(undoRefusal(used, false)).toBe('2 of these were used on Dec 15.');
  });
});
