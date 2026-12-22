// What held objectives give (docs/TECH.md section 26.2), once a second: signal tower and landmark sight
// on Objective.sight (the vision module reads it), the landmark's bonus by its holder's age (vision,
// a rest aura, free defenders and a cannon battery once per age; the Observatory's research is the
// economy's), the sacred grove's rest aura, the main gold mine's holder (whoever has a finished mine
// on its deposit), the end of a ruins reveal, and priests healing wounded soldiers near them.

import { LANDMARK, OBJECTIVES, SIGNAL_SIGHT, type LandmarkBonus } from '../../data/objectives';
import { PRIEST_HEAL } from '../../data/relics';
import { unitForAge } from '../../data/roster';
import { mineDepositAt } from '../cities/placement';
import { allied } from '../cities/sides';
import { bonusOf } from '../economy/bonuses';
import { fighting } from '../economy/cityHeal';
import { nationOf } from '../economy/players';
import { econOf } from '../economy/state';
import { squadCombatOf } from '../combat/state';
import { leadOf } from '../units/formation';
import { moveSquadTo } from '../units/orders';
import type { Objective, Squad } from '../types';
import type { World } from '../World';
import { pushOwnerChange } from './owners';
import { carriedBy } from './relics';
import { ensureHeal, recOf, type ObjRec, type ObjState } from './state';
import { taskOf } from './tasks';
import { AURA_REST, DEFENDER_SQUADS, LANDMARK_SIGHT, SQUAD_REACH } from './tuning';
import { ageOf, spawnNear } from './util';

import { healSquad, hurtMan, isHurt } from '../combat/health';
/** The landmark's bonus for its holder now, or null when nobody (or the neutral side) holds it. */
export function landmarkBonus(world: World, st: ObjState, o: Objective): LandmarkBonus | null {
  if (o.kind !== 'landmark' || o.owner < 0 || o.owner === st.neutral) return null;
  // A holder who is out of the match gets nothing more from it.
  if (world.playerStates[o.owner]?.defeated !== false) return null;
  const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
  if (b !== undefined && b.state === 'razed') return null;
  return LANDMARK[Math.max(1, Math.min(LANDMARK.length - 1, ageOf(world, o.owner)))]!.bonus;
}

/** Objective.sight of a signal tower or the landmark for its holder now (a razed building sees nothing). */
export function refreshSight(world: World, st: ObjState, o: Objective): void {
  if (o.kind === 'signalTower') {
    const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
    const held = o.owner >= 0 && o.owner !== st.neutral && (b === undefined || b.state !== 'razed');
    o.sight = held ? (SIGNAL_SIGHT[Math.max(1, Math.min(SIGNAL_SIGHT.length - 1, ageOf(world, o.owner)))] ?? 0) : 0;
  } else if (o.kind === 'landmark') {
    o.sight = landmarkBonus(world, st, o) === 'vision' ? LANDMARK_SIGHT : 0;
  }
}

/** Rest for `owner`'s squads within `r` of (x, z) that are not fighting: 1 s of AURA_REST off each soldier's fatigue. */
function restAura(world: World, owner: number, x: number, z: number, r: number): void {
  const r2 = r * r;
  for (const sq of world.squads) {
    if (sq.owner !== owner || sq.destroyed || sq.type.role !== 'military' || sq.retreating || sq.engaged) continue;
    const dx = sq.anchor.x - x;
    const dz = sq.anchor.z - z;
    if (dx * dx + dz * dz > r2) continue;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (so.alive) so.fatigue = Math.max(0, so.fatigue - AURA_REST);
    }
  }
}

/** The landmark's Castle and Star Fort ages: free squads for the holder, once per age. */
function grant(world: World, rec: ObjRec, bonus: LandmarkBonus): void {
  const o = rec.o;
  const p = o.owner;
  const age = ageOf(world, p);
  const key = p * 16 + age;
  if (rec.granted.includes(key)) return;
  rec.granted.push(key);
  const nation = nationOf(world, p);
  const ps = world.player(p);
  const ids: string[] = [];
  if (bonus === 'defenders') {
    const spear = ps.lineUnit.spear ?? unitForAge(nation, 'spear', age);
    const archers = ps.lineUnit.archers ?? ps.lineUnit.gunpowder ?? spear;
    for (let k = 0; k < DEFENDER_SQUADS; k++) {
      const id = k % 2 === 0 ? spear : archers;
      if (id != null) ids.push(id);
    }
  } else {
    const gun = ps.lineUnit.artillery ?? unitForAge(nation, 'artillery', age) ?? ps.lineUnit.siege ?? unitForAge(nation, 'siege', age);
    if (gun != null) ids.push(gun);
  }
  const b = o.building >= 0 ? world.getBuilding(o.building) : undefined;
  const a0 = b !== undefined ? b.rot : 0;
  const r = (b !== undefined ? Math.max(b.w, b.d) * 0.5 : 0) + 8;
  for (let k = 0; k < ids.length; k++) {
    const a = a0 + (k * Math.PI * 2) / Math.max(1, ids.length);
    const sq = spawnNear(world, p, ids[k]!, o.x + Math.sin(a) * r, o.z + Math.cos(a) * r, a);
    if (sq !== null) sq.stance = 'defensive';
  }
}

