// Raid (docs/TECH.md section 24.2, GDD 10.3): go for enemy workers, farms and caravans in a region,
// keep away from enemy groups stronger than ARMY.raidAvoid x the raiders, and run between targets.
// A farm with nobody to hit is burnt down with torches (play-test round 2).

import { ARMY } from '../../../data/armies';
import { regionAt } from '../../cities';
import { hostile } from '../../cities/sides';
import type { ArmyOrder, Building } from '../../types';
import { buildingSeenSafe } from '../cityinfo';
import { dist, regionName, type Ctx } from '../ctx';
import { throwsTorches } from '../../combat/torches';
import { arrived, attackStructure, moveTo } from '../drive';
import { addTarget, beginFight, fight, targetCount } from '../engage';
import { boxSlots, slotX, slotZ } from '../layout';
import { haltMarch, marchTo, type MarchOpts } from '../march';
import { strengthNear } from '../sense';
import { deployBusy } from '../deploy';
import { regionById, setPhase, type Contact } from '../state';
import { addClose, addThreats, fightBack, stances } from './common';
import { meetInLine, meetThreat } from './field';

/** Enemy groups within this distance of the raiders are weighed against them (m). */
const AVOID_R = 70;
/** A target is skipped when the enemy within this distance of it is too strong (m). */
const GUARD_R = 50;
/** Raiders run this far away from a stronger group (m)... */
const FLEE = 80;
/** ...for this long at least, and until it is AVOID_R + AVOID_SLACK away. */
const FLEE_MIN = 8;
const AVOID_SLACK = 30;
/** Workers near the army are fair game even outside the region (m). */
const NEAR_ARMY = 60;
/** Other workers within this distance of the chosen one are hit too (m). */
const CLUSTER = 30;

const opts: MarchOpts = { gather: false, facing: Number.NaN, force: false };

/** Too dangerous to raid: the enemy around (x, z) outweighs the raiders. */
const guarded = (c: Ctx, x: number, z: number): boolean => strengthNear(c.contacts, x, z, GUARD_R) > ARMY.raidAvoid * c.strength;

