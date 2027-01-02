// "Bought before" (#122): the pure rule. Every seller is invented.
import { boughtBefore, chooseWaiting } from '../../src/domain/capture/bought-before';
import type { Waiting } from '../../src/domain/stock/put-away.service';

const lot = (id: string, quantity: number, purchase: string | null): Waiting => ({
  lotId: id,
  assetId: null,
  productId: 'bulb',
  name: 'LED bulb',
  categoryId: null,
  quantity,
  unit: 'count',
  purchase: purchase ? { id: purchase, seller: 'Northgate Hardware', purchasedOn: '2026-12-12' } : null,
});

const picked = (quantity: number, waiting: Waiting[], from?: string | null) =>
  chooseWaiting(quantity, waiting, from).map(({ thing, amount }) => [thing.lotId, amount]);

describe('bought before', () => {
  const eight = [lot('a', 8, 'dec')];

  it('equal: moves them all and adds nothing', () => {
    expect(boughtBefore(8, eight)).toMatchObject({ waiting: 8, move: 8, add: 0 });
    expect(picked(8, eight)).toEqual([['a', 8]]);
  });

  it('more in the photo: moves those and says how many more', () => {
    expect(boughtBefore(10, eight)).toMatchObject({ move: 8, add: 2 });
  });

  it('fewer in the photo: moves that many', () => {
    expect(boughtBefore(3, eight)).toMatchObject({ waiting: 8, move: 3, add: 0 });
    expect(picked(3, eight)).toEqual([['a', 3]]);
  });

  it('two purchases: the newest first, or the chosen one', () => {
    const two = [lot('new', 4, 'dec'), lot('old', 6, 'nov')];
    expect(boughtBefore(5, two)!.purchases.map((each) => [each.purchaseId, each.quantity])).toEqual([['dec', 4], ['nov', 6]]);
    expect(picked(5, two)).toEqual([['new', 4], ['old', 1]]);
    expect(picked(5, two, 'nov')).toEqual([['old', 5]]);
  });

  it('no purchase: still asked, with nothing to name; nothing waiting: not asked', () => {
    expect(boughtBefore(2, [lot('a', 2, null)])).toMatchObject({ move: 2, purchases: [{ purchaseId: null, seller: null }] });
    expect(boughtBefore(2, [])).toBeNull();
  });
});
