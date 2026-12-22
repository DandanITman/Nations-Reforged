// Walking Walls (Kievan Rus archers and gunners, toggle; data/horizonWar.ts WALLS). The men carry big wooden
// shields in front of them: the mantlets of a siege (combat/siegeCover.ts, drawn by render), with
// WALLS.cover of their cover, facing what the squad shoots at or the way it looks. Shots from the side or
// behind pass. With the shields up the squad walks at WALLS.pace (nations/onTheMove.ts trotPace) and loads
// slower. In a melee the shields are down. Free fields: `n` last time enemy shooters were near (auto).

import { WALLS } from '../../../data/horizonWar';
import { dropMantlets, setMantlets } from '../../combat/siegeCover';
import type { Squad } from '../../types';
import type { AbilityEffect } from '../effect';
import { nearestEnemy } from '../sense';
import { pushWarMove } from '../warMove';

const isShooter = (e: Squad): boolean => e.type.role === 'military' && e.type.ranged !== null && e.gun === null;

export const walkingWalls: AbilityEffect = {
  start(world, sq, slot) {
    slot.n = world.time;
    pushWarMove(world, sq);
  },
  stop(world, sq) {
    dropMantlets(world, sq);
  },
  step(world, sq, slot) {
    const up = !sq.engaged && !sq.retreating && sq.garrison < 0;
    if (slot.live && !up) dropMantlets(world, sq);
    slot.live = up;
    if (!up) return;
    const t = sq.target >= 0 ? world.getSquad(sq.target) : undefined;
    const x = t !== undefined && !t.destroyed ? t.anchor.x : sq.anchor.x + Math.sin(sq.facing) * 40;
    const z = t !== undefined && !t.destroyed ? t.anchor.z : sq.anchor.z + Math.cos(sq.facing) * 40;
    setMantlets(world, sq, x, z, WALLS.cover);
  },
  auto(world, sq, slot) {
    // Up while the squad stands and enemy shooters aim at it.
    if (sq.path.length > 0 && !slot.on) return false;
    if (nearestEnemy(world, sq, WALLS.autoRange, Math.PI, (e) => isShooter(e) && e.target === sq.id) < Infinity) {
      slot.n = world.time;
      return !sq.engaged || slot.on;
    }
    return slot.on && world.time - slot.n < WALLS.clear;
  },
};
