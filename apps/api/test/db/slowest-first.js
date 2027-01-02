const { default: Sequencer } = require('@jest/test-sequencer');

/** The longest files, the longest first. Started last, one of them runs on alone after the others end. */
const SLOWEST = [
  'capture/add-many.db.spec.ts',
  'stock/review-fixes.db.spec.ts',
  'capture/already-here.db.spec.ts',
  'stock/ledger-property.db.spec.ts',
  'capture/groups.db.spec.ts',
];

const rank = (test) => {
  const place = SLOWEST.findIndex((file) => test.path.endsWith(file));
  return place === -1 ? SLOWEST.length : place;
};
/** Keeps the order of the files that are not listed (`sort` is stable). */
const slowFirst = (tests) => [...tests].sort((a, b) => rank(a) - rank(b));

module.exports = class SlowestFirst extends Sequencer {
  /**
   * Deals the files out, the longest first, and turns round at each end
   * (1 2 3 3 2 1), so that the shard with the longest file gets no other long
   * one early. Jest's own split goes by a hash of the path.
   */
  shard(tests, { shardIndex, shardCount }) {
    const byPath = [...tests].sort((a, b) => (a.path < b.path ? -1 : 1));
    return slowFirst(byPath).filter((_, index) => {
      const step = index % (2 * shardCount);
      return Math.min(step, 2 * shardCount - 1 - step) === shardIndex - 1;
    });
  }

  sort(tests) {
    return slowFirst(super.sort(tests));
  }
};
