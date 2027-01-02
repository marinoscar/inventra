// What reading a file added to an item (`capture.complete`) needs from a model.
// Registered by `./ai.slice.ts`; used by `domain/capture/completion.job.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const CAPTURE_COMPLETE_FEATURE_ID = 'capture_complete';

export const CAPTURE_COMPLETE_FEATURE: AiFeatureDefinition = {
  id: CAPTURE_COMPLETE_FEATURE_ID,
  label: 'Capture: fill in an item from a file',
  group: 'Capture',
  needs: ['responses', 'structured_output', 'vision_input'],
  inputModalities: ['text', 'image'],
  providers: null,
};
