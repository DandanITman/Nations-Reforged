// Metsubushi (Japan, Iga Shinobi; data/japan.ts SMOKE, tech metsubushi): smoke bombs. Two men throw (the
// sim 'torch' action: render plays the overhand throw) and a cloud of SMOKE.radius meters stands for
// SMOKE.duration seconds where the squad stands (sim/nations/smoke.ts). Shots from or into it aim at
// SMOKE.aim of their chance (combat/ranged.ts), and the Shinobi in their own cloud are hidden again at
// once (heroes/index.ts stepStealth), even right after a fight. Render draws the grey cloud from the
// cloud list (render/effects/ArmyEffects.ts). Free fields: none.

import { SMOKE } from '../../../data/japan';
import { squadCombatOf } from '../../combat/state';
import { heroBuffOf } from '../../heroes/buffs';
import { addSmoke } from '../../nations/smoke';
import type { AbilityEffect } from '../effect';

export const metsubushi: AbilityEffect = {
  problem(world, sq) {
    void world;
    return squadCombatOf(sq).alive === 0 ? 'Nobody left to throw' : '';
  },
  start(world, sq, slot) {
    const sc = squadCombatOf(sq);
    const time = world.time;
    addSmoke(world, sq.owner, sc.alive > 0 ? sc.cx : sq.anchor.x, sc.alive > 0 ? sc.cz : sq.anchor.z);
    // The stealth step treats the squad as not having fought (the cloud hides it), from now on.
    heroBuffOf(sq).foughtAt = -Infinity;
    let thrown = 0;
    const men = sq.soldiers;
    for (let i = 0; i < men.length && thrown < SMOKE.throwers; i++) {
      const so = men[i]!;
      if (!so.alive || so.foe !== -1) continue;
      so.action = 'torch';
      so.actionStart = time;
      so.actionDur = 0.9;
      thrown++;
    }
    slot.live = true;
  },
  auto(world, sq) {
    // An escape and a counter to archers: shot at just now, or worn down in a melee.
    const sc = squadCombatOf(sq);
    if (world.time - sc.missileAt <= SMOKE.autoShotAt && !sq.engaged) return true;
    return sq.engaged && sc.alive <= sq.soldiers.length * SMOKE.autoShare;
  },
};
