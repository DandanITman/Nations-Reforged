// Greek Fire (Byzantine spear line, active; data/horizonWar.ts GREEK_FIRE). Men with a siphon in the front rank
// turn a jet of fire on the nearest enemy squad, engine, gate or wooden work within GREEK_FIRE.range: men
// in the cone may catch fire (combat/burning.ts, water puts them out), buildings and field works take fire
// and damage. Free fields: `x`, `z` the way the jet points (unit).

import { GREEK_FIRE } from '../../../data/horizonWar';
import { ignite } from '../../combat/burning';
import { FORCE_FIRE } from '../../combat/constants';
import { hitShare, markAttacked } from '../../combat/damage';
import { hitFieldwork } from '../../combat/fieldworkHits';
import { combatStateOf, squadCombatOf } from '../../combat/state';
import { footprintDistance } from '../../combat/structureHits';
import { addFire } from '../../combat/torches';
import { hostile } from '../../cities/sides';
import type { Building, Fieldwork, Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { anchorGap, enemyMen, isEnemySoldiers, nearestEnemySquad } from '../sense';
import { pushWarMove } from '../warMove';

const aim = { x: 0, z: 0 };

/** The nearest thing worth burning within `range` of the front rank, into `aim`. False when there is none. */
function findAim(world: World, sq: Squad, range: number): boolean {
  const { x, z } = sq.anchor;
  let best = range;
  let found = false;
  const e = nearestEnemySquad(world, sq, range + 6, isEnemySoldiers);
  if (e !== null) {
    const ec = squadCombatOf(e);
    const d = anchorGap(sq, e) - ec.radius;
    if (d <= best) {
      best = Math.max(0, d);
      aim.x = ec.cx;
      aim.z = ec.cz;
      found = true;
    }
  }
  const near = (b: Building | Fieldwork): void => {
    if (b.state === 'razed' || Math.abs(b.x - x) > 40 || Math.abs(b.z - z) > 40 || !hostile(world, sq.owner, b.owner)) return;
    const d = footprintDistance(b, x, z);
    if (d >= best) return;
    best = d;
    aim.x = b.x;
    aim.z = b.z;
    found = true;
  };
  for (const b of world.buildings) near(b);
  for (const f of world.fieldworks) near(f);
  return found;
}

/** One lick of the jet. */
function lick(world: World, sq: Squad, dx: number, dz: number): void {
  const cs = combatStateOf(world);
  const rng = world.rng;
  const ox = sq.anchor.x - dx * GREEK_FIRE.back;
  const oz = sq.anchor.z - dz * GREEK_FIRE.back;
  const range = GREEK_FIRE.range + GREEK_FIRE.back;
  const cos = Math.cos(GREEK_FIRE.arc);
  enemyMen(world, sq.owner, ox, oz, range, (so, esq, d) => {
    if (((so.pos.x - ox) * dx + (so.pos.z - oz) * dz) / Math.max(d, 1e-3) < cos || !rng.chance(GREEK_FIRE.ignite)) return;
    markAttacked(world, esq, sq);
    ignite(world, so, esq);
    if (esq.gun !== null) hitShare(world, cs, so, esq, sq, GREEK_FIRE.crew, 'fire', ox, oz, FORCE_FIRE);
  });
  // The middle of the jet, for things that do not move.
  for (let r = 2; r <= GREEK_FIRE.range; r += 2.5) {
    const x = sq.anchor.x + dx * r;
    const z = sq.anchor.z + dz * r;
    for (const b of world.buildings) {
      if (b.state === 'razed' || !hostile(world, sq.owner, b.owner) || footprintDistance(b, x, z) > 1.2) continue;
      addFire(world, b, GREEK_FIRE.building / 2, sq.owner);
    }
    for (let i = world.fieldworks.length - 1; i >= 0; i--) {
      const f = world.fieldworks[i]!;
      if (f.state !== 'razed' && hostile(world, sq.owner, f.owner) && footprintDistance(f, x, z) <= 1.2) hitFieldwork(world, f, GREEK_FIRE.work, 'firepot', x, world.groundY(x, z) + 0.5, z);
    }
  }
}

export const greekFire: AbilityEffect = {
  problem(world, sq) {
    return findAim(world, sq, GREEK_FIRE.range) ? '' : `Nothing to burn within ${GREEK_FIRE.range} m`;
  },
  start(world, sq, slot) {
    findAim(world, sq, GREEK_FIRE.range);
    const dx = aim.x - sq.anchor.x;
    const dz = aim.z - sq.anchor.z;
    const d = Math.max(1e-3, Math.hypot(dx, dz));
    slot.x = dx / d;
    slot.z = dz / d;
    slot.live = true;
    pushWarMove(world, sq, Math.atan2(slot.x, slot.z));
  },
  step(world, sq, slot, dt) {
    if (sq.retreating) slot.until = world.time;
    else if ((world.tick + sq.id) % Math.round(GREEK_FIRE.every / dt) === 0) lick(world, sq, slot.x, slot.z);
  },
  auto(world, sq) {
    return findAim(world, sq, GREEK_FIRE.autoRange);
  },
};
