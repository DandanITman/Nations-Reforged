// Suppression and fatigue (docs/TECH.md section 15.6). Suppression comes from incoming fire
// (projectiles.ts, artillery.ts) and only spoils aim. A Town Hall shelter clears it; Inspire holds it off.
// There is no morale: a squad fights until it dies or leaves by order (or the retreat order).

import { inspired } from '../generals/buffs';
import type { World } from '../World';
import { FATIGUE_MELEE, FATIGUE_REST, FATIGUE_RUN, FATIGUE_WALK, FATIGUE_WALK_CAP, SUPPRESS_DECAY } from './constants';
import { desertHeat } from '../nations/egypt';
import { supplyTire } from './supply';

/** Fatigue per soldier: up walking, running and in melee; down at rest. */
export function stepFatigue(world: World, dt: number): void {
  for (let i = 0; i < world.squads.length; i++) {
    const sq = world.squads[i]!;
    // Only a charge tires fast. Travel, a retreat included, counts as marching (always run, TECH 32).
    const sprint = sq.charging;
    // Out of supply men tire faster (round 10b, supply.ts).
    // Egypt's Desert Heat (round 10b): out of supply in Egyptian land, men tire faster still.
    const tire = supplyTire(sq) * desertHeat(world, sq);
    for (let j = 0; j < sq.soldiers.length; j++) {
      const so = sq.soldiers[j]!;
      if (!so.alive) continue;
      let rate: number;
      if (so.foe !== -1) rate = FATIGUE_MELEE * tire;
      else if (so.gait === 'idle') rate = -FATIGUE_REST;
      else if (sprint) rate = FATIGUE_RUN * tire;
      else rate = so.fatigue < FATIGUE_WALK_CAP ? FATIGUE_WALK * tire : 0;
      const f = so.fatigue + rate * dt;
      so.fatigue = f < 0 ? 0 : f > 1 ? 1 : f;
    }
  }
}

/** Suppression decays when not under fire. Sheltered (Town Hall) or inspired squads carry none. */
export function stepSuppression(world: World, dt: number): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed) continue;
    if (sq.garrison >= 0 || inspired(sq, time)) {
      sq.suppression = 0;
      continue;
    }
    if (sq.suppression > 0) sq.suppression = Math.max(0, sq.suppression - SUPPRESS_DECAY * dt);
  }
}
