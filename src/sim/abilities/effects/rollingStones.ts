// Rolling Stones (Inca spears and slingers, active; data/horizonWar.ts HIGHLAND). From higher ground the squad
// sends HIGHLAND.stones boulders down at an enemy below: rolling round shot (combat/projectiles.ts rollShot,
// Flight.roll) that the slope keeps going. Each knocks down the first man it meets. On the flat they stop
// after a few meters, so the button asks for a drop, unless Pachacuti called (heroes/cries.ts): then level
// ground will do. Free fields: none.

import { BOULDER, HIGHLAND } from '../../../data/horizonWar';
import { CRY } from '../../../data/heroes';
import { launchFrom } from '../../combat/projectiles';
import { combatStateOf, squadCombatOf } from '../../combat/state';
import { standsHigh } from '../../heroes/buffs';
import type { Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { anchorGap, isEnemySoldiers, nearestEnemySquad } from '../sense';
import { pushWarMove } from '../warMove';

/** The nearest enemy squad below, or null. */
function below(world: World, sq: Squad): Squad | null {
  const y = world.groundY(sq.anchor.x, sq.anchor.z);
  const drop = standsHigh(sq, world.time) ? -HIGHLAND.above : HIGHLAND.drop;
  return nearestEnemySquad(world, sq, HIGHLAND.reach, (e) => isEnemySoldiers(e) && y - world.groundY(e.anchor.x, e.anchor.z) >= drop);
}

export const rollingStones: AbilityEffect = {
  problem(world, sq) {
    return below(world, sq) === null ? 'Needs an enemy on lower ground' : '';
  },
  start(world, sq, slot) {
    slot.live = true;
    const t = below(world, sq);
    if (t === null) return;
    const rng = world.rng;
    const cs = combatStateOf(world);
    const tc = squadCombatOf(t);
    const { x, z } = sq.anchor;
    const d = Math.max(1, Math.hypot(tc.cx - x, tc.cz - z));
    const ux = (tc.cx - x) / d;
    const uz = (tc.cz - z) / d;
    const men = sq.soldiers.filter((s) => s.alive);
    for (let i = 0; i < HIGHLAND.stones; i++) {
      // Side by side along the front, each with a will of its own.
      const off = (i - (HIGHLAND.stones - 1) / 2) * 1.2;
      const sx = x + uz * off + ux * 1.5;
      const sz = z - ux * off + uz * 1.5;
      const tx = tc.cx + uz * off * 0.6 + rng.range(-1.5, 1.5);
      const tz = tc.cz - ux * off * 0.6 + rng.range(-1.5, 1.5);
      const T = Math.hypot(tx - sx, tz - sz) / (HIGHLAND.speed * rng.range(0.85, 1.15));
      const y = world.groundY(sx, sz);
      const so = men[i % men.length]!;
      const f = launchFrom(world, cs, 'roundshot', BOULDER, sq.owner, so.id, sq, -1, sx, y, sz, tx, y, tz, T, null, null, 'wound');
      f.rolling = true;
      f.proj.roll = standsHigh(sq, world.time) ? CRY.stoneDrag : HIGHLAND.drag;
      f.structures = false;
      if (so.foe !== -1) continue;
      so.action = 'torch';
      so.actionStart = world.time;
      so.actionDur = 0.9;
    }
    pushWarMove(world, sq, Math.atan2(ux, uz));
  },
  auto(world, sq) {
    if (sq.charging || sq.engaged) return false;
    const t = below(world, sq);
    return t !== null && anchorGap(sq, t) <= HIGHLAND.autoRange && squadCombatOf(t).alive >= HIGHLAND.autoMen;
  },
};
