// What identifying the things in a photo (`capture.identify`) needs from a
// model. Registered by `./ai.slice.ts`; used by `domain/capture/identify.job.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const CAPTURE_IDENTIFY_FEATURE_ID = 'capture_identify';

export const CAPTURE_IDENTIFY_FEATURE: AiFeatureDefinition = {
  id: CAPTURE_IDENTIFY_FEATURE_ID,
  label: 'Capture: identify what is in a photo',
  group: 'Capture',
  needs: ['responses', 'structured_output', 'vision_input'],
  inputModalities: ['text', 'image'],
  providers: null,
};
