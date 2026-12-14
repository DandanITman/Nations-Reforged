import { CAPTURE_LOOP_RATE, captureDrumLoop } from './siegeSounds';
import { SOUND_LIST, soundSeed } from './sounds';

/** Mono samples, in playback variant order. The capture loop always comes last. */
export interface EffectSamples {
  sound: number | 'drums';
  rate: number;
  data: Float32Array;
}

/** The main-thread fallback can resume after any samples delivered by the worker. */
export function* renderEffects(sampleRate: number, ready: readonly number[] = []): Generator<EffectSamples> {
  for (let sound = 0; sound < SOUND_LIST.length; sound++) {
    const def = SOUND_LIST[sound]!;
    const rate = def.rate > 0 ? def.rate : sampleRate;
    for (let variant = ready[sound] ?? 0; variant < def.variants; variant++) {
      yield { sound, rate, data: def.render(rate, soundSeed(sound, variant)) };
    }
  }
  // Keep the capture loop independent of additions to the sound list.
  yield { sound: 'drums', rate: CAPTURE_LOOP_RATE, data: captureDrumLoop(CAPTURE_LOOP_RATE, soundSeed(59, 0)) };
}
