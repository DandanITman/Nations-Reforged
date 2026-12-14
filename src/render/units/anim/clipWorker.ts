// Worker side of the clip baker (clipBaker.ts, play-test round 10, perf): bakes the clip set of each
// unit type id it is sent and posts it back (plain data: clips, poses and numbers). Visuals are built
// here too, once per visual, only to measure the held items.

import { getUnitType, type VisualId } from '../../../data/units';
import { buildVisual, type BuiltVisual } from '../build';
import { VISUALS } from '../visuals';
import { typeSet } from './typeSet';

const builts = new Map<VisualId, BuiltVisual>();
const scope = self as unknown as { onmessage: ((e: MessageEvent<string>) => void) | null; postMessage(msg: unknown): void };

scope.onmessage = (e: MessageEvent<string>): void => {
  const id = e.data;
  try {
    const type = getUnitType(id);
    let built = builts.get(type.visual);
    if (built === undefined) {
      built = buildVisual(VISUALS[type.visual]);
      builts.set(type.visual, built);
    }
    scope.postMessage({ id, set: typeSet(type, built) });
  } catch {
    scope.postMessage({ id, set: null });
  }
};
