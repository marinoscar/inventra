import { returnByOf, todayIn } from '../../src/domain/stock/return-by';

const purchase = { returnBy: null, purchasedOn: '2026-12-12' };

describe('the last day something can go back', () => {
  it('comes from the document', () => {
    expect(returnByOf({ ...purchase, returnBy: '2027-01-30', returnBySource: 'read' }, 10)).toEqual({ returnBy: '2027-01-30', returnByBasis: 'document' });
  });

  it('is what a person typed', () => {
    expect(returnByOf({ ...purchase, returnBy: '2027-01-30', returnBySource: 'stated' }, undefined)).toEqual({ returnBy: '2027-01-30', returnByBasis: 'typed' });
  });

  it('is estimated from the days a person set for the seller', () => {
    expect(returnByOf(purchase, 30)).toEqual({ returnBy: '2027-01-11', returnByBasis: 'estimated' });
    expect(returnByOf(purchase, 0)).toEqual({ returnBy: '2026-12-12', returnByBasis: 'estimated' });
  });

  it('is unknown without a date or days: no policy is invented', () => {
    expect(returnByOf(purchase, null)).toEqual({ returnBy: null, returnByBasis: null });
    expect(returnByOf({ returnBy: null, purchasedOn: null }, 30)).toEqual({ returnBy: null, returnByBasis: null });
  });

  it("goes by the person's own day, not the server's", () => {
    const now = new Date('2027-01-31T03:00:00Z');
    expect(todayIn('America/New_York', now)).toBe('2027-01-30');
    expect(todayIn('Europe/Madrid', now)).toBe('2027-01-31');
    expect(todayIn(undefined, now)).toBe('2027-01-31');
  });
});
