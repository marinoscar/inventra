// What reading a room or a piece of storage from a photo (`capture.place`) needs
// from a model. Registered by `./ai.slice.ts`; used by `domain/capture/place.job.ts`.
import type { AiFeatureDefinition } from '@marinoscar/platform-api/ai';

/** The feature id. Stable: never reuse it for something else. */
export const CAPTURE_PLACE_FEATURE_ID = 'capture_place';

export const CAPTURE_PLACE_FEATURE: AiFeatureDefinition = {
  id: CAPTURE_PLACE_FEATURE_ID,
  label: 'Capture: record a place from a photo',
  group: 'Capture',
  needs: ['responses', 'structured_output', 'vision_input'],
  inputModalities: ['text', 'image'],
  providers: null,
};
