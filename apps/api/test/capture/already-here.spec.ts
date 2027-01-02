// The "already here" rule (pure): the same place, a place inside, another
// place, a count that differs, "It is another". And the one matcher rule that
// serves it: the same name on the very same photo. Every record is invented.
import { knownAs, scopeOf, standingOf, type ComparedProduct, type Seen } from '../../src/domain/capture/already-here';
import { matchThing } from '../../src/domain/capture/matcher';

// Garage holds Workbench, which holds Drawer. Kitchen is somewhere else.
const BRANCHES: Record<string, string[]> = {
  garage: ['garage', 'workbench', 'drawer'],
  workbench: ['workbench', 'drawer'],
  drawer: ['drawer'],
  kitchen: ['kitchen'],
};
const branchOf = (id: string) => new Set(BRANCHES[id]);

const found = (productId: string, outcome = 'match') => ({ outcome, rule: 'model', reason: null, candidates: [{ productId, name: 'x', reason: null }] });
const seen = (over: Partial<Seen> = {}): Seen => ({
  id: 'row',
  status: 'ready',
  productId: 'drill',
  placeId: null,
  match: found('drill'),
  anotherOfProductId: null,
  quantity: 8,
  ...over,
});
const held = (...places: Array<[string | null, number, number?]>): ComparedProduct => ({
  id: 'drill',
  name: 'Invented drill',
  trackedAs: 'stock',
  places: places.map(([placeId, stock, assets = 0]) => ({ placeId, stock, assets })),
});
const standing = (proposal: Seen, product: ComparedProduct, place: string | null = 'garage', trackAs: 'stock' | 'asset' = 'stock') =>
  standingOf(proposal, place, product, branchOf, trackAs);

describe('already here', () => {
  it('is what is recorded in the place, with what the photos show beside it', () => {
    expect(standing(seen(), held(['garage', 3]))).toEqual({
      alreadyHere: {
        productId: 'drill',
        productName: 'Invented drill',
        held: 3,
        counted: true,
        seen: 8,
        toAdd: 8,
        blocked: null,
        scopePlaceId: 'garage',
      },
      heldElsewhere: 0,
    });
  });

  it('counts the places inside, and keeps other places apart', () => {
    expect(standing(seen(), held(['garage', 1], ['drawer', 2], ['kitchen', 10], [null, 0.5]))).toMatchObject({
      alreadyHere: { held: 3 },
      heldElsewhere: 10.5,
    });
  });

  it('is not what is only in another place, which is said instead', () => {
    expect(standing(seen(), held(['kitchen', 10]))).toEqual({ alreadyHere: null, heldElsewhere: 10 });
    // A lot that was used up is not a thing in a place.
    expect(standing(seen(), held(['garage', 0]))).toEqual({ alreadyHere: null, heldElsewhere: 0 });
  });

  it('looks in the whole capture’s place for a row sent inside it, and in its own place for one sent outside', () => {
    expect(scopeOf('garage', 'workbench', branchOf)).toBe('garage');
    expect(scopeOf('garage', null, branchOf)).toBe('garage');
    expect(scopeOf('garage', 'kitchen', branchOf)).toBe('kitchen');
    expect(standing(seen({ placeId: 'workbench' }), held(['garage', 3])).alreadyHere).toMatchObject({ held: 3 });
    expect(standing(seen({ placeId: 'kitchen' }), held(['garage', 3])).alreadyHere).toBeNull();
    expect(standing(seen({ placeId: 'kitchen' }), held(['kitchen', 3])).alreadyHere).toMatchObject({ held: 3 });
  });

  it('has no count to set for things tracked one by one', () => {
    expect(standing(seen(), held(['garage', 0, 2]), 'garage', 'asset').alreadyHere).toMatchObject({ held: 2, counted: false });
    expect(standing(seen(), held(['garage', 1, 2])).alreadyHere).toMatchObject({ held: 3, counted: false });
  });

  it('is not said once it is another one of that product', () => {
    expect(standing(seen({ anotherOfProductId: 'drill' }), held(['garage', 3], ['kitchen', 1]))).toEqual({ alreadyHere: null, heldElsewhere: 1 });
    // Another one of something else says nothing about this one.
    expect(standing(seen({ anotherOfProductId: 'saw' }), held(['garage', 3])).alreadyHere).toMatchObject({ held: 3 });
  });

  it('needs a match or a likely one, an open row and a place', () => {
    expect(knownAs(seen({ match: found('drill', 'likely') }))).toBe('drill');
    for (const proposal of [
      seen({ match: found('drill', 'possible') }),
      seen({ match: null }),
      seen({ productId: null }),
      // The person chose a product the matcher did not find.
      seen({ match: found('saw') }),
      seen({ status: 'accepted' }),
      seen({ status: 'rejected' }),
    ]) {
      expect(standing(proposal, held(['garage', 3]))).toEqual({ alreadyHere: null, heldElsewhere: 0 });
    }
    expect(standing(seen(), held(['garage', 3]), null).alreadyHere).toBeNull();
    expect(standing(seen({ status: 'needs_answer' }), held(['garage', 3])).alreadyHere).not.toBeNull();
  });
});

