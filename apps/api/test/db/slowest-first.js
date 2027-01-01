const { default: Sequencer } = require('@jest/test-sequencer');

/** The longest files. Started last, one of them runs on alone after the others end. */
const SLOWEST = ['stock/ledger-property.db.spec.ts', 'stock/review-fixes.db.spec.ts'];

const isSlow = (test) => SLOWEST.some((file) => test.path.endsWith(file));

module.exports = class SlowestFirst extends Sequencer {
  sort(tests) {
    const sorted = super.sort(tests);
    return [...sorted.filter(isSlow), ...sorted.filter((test) => !isSlow(test))];
  }
};
