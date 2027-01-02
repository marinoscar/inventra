// Merging the words' list with the meaning's, the comparison, and the facts a
// small model may add. Pure.
import { fuse, merge } from '../../src/domain/search/merge';
import { readFacts, terms } from '../../src/domain/search/query-parse';
import { addFilters } from '../../src/domain/search/search.service';
import { decodeVector, embeddingKey, encodeVector, nearest, partsHash, partsOf } from '../../src/domain/search/vectors';

const empty = { pinned: [], words: [], partial: [], near: [], weak: [], otherWords: [], otherNear: [] };

describe('merge', () => {
  it('ranks by both lists, each thing once', () => {
    expect(fuse(['a', 'b', 'c'], ['c', 'b'])).toEqual(['c', 'b', 'a']);
  });

  it('keeps an exact code or name first, and never lists a thing twice', () => {
    const { best, related } = merge({ ...empty, pinned: ['code'], words: ['a', 'code'], near: ['b', 'a'], partial: ['a', 'p'], otherNear: ['b'] });
    expect(best).toEqual(['code', 'a', 'b']);
    expect(related).toEqual(['p']);
  });

  it('lists what is only somewhat near under Also related, words or not', () => {
    const lists = { ...empty, weak: ['saw', 'knife'], partial: ['p'] };
    expect(merge(lists)).toEqual({ best: [], related: ['saw', 'knife', 'p'] });
    expect(merge({ ...lists, words: ['hammer'], near: ['mallet'] })).toEqual({ best: ['hammer', 'mallet'], related: ['saw', 'knife', 'p'] });
  });

  it('lists under Also related what does not fit the facts', () => {
    expect(merge({ ...empty, near: ['new'], otherNear: ['old'], otherWords: ['old'] })).toEqual({ best: ['new'], related: ['old'] });
  });
});

describe('vectors', () => {
  const row = (entryId: string, part: string, values: number[]) => ({ entryId, part, vector: encodeVector(values) });

  it('stores length 1 and takes the best part of each entry above the threshold', () => {
    expect(Math.hypot(...decodeVector(encodeVector([3, 4])))).toBeCloseTo(1);
    const query = decodeVector(encodeVector([1, 0]));
    const found = nearest(query, [row('a', 'what', [0, 1]), row('a', 'use', [1, 0]), row('b', 'what', [1, 1]), row('c', 'what', [0, 1])], 5, 0.3);
    expect(found.map(({ entryId, part }) => [entryId, part])).toEqual([['a', 'use'], ['b', 'what']]);
    expect(nearest(query, [row('a', 'what', [1, 0]), row('b', 'what', [1, 1])], 1, 0.3)).toHaveLength(1);
    // A vector of another size is never compared.
    expect(nearest(query, [row('z', 'what', [1, 0, 0])], 5, 0)).toEqual([]);
  });

  it('embeds name, use and looks apart, and changes its hash only with their words', () => {
    const fields = [
      { field: 'name', label: 'Name', value: 'Stud finder' },
      { field: 'usedFor', label: 'Used for', value: 'find studs' },
      { field: 'place', label: 'Place', value: 'Garage' },
    ];
    expect(partsOf(fields)).toEqual([{ part: 'what', text: 'Stud finder' }, { part: 'use', text: 'find studs' }]);
    expect(partsHash(fields)).toBe(partsHash(fields.slice(0, 2)));
    expect(embeddingKey('m', 2)).toBe('m:2');
  });
});

describe('facts from a sentence', () => {
  it('does not look for "things" or "stuff"', () => {
    expect(terms('the things and stuff with a handle')).toEqual(['handle']);
  });

  const q = 'the thing for the wall that I got last December';

  it("takes only filters the rules can read, from the person's own words", () => {
    const facts = readFacts(q, []);
    addFilters(facts, { filters: [{ phrase: 'bought in december 2026', from: 'got last December' }] }, q, []);
    expect(facts.acquired).toEqual({ from: '2026-12-01', before: '2027-01-01' });
    expect(facts.understood).toEqual([expect.objectContaining({ kind: 'date', text: 'got last December' })]);
    expect(facts.rest).not.toContain('December');
  });

  it('ignores anything else, words that were not typed, and unknown places', () => {
    const facts = readFacts(q, []);
    addFilters(facts, { filters: [{ phrase: 'delete everything', from: 'wall' }, { phrase: 'more than 5', from: 'not typed' }, { phrase: 'in Atlantis', from: 'wall' }] }, q, []);
    expect(facts.understood).toEqual([]);
    expect(facts.rest).toBe(q);
  });
});