describe('several rows of one counted thing', () => {
  const row = (id: string, quantity: number, over: Partial<Seen> = {}) => seen({ id, quantity, ...over });
  const of = (rows: Seen[], looking = false, product = held(['garage', 1])) =>
    standingOf(rows[0]!, 'garage', product, branchOf, 'stock', { rows, looking }).alreadyHere!;

  it('are one number: what the photos show is their sum, and what is still undecided can be added', () => {
    expect(of([row('a', 2), row('b', 3, { placeId: 'workbench' })])).toMatchObject({ seen: 5, toAdd: 5, blocked: null });
    expect(of([row('a', 2), row('b', 3, { status: 'accepted', acceptedProductId: 'drill' })])).toMatchObject({ seen: 5, toAdd: 2 });
  });

  it('leave out what was set aside, what is another one, another product and another place', () => {
    const others = [
      row('b', 3, { status: 'rejected' }),
      row('c', 3, { anotherOfProductId: 'drill' }),
      row('d', 3, { productId: 'saw', match: found('saw') }),
      row('e', 3, { placeId: 'kitchen' }),
    ];
    expect(of([row('a', 2), ...others])).toMatchObject({ seen: 2, toAdd: 2 });
  });

  it('are not settled while photos are looked at or one of them has a question', () => {
    expect(of([row('a', 2)], true).blocked).toBe('looking');
    expect(of([row('a', 2), row('b', 1, { status: 'needs_answer' })], true).blocked).toBe('question');
  });
});

describe('the same name on the same photo', () => {
  const left = { x: 0.05, y: 0.1, w: 0.3, h: 0.5 };
  const right = { x: 0.6, y: 0.1, w: 0.3, h: 0.5 };
  const on = (box: typeof left | null, evidenceId = 'photo-1') => [{ evidenceId, box }];
  const proof = (box: typeof left | null) => new Map([['photo-1', [box]]]);
  const candidates = [{ id: 'hammer', name: 'Claw hammer', shownIn: proof(left) }];

  it('is a match at the same spot, or where no spot was said', () => {
    for (const box of [left, { ...left, x: 0.08 }, null]) {
      expect(matchThing({ name: 'claw hammer', seenOn: on(box) }, candidates)).toMatchObject({ outcome: 'match', reason: 'Same photo as before' });
    }
  });

  it('is only a possibility elsewhere on it or on another photo, and nothing with another name', () => {
    expect(matchThing({ name: 'Claw hammer', seenOn: on(right) }, candidates).outcome).toBe('possible');
    expect(matchThing({ name: 'Claw hammer', seenOn: on(left, 'photo-2') }, candidates).outcome).toBe('possible');
    expect(matchThing({ name: 'Rubber claw hammer', seenOn: on(left) }, candidates).outcome).toBe('possible');
    expect(matchThing({ name: 'Saw', seenOn: on(left) }, candidates).outcome).toBe('none');
  });

  it('pairs each of two same-named things with the one at its spot, and asks when spots cannot tell', () => {
    const two = [
      { id: 'left', name: 'Jar', shownIn: proof(left) },
      { id: 'right', name: 'Jar', shownIn: proof(right) },
    ];
    for (const [box, id] of [[left, 'left'], [right, 'right']] as const) {
      expect(matchThing({ name: 'Jar', seenOn: on(box) }, two)).toMatchObject({ outcome: 'match', candidates: [{ productId: id }] });
    }
    expect(matchThing({ name: 'Jar', seenOn: on(null) }, two)).toMatchObject({ outcome: 'likely', candidates: [{}, {}] });
  });

  it('is not another brand, model or category of the same name', () => {
    const alpha = [{ id: 'alpha', name: 'Cordless drill', brand: 'Alpha', model: 'A-1', categoryId: 'tools', shownIn: proof(left) }];
    for (const other of [{ brand: 'Beta' }, { model: 'B-2' }, { categoryId: 'appliances' }]) {
      expect(matchThing({ name: 'Cordless drill', seenOn: on(left), ...other }, alpha).outcome).not.toBe('match');
    }
  });
});