/** Owner of a finished mine on the gold mine's deposit, or -1. */
function goldHolder(world: World, rec: ObjRec): number {
  if (rec.deposit < 0) return -1;
  const deposits = world.map.deposits;
  for (let i = 0; i < deposits.length; i++) {
    const d = deposits[i]!;
    if (d.id !== rec.deposit) continue;
    // A mine stands next to its deposit (play-test round 5).
    const list = world.buildings;
    for (let k = 0; k < list.length; k++) {
      const b = list[k]!;
      if (b.type === 'mine' && b.state === 'done' && mineDepositAt(world.map, b.x, b.z) === d) return b.owner;
    }
    return -1;
  }
  return -1;
}

/** True when a priest is free to walk to wounded men on its own: no order, task, relic, march or shelter. */
function idlePriest(world: World, st: ObjState, pr: Squad): boolean {
  if (pr.garrison >= 0 || pr.moving || pr.path.length > 0 || pr.order.kind !== 'hold' || pr.queue.length > 0) return false;
  return taskOf(st, pr.id) === undefined && carriedBy(world, pr.id) === undefined;
}

const goal = { x: 0, z: 0 };

/**
 * The nearest wounded friendly soldier an idle priest at (px, pz) should walk to, written to `goal`:
 * within PRIEST_HEAL.seek, in a squad with no enemy within PRIEST_HEAL.danger and not in a melee. A
 * priest in an army goes to that army's wounded first, and only to men within PRIEST_HEAL.armyLeash of
 * the army's centre, so he keeps with it (play-test round 10). False if none.
 */
function woundedNear(world: World, pr: Squad, px: number, pz: number): boolean {
  const squads = world.squads;
  const seek = PRIEST_HEAL.seek;
  const seek2 = seek * seek;
  const reach = (seek + SQUAD_REACH) * (seek + SQUAD_REACH);
  let bestD = Infinity;
  // A priest in an army keeps near it: only wounded men within PRIEST_HEAL.armyLeash of its centre.
  const army = pr.army !== -1 ? world.getArmy(pr.army) : undefined;
  let ax = 0;
  let az = 0;
  let an = 0;
  if (army !== undefined) {
    for (const id of army.squads) {
      const m = world.getSquad(id);
      if (m === undefined || m.destroyed || m === pr) continue;
      ax += m.anchor.x;
      az += m.anchor.z;
      an++;
    }
    if (an > 0) {
      ax /= an;
      az /= an;
    }
  }
  const leash2 = PRIEST_HEAL.armyLeash * PRIEST_HEAL.armyLeash;
  for (let k = 0; k < squads.length; k++) {
    const sq = squads[k]!;
    if (sq === pr || sq.destroyed || sq.garrison >= 0 || sq.engaged || !allied(world, sq.owner, pr.owner)) continue;
    if ((sq.anchor.x - px) ** 2 + (sq.anchor.z - pz) ** 2 > reach) continue;
    if (squadCombatOf(sq).enemyGap < PRIEST_HEAL.danger) continue;
    // Own army first: every other squad counts as further than the whole seek range.
    const other = pr.army !== -1 && sq.army !== pr.army ? 4 * seek2 : 0;
    for (const so of sq.soldiers) {
      if (!so.alive || !isHurt(sq)) continue;
      const d2 = (so.pos.x - px) ** 2 + (so.pos.z - pz) ** 2;
      if (d2 > seek2 || d2 + other >= bestD) continue;
      if (an > 0 && (so.pos.x - ax) ** 2 + (so.pos.z - az) ** 2 > leash2) continue;
      bestD = d2 + other;
      goal.x = so.pos.x;
      goal.z = so.pos.z;
    }
  }
  return bestD < Infinity;
}

/**
 * Priests heal wounded soldiers of their side within PRIEST_HEAL.radius (Karnak twice as fast; the
 * Temple techs Illumination heal faster and Benediction farther). Play-test round 10: a wound takes
 * PRIEST_HEAL.seconds out of combat (was 10 s), PRIEST_HEAL.battle while the man's squad fights
 * (economy/cityHeal.ts fighting: slow, but a priest keeps healing in a battle). A soldier must stay
 * near a priest: one who was not near any in the last pass starts over. An idle priest with no wounded man in reach
 * walks to the nearest wounded friendly squad within PRIEST_HEAL.seek (play-test round 9).
 */
