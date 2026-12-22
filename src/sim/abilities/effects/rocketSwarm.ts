// Rocket Swarm (Chinese archers and crossbows, active; data/horizonWar.ts ROCKETS). Every man sends off
// ROCKETS.perMan fire arrows at the ground round an enemy squad. Each comes down at a random place within
// ROCKETS.spread of its middle and strikes whoever stands there. Men in loose order have room to step aside,
// so a packed block takes far more of them. Every enemy squad under the swarm is suppressed, and wood under it catches
// fire. Then the men load for ROCKETS.reload s. Free fields: `target` the squad; `x`, `z` where it stood;
// `n` arrows sent.

import { ROCKET, ROCKETS } from '../../../data/horizonWar';
import { hostile } from '../../cities/sides';
import { LAUNCH_Y_FOOT, TARGET_Y_FOOT } from '../../combat/constants';
import { hitFieldwork } from '../../combat/fieldworkHits';
import { flightTime, launch } from '../../combat/projectiles';
import { combatStateOf, squadCombatOf } from '../../combat/state';
import { footprintDistance } from '../../combat/structureHits';
import { addFire } from '../../combat/torches';
import { heroBuffOf } from '../../heroes/buffs';
import type { Soldier, Squad } from '../../types';
import type { World } from '../../World';
import type { AbilityEffect } from '../effect';
import { anchorGap, enemyMen, isEnemySoldiers, nearestEnemySquad } from '../sense';
import { pushWarMove } from '../warMove';

function targetOf(world: World, sq: Squad): Squad | null {
  const t = sq.target >= 0 ? world.getSquad(sq.target) : undefined;
  if (t !== undefined && !t.destroyed && t.garrison < 0 && anchorGap(sq, t) <= ROCKETS.reach) return t;
  return nearestEnemySquad(world, sq, ROCKETS.reach, isEnemySoldiers);
}

function shoot(world: World, sq: Squad, so: Soldier, x: number, z: number): void {
  const rng = world.rng;
  const a = rng.range(-Math.PI, Math.PI);
  const r = ROCKETS.spread * Math.sqrt(rng.next());
  const tx = x + Math.sin(a) * r;
  const tz = z + Math.cos(a) * r;
  const T = flightTime('arrow', Math.hypot(tx - so.pos.x, tz - so.pos.z), ROCKET.speed);
  let hit: Soldier | null = null;
  let hitSq: Squad | null = null;
  let best = Infinity;
  enemyMen(world, sq.owner, tx, tz, ROCKETS.hit, (e, esq, d) => {
    if (d >= best || (esq.formation === 'loose' && d > ROCKETS.hitLoose)) return;
    best = d;
    hit = e;
    hitSq = esq;
  });
  const p = launch(world, combatStateOf(world), 'arrow', ROCKET, so, sq, so.pos.x, world.surfaceY(so.pos.x, so.pos.z) + LAUNCH_Y_FOOT, so.pos.z,
    tx, world.surfaceY(tx, tz) + (hit === null ? 0 : TARGET_Y_FOOT), tz, T, hit, hitSq, hit === null ? 'miss' : 'wound');
  p.fire = true;
  p.rocket = true;
}

export const rocketSwarm: AbilityEffect = {
  problem(world, sq) {
    if (sq.engaged) return 'Cannot shoot in a melee';
    return targetOf(world, sq) === null ? 'No enemy in reach' : '';
  },
  start(world, sq, slot) {
    const t = targetOf(world, sq);
    if (t === null) return;
    const tc = squadCombatOf(t);
    slot.target = t.id;
    slot.x = tc.cx;
    slot.z = tc.cz;
    slot.n = 0;
    slot.live = true;
    pushWarMove(world, sq, Math.atan2(slot.x - sq.anchor.x, slot.z - sq.anchor.z));
  },
  step(world, sq, slot) {
    if (sq.engaged || sq.retreating) {
      slot.until = world.time;
      return;
    }
    const men = sq.soldiers.filter((s) => s.alive);
    const all = men.length * ROCKETS.perMan;
    const due = Math.min(all, Math.ceil((all * (world.time - slot.since + 0.05)) / slot.def.duration));
    for (; slot.n < due; slot.n++) {
      const so = men[slot.n % men.length]!;
      so.action = 'fire';
      so.actionStart = world.time;
      so.actionDur = 0;
      so.reload = ROCKETS.reload;
      shoot(world, sq, so, slot.x, slot.z);
    }
  },
  stop(world, sq, slot) {
    if (slot.n === 0) return;
    heroBuffOf(sq).foughtAt = world.time;
    for (const e of world.squads) {
      if (e.destroyed || e.garrison >= 0 || !isEnemySoldiers(e) || !hostile(world, sq.owner, e.owner)) continue;
      const ec = squadCombatOf(e);
      if (Math.hypot(ec.cx - slot.x, ec.cz - slot.z) <= ROCKETS.spread + ec.radius / 2) e.suppression = Math.min(1, e.suppression + ROCKETS.suppress);
    }
    for (const b of world.buildings) {
      if (b.state !== 'razed' && hostile(world, sq.owner, b.owner) && footprintDistance(b, slot.x, slot.z) <= ROCKETS.spread) addFire(world, b, ROCKETS.building, sq.owner);
    }
    for (let i = world.fieldworks.length - 1; i >= 0; i--) {
      const f = world.fieldworks[i]!;
      if (f.state !== 'razed' && hostile(world, sq.owner, f.owner) && footprintDistance(f, slot.x, slot.z) <= ROCKETS.spread) hitFieldwork(world, f, ROCKETS.work, 'firepot', f.x, world.groundY(f.x, f.z) + 0.5, f.z);
    }
  },
  auto(world, sq) {
    if (sq.engaged || sq.path.length > 0 || sq.target === -1 || sq.stance === 'holdFire') return false;
    const t = world.getSquad(sq.target);
    return t !== undefined && !t.destroyed && isEnemySoldiers(t) && t.formation === 'tight' && squadCombatOf(t).alive >= 6 && anchorGap(sq, t) <= ROCKETS.autoRange;
  },
};
