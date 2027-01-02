import { failureText, onLabel } from '../pages/capture/display';

describe('onLabel', () => {
  it('reads a value however the label spaces it, and never inside another', () => {
    expect([onLabel('9 W', '9W E26'), onLabel('9W', 'Power 9 W'), onLabel('Warm white', 'SOFT WHITE')]).toEqual([true, true, true]);
    expect([onLabel('9 W', '19W'), onLabel('9 W', '9 Wh'), onLabel('9', '9W'), onLabel('9 W', null)]).toEqual([false, false, false, false]);
  });
});

describe('failureText', () => {
  it('says what to do when there is no key or no model', () => {
    for (const code of ['AI_MODEL_NOT_ENABLED', 'AI_KEY_REQUIRED']) {
      expect(failureText(code)).toMatch(/Settings > AI Keys.*ask the administrator/);
    }
  });
});