function priestsHeal(world: World, st: ObjState, dt: number): void {
  const squads = world.squads;
  const pass = ++st.healPass;
  let ready = false;
  const econ = econOf(world).players;
  for (let q = 0; q < squads.length; q++) {
    const pr = squads[q]!;
    if (pr.destroyed || pr.type.role !== 'priest' || pr.retreating) continue;
    const lead = leadOf(pr);
    if (lead === undefined) continue;
    if (!ready) {
      ensureHeal(st, world.soldierIdLimit);
      ready = true;
    }
    const fx = econ[pr.owner]?.fx;
    const step = dt * bonusOf(world, pr.owner).priestHeal * (fx?.priestHeal ?? 1);
    const r = PRIEST_HEAL.radius + (fx?.priestReach ?? 0);
    const r2 = r * r;
    const reach = (r + SQUAD_REACH) * (r + SQUAD_REACH);
    const px = lead.pos.x;
    const pz = lead.pos.z;
    let tending = false;
    for (let k = 0; k < squads.length; k++) {
      const sq = squads[k]!;
      if (sq.destroyed || !allied(world, sq.owner, pr.owner)) continue;
      if ((sq.anchor.x - px) ** 2 + (sq.anchor.z - pz) ** 2 > reach) continue;
      // Play-test round 13: the squad's HP pool heals through its one hurt man (combat/health.ts) while
      // any of its men stands in the priest's reach; one heal time restores the whole hurt (a priest
      // tended every wounded man in reach at once before).
      const hurt = hurtMan(sq);
      if (hurt === null) continue;
      let inReach = false;
      for (const m of sq.soldiers) {
        if (m.alive && (m.pos.x - px) ** 2 + (m.pos.z - pz) ** 2 <= r2) {
          inReach = true;
          break;
        }
      }
      if (inReach) {
        const so = hurt;
        tending = true;
        const seen = st.healSeen[so.id]!;
        // Progress is a share of one wound: PRIEST_HEAL.seconds out of battle, PRIEST_HEAL.battle in one.
        const need = fighting(world, sq) ? PRIEST_HEAL.battle : PRIEST_HEAL.seconds;
        const t = (seen === pass || seen === pass - 1 ? st.heal[so.id]! : 0) + step / need;
        st.healSeen[so.id] = pass;
        if (t >= 1 - 1e-9) {
          healSquad(sq);
          st.heal[so.id] = 0;
          world.events.push({ kind: 'healed', soldier: so.id, squad: sq.id, owner: sq.owner }, world.tick);
        } else {
          st.heal[so.id] = t;
        }
      }
    }
    if (tending || !idlePriest(world, st, pr)) continue;
    if (!woundedNear(world, pr, px, pz)) continue;
    // Stop a few metres short of the wounded man, on the priest's side, so he and his neighbours are in reach.
    const dx = px - goal.x;
    const dz = pz - goal.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < 1e-3) continue;
    const stop = Math.min(d, 3);
    goal.x += (dx / d) * stop;
    goal.z += (dz / d) * stop;
    moveSquadTo(world.map.nav, pr, goal, Math.atan2(-dx, -dz), pr.files, null);
  }
}

/** Once a second (`dt` = 1 s): every objective's effect. */
export function stepEffects(world: World, st: ObjState, dt: number): void {
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i]!;
    const rec = recOf(world, st, o);
    switch (o.kind) {
      case 'signalTower':
        refreshSight(world, st, o);
        break;
      case 'landmark': {
        refreshSight(world, st, o);
        const bonus = landmarkBonus(world, st, o);
        if (bonus === 'restAura') restAura(world, o.owner, o.x, o.z, OBJECTIVES.landmark.effectRadius);
        else if (bonus === 'defenders' || bonus === 'battery') grant(world, rec, bonus);
        break;
      }
      case 'sacredGrove':
        if (o.owner >= 0 && o.owner !== st.neutral) restAura(world, o.owner, o.x, o.z, OBJECTIVES.sacredGrove.effectRadius);
        break;
      case 'goldMine': {
        const holder = goldHolder(world, rec);
        if (holder !== o.owner) {
          const from = o.owner;
          o.owner = holder;
          pushOwnerChange(world, st, o, from, holder);
        }
        break;
      }
      case 'ruins':
        if (o.sight > 0 && world.time >= rec.revealUntil) o.sight = 0;
        break;
      default:
        break;
    }
  }
  priestsHeal(world, st, dt);
}
