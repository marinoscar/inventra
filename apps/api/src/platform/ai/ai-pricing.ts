// What the AI models this app uses cost, bound to the platform's pricing port in
// `ai.config.ts`: the usage page's Cost column and the cost kept with a capture.
// USD per million tokens. A model that is not listed has no cost (unknown is
// left unknown, never guessed). No environment variable: prices are code, with
// where and when each was read.
import type { AiCost, AiPricing, AiPricingUsage } from '@marinoscar/platform-api/ai';

interface Price {
  provider: string;
  model: string;
  input: number;
  /** Input tokens the provider served from its cache. */
  cachedInput: number;
  output: number;
  source: string;
  asOf: string;
}

export const AI_PRICES: readonly Price[] = [
  {
    provider: 'openai',
    model: 'gpt-6-luna',
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    source: 'Third-party price listings, not the provider’s own page',
    asOf: '2027-01',
  },
];

/** A provider answers with a dated snapshot of the model asked for. */
const priceOf = (provider: string, modelId: string) =>
  AI_PRICES.find(
    (price) => price.provider === provider && (modelId === price.model || new RegExp(`^${price.model}-\\d{4}-\\d{2}-\\d{2}$`).test(modelId)),
  );

export class AiPriceList implements AiPricing {
  costFor({ provider, modelId, operation, inputTokens, outputTokens, cachedInputTokens, units }: AiPricingUsage): AiCost | null {
    const price = priceOf(provider, modelId);
    // Only text generation billed by tokens is priced.
    if (!price || operation !== 'responses' || Object.keys(units).length > 0) return null;
    // Every provider counts cached input as part of the input, and reasoning as part of the output.
    const cached = Math.min(cachedInputTokens, inputTokens);
    const amount = ((inputTokens - cached) * price.input + cached * price.cachedInput + outputTokens * price.output) / 1_000_000;
    return { amount, currency: 'USD' };
  }
}
