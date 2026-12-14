// Incendiary Shot (stone throwers and trebuchets, toggle; data/abilities.ts INCENDIARY). While on the
// engine's stones burn: combat/artillery.ts loads INCENDIARY.reload times slower, combat/projectiles.ts
// marks each stone as burning (Projectile.fire: render draws the flaming trail), and a burning stone does
// INCENDIARY.structure of its damage to structures but adds INCENDIARY.fire to every building it hits
// (combat/torches.ts addFire: the torch fire system burns it down from there).
// The auto rule (the AI) switches it on against buildings that burn well and off for walls of stone.

import { INCENDIARY } from '../../../data/abilities';
import { burnShare } from '../../combat/torches';
import type { AbilityEffect } from '../effect';

export const incendiary: AbilityEffect = {
  start(world, sq, slot) {
    void world;
    void sq;
    slot.live = true;
  },
  auto(world, sq) {
    if (sq.targetBuilding < 0) return false;
    const b = world.getBuilding(sq.targetBuilding);
    return b !== undefined && b.state !== 'razed' && b.type !== 'ditch' && burnShare(b) >= INCENDIARY.autoBurn;
  },
};
