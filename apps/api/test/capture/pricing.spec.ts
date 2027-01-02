// What a model call costs (#33): the app's price list, which the AI slice asks
// after every call.
import { AiPriceList } from '../../src/platform/ai/ai-pricing';

describe('what a call costs', () => {
  const usage = { provider: 'openai', modelId: 'gpt-6-luna', operation: 'responses', requests: 1, inputTokens: 1_000_000, outputTokens: 1_000_000, reasoningTokens: 400_000, cachedInputTokens: 500_000, units: {} };
  const cost = (changes: Partial<typeof usage> = {}) => new AiPriceList().costFor({ ...usage, ...changes });

  it('prices cached input apart, and counts reasoning once, as part of the output', () => {
    expect(cost()).toEqual({ amount: expect.closeTo(0.05 + 0.005 + 0.5, 10), currency: 'USD' });
    expect(cost({ modelId: 'gpt-6-luna-2027-01-01' })).not.toBeNull();
  });

  it('is unknown for a model, provider or kind of work that is not listed', () => {
    expect(cost({ modelId: 'gpt-6-sol' })).toBeNull();
    expect(cost({ modelId: 'gpt-6-luna-mini' })).toBeNull();
    expect(cost({ provider: 'anthropic' })).toBeNull();
    expect(cost({ operation: 'embeddings' })).toBeNull();
  });
});