export function orderRaid(c: Ctx, o: Extract<ArmyOrder, { kind: 'raid' }>): void {
  const reg = regionById(c.world, c.st, o.region);
  const name = regionName(c, o.region);
  if (reg === undefined) {
    c.army.label = 'Unknown region';
    return;
  }
  const world = c.world;
  const map = world.map;
  const b = c.b;
  // Too strong a group close by: run away from it, and keep running a while (no flip-flop).
  const fleeing = b.phase === 'flee';
  let tx = 0;
  let tz = 0;
  let threat = 0;
  const reach = fleeing ? AVOID_R + AVOID_SLACK : AVOID_R;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || !e.military || e.sq.retreating || dist(e.x, e.z, c.cx, c.cz) > reach) continue;
    threat += e.strength;
    tx += e.x * e.strength;
    tz += e.z * e.strength;
  }
  if (threat > ARMY.raidAvoid * c.strength || (fleeing && c.time - b.phaseAt < FLEE_MIN)) {
    if (threat > 0) {
      tx /= threat;
      tz /= threat;
    } else {
      tx = b.stageX;
      tz = b.stageZ;
    }
    if (!fleeing) setPhase(b, 'flee', c.time);
    b.stageX = tx;
    b.stageZ = tz;
    // Run away from the group; a run already leading away from it is kept.
    const dNow = dist(c.cx, c.cz, tx, tz);
    if (b.baseX !== b.baseX || dist(b.baseX, b.baseZ, tx, tz) < dNow + FLEE * 0.4 || dist(c.cx, c.cz, b.baseX, b.baseZ) < 15) {
      const d = Math.max(1e-6, dNow);
      b.baseX = c.cx + ((c.cx - tx) / d) * FLEE;
      b.baseZ = c.cz + ((c.cz - tz) / d) * FLEE;
      b.goalFacing = Math.atan2(c.cx - tx, c.cz - tz);
    }
    const fx = b.baseX;
    const fz = b.baseZ;
    const f = b.goalFacing;
    boxSlots(c.squads, fx, fz, f);
    stances(c, 'retreat');
    for (let i = 0; i < c.squads.length; i++) moveTo(world, c.st, c.squads[i]!, slotX[i]!, slotZ[i]!, f, true);
    c.army.label = 'Avoiding a stronger group';
    c.army.path.length = 0;
    return;
  }
  setPhase(b, '', c.time);
  b.baseX = Number.NaN;
  // Round 16 pass 2 (battleline): caught by a group it need not run from (enemies on top of it, or shooting
  // at it), the raiders turn on it: in line when there is room (field.ts meetInLine), else where they stand.
  beginFight();
  const near = addClose(c);
  const caught = near + addThreats(c);
  if ((caught > 0 || deployBusy(c)) && meetInLine(c, near > 0)) return;
  // Round 16b (armybrain, field.ts meetThreat): caught by a force, the raiders turn on it together.
  if (caught > 0 && meetThreat(c, null, `Fighting near ${name}`)) return;
  if (caught > 0 && fightBack(c) > 0) {
    c.army.label = `Fighting near ${name}`;
    c.army.path.length = 0;
    return;
  }
  // Workers and caravans: the nearest one that is not guarded, with any others around it.
  let best: Contact | null = null;
  let bestD = Infinity;
  for (let k = 0; k < c.contacts.length; k++) {
    const e = c.contacts[k]!;
    if (!e.visible || e.military) continue;
    const d = dist(e.x, e.z, c.cx, c.cz);
    const inRegion = regionAt(map, e.x, e.z) === o.region || d < NEAR_ARMY || (e.caravan && dist(e.x, e.z, reg.x, reg.z) < 200);
    if (!inRegion || d >= bestD || guarded(c, e.x, e.z)) continue;
    bestD = d;
    best = e;
  }
  if (best !== null) {
    beginFight();
    addTarget(best);
    for (let k = 0; k < c.contacts.length; k++) {
      const e = c.contacts[k]!;
      if (e.visible && !e.military && dist(e.x, e.z, best.x, best.z) < CLUSTER) addTarget(e);
    }
    if (targetCount() > 0) fight(c);
    c.army.label = `Raiding ${name}`;
    c.army.path.length = 0;
    return;
  }
  // Farms: the nearest seen, unguarded enemy farm in the region not visited yet.
  const farm = nearestFarm(c, o.region);
  if (farm !== null) {
    const f = farm.rot;
    boxSlots(c.squads, farm.x, farm.z, f, 18);
    let there = 0;
    let burning = 0;
    stances(c, 'march');
    for (let i = 0; i < c.squads.length; i++) {
      const sq = c.squads[i]!;
      // Squads already burning it keep at it (torches, play-test round 2).
      if (sq.order.kind === 'attackBuilding' && sq.order.target === farm.id && attackStructure(world, c.st, sq, farm.id)) {
        burning++;
        continue;
      }
      moveTo(world, c.st, sq, slotX[i]!, slotZ[i]!, f);
      if (arrived(c.st, sq, 10)) there++;
    }
    // Nobody working there: burn it down, then on to the next farm (no torch squads: on at once).
    if (burning === 0 && there > 0 && there * 2 >= c.squads.length) {
      for (let i = 0; i < c.squads.length; i++) {
        const sq = c.squads[i]!;
        if (throwsTorches(sq) && attackStructure(world, c.st, sq, farm.id)) burning++;
      }
      if (burning === 0) c.b.skip.add(farm.id);
    }
    c.army.label = burning > 0 ? `Burning farms in ${name}` : `Raiding farms in ${name}`;
    c.army.path.length = 0;
    return;
  }
  // Nothing known: search the region, unless what the raiders know guards its centre.
  if (guarded(c, reg.x, reg.z)) {
    haltMarch(c);
    stances(c, 'hold');
    c.army.label = `Waiting near ${name}`;
    c.army.path.length = 0;
    return;
  }
  stances(c, 'march');
  const ms = marchTo(c, reg.x, reg.z, opts);
  if (ms === 'arrived') {
    c.b.skip.clear();
    c.army.label = `No targets in ${name}`;
  } else c.army.label = ms === 'wait' ? 'Planning route' : `Searching ${name}`;
}

/** The nearest enemy farm in the region the owner has seen, not visited yet and not guarded. */
function nearestFarm(c: Ctx, region: number): Building | null {
  let best: Building | null = null;
  let bestD = Infinity;
  const list = c.world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.type !== 'farm' || b.state === 'razed' || c.b.skip.has(b.id) || !hostile(c.world, c.owner, b.owner)) continue;
    if (regionAt(c.world.map, b.x, b.z) !== region || !buildingSeenSafe(c.world, c.owner, b)) continue;
    const d = dist(b.x, b.z, c.cx, c.cz);
    if (d >= bestD || guarded(c, b.x, b.z)) continue;
    bestD = d;
    best = b;
  }
  return best;
}
