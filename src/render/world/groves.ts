// The old trees of the sacred groves, drawn with the forest's own trees (trees.ts): same shapes, same
// leaves, same draw calls. They are render only: nobody fells them and they block nobody.

import type { World } from '../../sim/World';
import type { TreeInstance } from '../../sim/map/types';

/** Trees in a grove's ring, and the ring's radius (m). */
const RING = 7;
const RING_R = 8.4;

/** Yaw of an objective's model, by its id. */
export const objectiveYaw = (id: number): number => ((id * 2.399963) % (Math.PI * 2)) - Math.PI;

/** The trees of every sacred grove, standing between the stones of its model (objectives/kit.ts). */
export function groveTrees(world: World): TreeInstance[] {
  const out: TreeInstance[] = [];
  for (const o of world.objectives) {
    if (o.kind !== 'sacredGrove') continue;
    for (let i = 0; i < RING; i++) {
      const a = ((i + 0.5) / RING) * Math.PI * 2 + objectiveYaw(o.id);
      // A planter keeps the tree alive: no grove tree is a dead one.
      out.push({ x: o.x + Math.sin(a) * RING_R, z: o.z + Math.cos(a) * RING_R, planter: -1, scale: 0.85 + (i % 3) * 0.1, kind: 1, rot: a * 3 });
    }
  }
  return out;
}
