// The people of a Longhouse's wings (round 18): two elders who talk across the fire of the Elders' circle while
// it earns its knowledge, and the healer who stirs the bowl of the Medicine wing. Few, and only where the player
// built the wing: plain houses stay quiet. Render only.

import type { Building } from '../../sim/types';
import type { World } from '../../sim/World';
import type { Standing } from './Errands';
import type { TownRole, Townspeople } from './townspeople';

/** Where the two wings stand in the model (kit/westernServices.ts). */
const WING_X = 1.09;
const WING_Z = 1.42;
/** From the middle of a wing: x, z, the way they look and what they do. */
const ELDERS: readonly (readonly [number, number, number, TownRole])[] = [[-0.62, 1.05, 1.75, 'talk'], [0.62, 1.05, -1.75, 'talk']];
const HEALER: typeof ELDERS = [[0.1, 1.1, Math.PI, 'seller']];

export const hasWingFolk = (world: World, b: Building): boolean =>
  b.type === 'house' && world.players[b.owner]?.nation === 'haudenosaunee' && !!b.additions?.some((a) => a === 'ha_elders' || a === 'ha_medicine');

export function wingFolk(people: Townspeople, s: Standing, color: number, distanceSq: number): void {
  const wings = s.b.additions!;
  for (let i = 0; i < 2 && i < wings.length; i++) {
    const folk = wings[i] === 'ha_elders' ? ELDERS : wings[i] === 'ha_medicine' ? HEALER : null;
    if (!folk) continue;
    for (let k = 0; k < folk.length; k++) {
      const [fx, fz, face, role] = folk[k]!;
      const x = (i === 0 ? -WING_X : WING_X) + fx, z = (WING_Z + fz) * s.kz;
      people.add(s.x + x * s.cos + z * s.sin, s.y + 0.02, s.z - x * s.sin + z * s.cos, s.rot + face, 'haudenosaunee', color, s.b.id * 31 + i * 5 + k, role, 0, false, distanceSq);
    }
  }
}
