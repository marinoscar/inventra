// What exists only for the end-to-end test (#47): the `recorded` AI provider.
// It must be impossible in production, and loud about an input it does not know.
// The booted production app: test-only.db.spec.ts.
import { join } from 'node:path';

import sharp from 'sharp';

import { recordedAnswers } from '../src/platform/ai/recorded/recorded.answers';
import { assertNoRecordedAiInProduction, recordedAiDirectory } from '../src/platform/ai/recorded/recorded.guard';

const fixtures = join(__dirname, '../../../tests/e2e/fixtures/ai');
const photo = async (r: number, g: number, b: number) => {
  const bytes = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();
  return { type: 'image', url: `data:image/jpeg;base64,${bytes.toString('base64')}` };
};
const says = (content: object[] | string, extra: object = {}) => ({ input: [{ type: 'message', role: 'user', content }], ...extra }) as never;

describe('the recorded AI provider', () => {
  it('is only for a process that runs as a test', () => {
    const AI_RECORDED_FIXTURES = fixtures;
    expect(recordedAiDirectory({ NODE_ENV: 'test', AI_RECORDED_FIXTURES })).toBe(fixtures);
    expect(recordedAiDirectory({ NODE_ENV: 'test' })).toBeNull();
    for (const NODE_ENV of ['production', 'development', undefined]) {
      expect(recordedAiDirectory({ NODE_ENV, AI_RECORDED_FIXTURES })).toBeNull();
    }
  });

  it('stops a production deployment that asks for it from starting', () => {
    expect(() => assertNoRecordedAiInProduction({ NODE_ENV: 'production', AI_RECORDED_FIXTURES: fixtures })).toThrow('AI_RECORDED_FIXTURES');
    expect(() => assertNoRecordedAiInProduction({ NODE_ENV: 'production' })).not.toThrow();
  });

  it('fails an input it does not know, naming it', async () => {
    const answers = recordedAnswers(fixtures);
    await expect(answers(says('Where is my boat?', { tools: [{}] }))).rejects.toThrow('feature "ask", input "Where is my boat?"');
    await expect(answers(says([await photo(255, 0, 255)], { structuredOutput: { name: 'identified' } }))).rejects.toThrow('feature "identified", input photos of colour');
  });
});
