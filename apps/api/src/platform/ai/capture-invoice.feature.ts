// What reading a receipt or an order (`capture.invoice`) needs from a model.
// Registered by `./ai.slice.ts`; used by `domain/capture/invoice.job.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const CAPTURE_INVOICE_FEATURE_ID = 'capture_invoice';

export const CAPTURE_INVOICE_FEATURE: AiFeatureDefinition = {
  id: CAPTURE_INVOICE_FEATURE_ID,
  label: 'Capture: read a receipt or order',
  group: 'Capture',
  needs: ['responses', 'structured_output', 'vision_input'],
  inputModalities: ['text', 'image'],
  providers: null,
};
