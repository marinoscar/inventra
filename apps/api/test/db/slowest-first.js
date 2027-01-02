const { default: Sequencer } = require('@jest/test-sequencer');

/** The longest files. Started last, one of them runs on alone after the others end. */
const SLOWEST = ['capture/add-many.db.spec.ts', 'stock/ledger-property.db.spec.ts', 'stock/review-fixes.db.spec.ts'];

const isSlow = (test) => SLOWEST.some((file) => test.path.endsWith(file));
const slowFirst = (tests) => [...tests.filter(isSlow), ...tests.filter((test) => !isSlow(test))];

module.exports = class SlowestFirst extends Sequencer {
  /** Deals the files out like cards, the longest first, so that no shard gets them all (Jest's own split goes by a hash of the path). */
  shard(tests, { shardIndex, shardCount }) {
    const byPath = [...tests].sort((a, b) => (a.path < b.path ? -1 : 1));
    return slowFirst(byPath).filter((_, index) => index % shardCount === shardIndex - 1);
  }

  sort(tests) {
    return slowFirst(super.sort(tests));
  }
};
