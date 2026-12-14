// Arrow Storm (Egypt, bowmen of the archer line and the Kushite Archers; data/egypt.ts ARROW_STORM, tech
// ta_seti at the Forge): for the ability's 10 s the men reload ARROW_STORM.rate times as fast
// (sim/nations/egypt.ts stormRate, read where a shot's reload is drawn in combat/ranged.ts; render plays
// the shorter reload clips faster), then every man takes ARROW_STORM.fatigue. Free fields: none.

import { ARROW_STORM } from '../../../data/egypt';
import { squadCombatOf } from '../../combat/state';
import type { AbilityEffect } from '../effect';

export const arrowStorm: AbilityEffect = {
  problem(world, sq) {
    void world;
    return sq.engaged ? 'Cannot shoot in a melee' : '';
  },
  start(world, sq, slot) {
    void world;
    void sq;
    slot.live = true;
  },
  stop(world, sq) {
    void world;
    const men = sq.soldiers;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (so.alive) so.fatigue = Math.min(1, so.fatigue + ARROW_STORM.fatigue);
    }
  },
  auto(world, sq) {
    // Shooting at a target in range while still fresh.
    if (sq.engaged || sq.target === -1 || sq.stance === 'holdFire') return false;
    const t = world.getSquad(sq.target);
    if (t === undefined || t.destroyed) return false;
    const sc = squadCombatOf(sq);
    if (world.time - sc.struckAt > 2) return false;
    let sum = 0;
    let n = 0;
    const men = sq.soldiers;
    for (let i = 0; i < men.length; i++) {
      const so = men[i]!;
      if (!so.alive) continue;
      sum += so.fatigue;
      n++;
    }
    return n > 0 && sum / n < ARROW_STORM.autoFatigue;
  },
};
