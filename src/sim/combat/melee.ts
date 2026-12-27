// Melee (docs/TECH.md sections 15.2 and 15.3): soldiers pair into duels, swing on timers, and each
// blow makes its one land roll when it lands (SWING_HIT seconds into the swing clip); a landed blow
// takes HP off the foe's squad pool (play-test round 13), and a chunk that breaks kills the foe. Siege engine
// crews only defend themselves, and ram crews never fight at all (TECH 23.2). Men on a wall fight only
// enemies who came over it (wallMen.ts, play-test round 3).

import { angleDiff } from '../../core/math';
import { counter, hpPerMan, unitClass } from '../../data/counters';
import { KIRIKOMI } from '../../data/japan';
import { MELEE } from '../../data/weapons';
import { duelPull, kirikomiBlow, kirikomiOn, kirikomiSkill, openCut, shieldOf, spearsOn, spearsSkillCut, squareLive, wheeling } from '../abilities/hooks';
import { billHook, hooksRiders } from '../nations/billHooks';
import { networkSkill } from '../nations/network';
import { bushidoFatigue, bushidoSkill } from '../nations/japan';
import { warBlow, warSkill } from '../nations/warEdges';
import { emboldened } from '../generals/buffs';
import { truced } from '../heroes/buffs';
import type { MeleeResult, Soldier, Squad } from '../types';
import type { World } from '../World';
import {
  BEHIND_ANGLE,
  BLOCK_DUR,
  BRACE_MIN,
  DUEL_BREAK,
  FIRST_SWING_MAX,
  FIRST_SWING_MIN,
  FLANK_BONUS,
  FOLLOW_MAX,
  FORCE_MELEE,
  GO_FOR_SHARE,
  MAN_RADIUS,
  MAX_ATTACKERS,
  MOUNTED_EDGE,
  PAIR_SLACK,
  REAR_BONUS,
  SEEK_GAP,
  SEEK_RANGE,
  SEEK_TICKS,
  SHIELD_ARC,
  SHORT_REACH_DELAY,
  SPEAR_FOOT_EDGE,
  SWARM_ALONE,
  SWARM_ATTACKERS,
  SWARM_LEASH,
  SWARM_MEN,
  SWING_DUR,
  SWING_HIT,
} from './constants';
import { killMen, markAttacked, struck, takeHp } from './damage';
import { armorBonus } from './gear';
import { foe } from './sides';
import { screened } from './screen';
import { beginPlaces, claimPlace, NO_PLACE, pairPlace, placeFor, takePlace } from './spots';
import { goingFor, isDown, leaving, squadCombatOf, type CombatState } from './state';
import { supplySkill } from './supply';
import { effectiveSkill, meleeLandChance, mounted, rollMelee, swingInterval, type MeleeOutcome } from './tables';
import { wallApart } from './wallMen';

/** Squads further than this (edge to edge) from any enemy skip the pairing search. */
const PAIR_SCAN = 6;

/** Most centre distance at which A can strike B. */
export function strikeRange(a: Squad, b: Squad): number {
  return MELEE[a.type.melee].reach + PAIR_SLACK + Math.max(0, b.type.radius - MAN_RADIUS);
}

/** Ram crews work under the roof and never fight soldiers. */
const ramCrew = (sq: Squad): boolean => sq.type.gun === 'ram';

/** The swarm test's answer per squad and the tick it was worked out (runtime only: it follows from the tick). */
interface SwarmMark {
  tick: number;
  on: boolean;
}
const swarmMarks = new WeakMap<Squad, SwarmMark>();

/**
 * Attack slots per man of `esq` (play-test round 15, swarm): SWARM_ATTACKERS when he is one of a few
 * enemies on their own (alone), so a big force rings a lone man or a remnant; MAX_ATTACKERS otherwise.
 */
export function attackSlots(world: World, cs: CombatState, esq: Squad): number {
  return alone(world, cs, esq) ? SWARM_ATTACKERS : MAX_ATTACKERS;
}

/**
 * True when `esq` is a swarm target: not a general or a hero, and the living men of its own side's
 * military squads within SWARM_ALONE of it (edge to edge, itself included) number SWARM_MEN or fewer. A
 * remnant inside a battle line keeps MAX_ATTACKERS, so big battles keep their pace. Worked out once a tick.
 */
function alone(world: World, cs: CombatState, esq: Squad): boolean {
  const sp = esq.type.special;
  if (sp === 'general' || sp === 'hero') return false;
  const sc = squadCombatOf(esq);
  if (sc.alive > SWARM_MEN) return false;
  let mark = swarmMarks.get(esq);
  if (mark === undefined) {
    mark = { tick: -1, on: false };
    swarmMarks.set(esq, mark);
  }
  if (mark.tick === world.tick) return mark.on;
  mark.tick = world.tick;
  let men = sc.alive;
  const squads = world.squads;
  for (let q = 0; q < squads.length && men <= SWARM_MEN; q++) {
    const o = cs.scs[q]!;
    const sq = squads[q]!;
    if (o === sc || o.alive === 0 || sq.type.role !== 'military' || foe(cs, sq.owner, esq.owner)) continue;
    const dx = o.cx - sc.cx;
    const dz = o.cz - sc.cz;
    const reach = SWARM_ALONE + sc.radius + o.radius;
    if (dx * dx + dz * dz <= reach * reach) men += o.alive;
  }
  mark.on = men <= SWARM_MEN;
  return mark.on;
}

/** True when this soldier is still running in with its squad's charge (it does not pair yet). */
const chargingIn = (cs: CombatState, sq: Squad, so: Soldier): boolean => sq.charging && cs.chargeHit[so.id] === 0;

export function stepMelee(world: World, cs: CombatState, dt: number): void {
  const squads = world.squads;
  const time = world.time;
  // Round 16 (battleline, spots.ts): each man fighting has his own place.
  beginPlaces(world, cs);

  // 1. Keep valid duels, count how many enemies hold each soldier as their foe.
  cs.foeCount.fill(0);
  cs.seekCount.fill(0);
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    // A retreat drops its duels, unless pursuers caught it (pin.ts): then it fights back. So does a
    // general his guard screens (round 10b, screen.ts).
    const away = leaving(sq, sc, time) || sc.screened;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.foe === -1) continue;
      const b = world.soldier(so.foe);
      const bsq = b === undefined ? undefined : world.squadOfSoldier(b.id);
      // A foe who sheltered in a Town Hall (the town bell) is out of reach, and so is a screened general.
      let keep = !away && b !== undefined && bsq !== undefined && b.alive && bsq.garrison < 0 && !isDown(so, time) && !screened(bsq);
      // Nor can a man on a wall be reached from the ground outside it (wallMen.ts).
      if (keep && wallApart(world, sq, so, bsq!, b!)) keep = false;
      if (keep) {
        const max = strikeRange(sq, bsq!) + DUEL_BREAK;
        const dx = b!.pos.x - so.pos.x;
        const dz = b!.pos.z - so.pos.z;
        keep = dx * dx + dz * dz <= max * max;
      }
      if (keep) cs.foeCount[so.foe]!++;
      else {
        // His foe fell: he looks for the next one this tick.
        if (b !== undefined && !b.alive) cs.freed[so.id] = 1;
        so.foe = -1;
        cs.strike[so.id] = 0;
      }
    }
  }
  // Free men still walking to a pick (gang-up): drop picks that died, sheltered or got a foe.
  let seeking = false;
  for (let q = 0; q < squads.length; q++) {
    const soldiers = squads[q]!.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      const t = cs.seek[so.id]!;
      if (t === -1) continue;
      seeking = true;
      const e = so.alive && so.foe === -1 ? world.soldier(t) : undefined;
      const esq = e === undefined ? undefined : world.squadOfSoldier(e.id);
      if (e === undefined || !e.alive || esq === undefined || esq.garrison >= 0 || screened(esq)) cs.seek[so.id] = -1;
      else {
        cs.seekCount[t]!++;
        claimPlace(world, cs, so, t);
      }
    }
  }

  // 2. Pair free soldiers that are close to an enemy.
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    if (sq.destroyed || sc.alive === 0 || sc.enemyGap > PAIR_SCAN || ramCrew(sq)) continue;
    // A screened general (round 10b) starts no duel: no one may pick him either.
    if (leaving(sq, sc, time) || sc.screened) continue;
    // Marching squads and Hold Fire only fight back when attacked; an attack order always strikes.
    // Engine crews never start a fight.
    const initiate =
      sq.type.weapon !== 'crew' && (sq.order.kind === 'attack' || (sq.order.kind !== 'move' && sq.stance !== 'holdFire'));
    const seeks = initiate ? seeker(sq, sc) : 0;
    // Breaking through to a new target (round 18): only men of that squad.
    const only = goingFor(sc);
    for (let i = 0; i < sq.soldiers.length; i++) {
      const a = sq.soldiers[i]!;
      if (!a.alive || a.foe !== -1 || isDown(a, time) || chargingIn(cs, sq, a)) continue;
      if (!initiate && cs.foeCount[a.id] === 0) continue;
      const j = findFoe(world, cs, sq, a, initiate, only);
      if (j !== -1) {
        const walked = cs.seek[a.id]!;
        const b = cs.items[j]!;
        dropSeek(cs, a);
        pair(world, cs, sq, a, b, cs.itemSquad[j]!);
        pairPlace(world, cs, sq, a, cs.itemSquad[j]!, b, walked, b.foe === a.id);
        continue;
      }
      // Nobody in reach: walk to the nearest enemy with a free slot (gang-up), on the stagger.
      if (seeks === 0) {
        dropSeek(cs, a);
        continue;
      }
      if (cs.freed[a.id] === 0 && (world.tick + a.id) % SEEK_TICKS !== 0) continue;
      cs.freed[a.id] = 0;
      const k = findSeek(world, cs, sq, a, seeks, only);
      dropSeek(cs, a);
      if (k !== -1) {
        const e = cs.items[k]!;
        cs.seek[a.id] = e.id;
        cs.seekCount[e.id]!++;
      }
    }
  }
  // Squads that do not seek drop their men's picks (an order, a stance change, a retreat).
  for (let q = 0; seeking && q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    if (!sq.destroyed && sc.alive > 0 && seeker(sq, sc) > 0 && !leaving(sq, sc, time) && !ramCrew(sq)) continue;
    for (let i = 0; i < sq.soldiers.length; i++) dropSeek(cs, sq.soldiers[i]!);
  }

  // 3. Swings: start on the timer, land SWING_HIT later.
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed) continue;
    // Jigonhsasee's truce (round 17, heroes/cries.ts): nobody strikes, and a blow in the air stops.
    if (truced(sq, time)) {
      for (const so of sq.soldiers) cs.strike[so.id] = 0;
      continue;
    }
    const w = MELEE[sq.type.melee];
    for (let i = 0; i < sq.soldiers.length; i++) {
      const a = sq.soldiers[i]!;
      if (!a.alive || a.foe === -1) continue;
      const b = world.soldier(a.foe)!;
      if (!b.alive) {
        // Killed earlier this tick: free again next tick.
        a.foe = -1;
        cs.strike[a.id] = 0;
        cs.freed[a.id] = 1;
        continue;
      }
      if (cs.strike[a.id] === 1) {
        const at = a.actionDur === KIRIKOMI.swingDur ? KIRIKOMI.swingHit : SWING_HIT;
        if (time >= a.actionStart + at - 1e-9) {
          cs.strike[a.id] = 0;
          land(world, cs, sq, a, b, world.squadOfSoldier(b.id)!);
        }
        continue;
      }
      cs.swingT[a.id] = cs.swingT[a.id]! - dt;
      if (cs.swingT[a.id]! > 0 || isDown(a, time)) continue;
      if (a.action === 'hit' && time < a.actionStart + a.actionDur) continue;
      a.action = 'swing';
      a.actionStart = time;
      const cut = sq.type.nation === 'japan' && sq.type.line === 'shock' ? openCut(sq, world.squadOfSoldier(b.id)!, i, time) : 0;
      a.actionDur = cut ? KIRIKOMI.swingDur : SWING_DUR;
      cs.strike[a.id] = 1;
      // Bushido (round 10b, sim/nations/japan.ts): a last stand swings as if fresh.
      cs.swingT[a.id] = cut === 1 ? 0.3 : swingInterval(world.rng, w, bushidoFatigue(world, sq, a.fatigue));
    }
  }

  // 4. Engaged: any soldier in a duel, either way round.
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    let engaged = false;
    const sc = cs.scs[q]!;
    if (sc.goForT > 0) {
      // Enough men are at the new target: the squad is in that fight now.
      let there = 0;
      for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive && sq.soldiers[i]!.foe !== -1) there++;
      if (there >= sc.alive * GO_FOR_SHARE) sc.goForT = sc.dashT = 0;
    }
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (so.alive && (so.foe !== -1 || cs.foeCount[so.id]! > 0)) {
        engaged = true;
        break;
      }
    }
    sq.engaged = engaged;
  }
}

/**
 * How far the squad's free men walk to the fight (gang-up, play-test round 10), 0 when they do not: a
 * military melee squad on foot or horse in contact (an enemy squad within SEEK_GAP), not a general, an
 * engine crew, civilians (citizens, scholars, priests), Hold Fire or a march order: SEEK_RANGE. A squad
 * that holds its place (Stand Ground, Set Spears) only steps out to a swarm target (play-test round 15):
 * SWARM_LEASH. Callers check that it may start fights.
 */
function seeker(sq: Squad, sc: { enemyGap: number }): number {
  const t = sq.type;
  if (t.role !== 'military' || t.ranged !== null || t.weapon === 'crew' || t.special === 'general') return 0;
  if (sq.order.kind === 'move' || sq.stance === 'holdFire' || sc.enemyGap > SEEK_GAP) return 0;
  // Set spears hold their ranks too (abilities, round 10b), but a lone man or a remnant in reach is fair game.
  return sq.stance === 'standGround' || spearsOn(sq) ? SWARM_LEASH : SEEK_RANGE;
}

function dropSeek(cs: CombatState, a: Soldier): void {
  const t = cs.seek[a.id]!;
  if (t === -1) return;
  cs.seek[a.id] = -1;
  if (cs.seekCount[t]! > 0) cs.seekCount[t]!--;
}

/**
 * Enemy soldier (of a military squad) a free man walks to: within `range` (seeker), with an attack slot
 * nobody holds or walks to, nearest first, men already fighting counted nearer (GANG_PULL). His
 * current pick keeps its slot. A man on the SWARM_LEASH takes swarm targets only. Returns the hash
 * item index, or -1.
 */
function findSeek(world: World, cs: CombatState, sq: Squad, a: Soldier, range: number, only: number): number {
  const hash = cs.hash;
  const nbuf = cs.nbuf;
  const cur = cs.seek[a.id]!;
  const leash = range < SEEK_RANGE;
  const n = hash.query(a.pos.x, a.pos.z, range, nbuf);
  let best = -1;
  let bestScore = Infinity;
  let bestRel = Number.NaN;
  for (let k = 0; k < n; k++) {
    const j = nbuf[k]!;
    const e = cs.items[j]!;
    const esq = cs.itemSquad[j]!;
    if (only !== -1 && esq.id !== only) continue;
    // Soldiers only: men do not leave their ranks to run down citizens or scholars.
    if (!e.alive || esq.type.role !== 'military' || !foe(cs, esq.owner, sq.owner) || chargingIn(cs, esq, e) || screened(esq)) continue;
    if (wallApart(world, sq, a, esq, e)) continue;
    // The slot count is a map lookup: only asked when it can matter (hot loop).
    if (leash && attackSlots(world, cs, esq) < SWARM_ATTACKERS) continue;
    const held = cs.foeCount[e.id]! + cs.seekCount[e.id]! - (e.id === cur ? 1 : 0);
    if (held >= MAX_ATTACKERS && held >= attackSlots(world, cs, esq)) continue;
    const dx = e.pos.x - a.pos.x;
    const dz = e.pos.z - a.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > range * range) continue;
    const fighting = e.foe !== -1 || cs.foeCount[e.id]! > 0;
    // Japan's Kirikomi (abilities/hooks.ts duelPull, round 16): men cutting in take a free foe first.
    const score = Math.sqrt(d2) - (fighting ? duelPull(sq) : 0) - (e.id === cur ? 0.5 : 0);
    if (score >= bestScore) continue;
    // Round 16 (battleline, spots.ts): only to a free place there; else he holds his rank.
    const rel = placeFor(world, cs, sq, a, esq, e, attackSlots(world, cs, esq));
    if (rel === NO_PLACE) continue;
    bestScore = score;
    best = j;
    bestRel = rel;
  }
  if (best !== -1) takePlace(world, cs, a, bestRel);
  return best;
}

/**
 * Best foe for `a` among enemy soldiers in strike range: one already attacking it first, then (play-test
 * round 10, gang-up) the nearest, an enemy who already fights counted nearer, so two or
 * three men close on one. A soldier that only answers attacks picks among its attackers.
 * Returns the hash item index, or -1.
 */
function findFoe(world: World, cs: CombatState, sq: Squad, a: Soldier, initiate: boolean, only: number): number {
  const hash = cs.hash;
  const nbuf = cs.nbuf;
  const reach = MELEE[sq.type.melee].reach + PAIR_SLACK;
  const n = hash.query(a.pos.x, a.pos.z, reach + cs.maxRadius - MAN_RADIUS, nbuf);
  let best = -1;
  let bestScore = Infinity;
  // Japan's Kirikomi (abilities/hooks.ts, round 16): a man cutting in leaves a foe whom a friend already
  // fights and seeks a free one (findSeek), unless that foe is his own pick (no free one was near).
  const duel = kirikomiOn(sq);
  for (let k = 0; k < n; k++) {
    const j = nbuf[k]!;
    const e = cs.items[j]!;
    const esq = cs.itemSquad[j]!;
    if (only !== -1 && esq.id !== only) continue;
    // A general his guard screens (round 10b, screen.ts) is never picked.
    if (!e.alive || !foe(cs, esq.owner, sq.owner) || chargingIn(cs, esq, e) || screened(esq) || wallApart(world, sq, a, esq, e)) continue;
    const attacker = e.foe === a.id;
    if (!initiate && !attacker) continue;
    if (!attacker && cs.foeCount[e.id]! >= MAX_ATTACKERS && cs.foeCount[e.id]! >= attackSlots(world, cs, esq)) continue;
    if (duel && !attacker && cs.foeCount[e.id]! > 0 && e.id !== cs.seek[a.id]) continue;
    const max = reach + Math.max(0, esq.type.radius - MAN_RADIUS);
    const dx = e.pos.x - a.pos.x;
    const dz = e.pos.z - a.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > max * max) continue;
    const fighting = e.foe !== -1 || cs.foeCount[e.id]! > 0;
    const score = Math.sqrt(d2) - (attacker ? 100 : 0) - (fighting ? duelPull(sq) : 0);
    if (score < bestScore) {
      bestScore = score;
      best = j;
    }
  }
  return best;
}

/** Seconds until man `so` of `a` first swings at a man of `b`. One whose last foe just fell follows through (round 18). */
function firstSwing(world: World, cs: CombatState, so: Soldier, a: Squad, b: Squad): number {
  const max = cs.freed[so.id] === 1 ? FOLLOW_MAX : FIRST_SWING_MAX;
  cs.freed[so.id] = 0;
  const delay = MELEE[a.type.melee].reach < MELEE[b.type.melee].reach ? SHORT_REACH_DELAY : 0;
  return world.rng.range(FIRST_SWING_MIN, max) + delay;
}

/** A takes B as its foe; B fights back when it is free and able. */
function pair(world: World, cs: CombatState, asq: Squad, a: Soldier, b: Soldier, bsq: Squad): void {
  a.foe = b.id;
  cs.foeCount[b.id]!++;
  cs.strike[a.id] = 0;
  // A charger that just hit home strikes at once (its timer was zeroed at impact).
  if (!(asq.charging && cs.swingT[a.id] === 0)) cs.swingT[a.id] = firstSwing(world, cs, a, asq, bsq);
  if (b.foe !== -1 || isDown(b, world.time) || chargingIn(cs, bsq, b) || ramCrew(bsq)) return;
  const bc = squadCombatOf(bsq);
  const only = goingFor(bc);
  if (leaving(bsq, bc, world.time) || (only !== -1 && only !== asq.id)) return;
  b.foe = a.id;
  cs.foeCount[a.id]!++;
  cs.strike[b.id] = 0;
  cs.swingT[b.id] = firstSwing(world, cs, b, bsq, asq);
}

/** Land chance bonus of A's blows on B from horse against foot (MOUNTED_EDGE), 0 for most pairs. */
export function mountedEdge(asq: Squad, bsq: Squad): number {
  const ma = mounted(asq.type);
  if (ma === mounted(bsq.type)) return 0;
  // Once formed, the outward-facing bayonets keep the same reach advantage as a spear line.
  const foot = ma ? bsq : asq;
  const reach = MELEE[foot.type.melee].brace > BRACE_MIN || squareLive(foot);
  return ma !== reach ? MOUNTED_EDGE : 0;
}

/** Land chance A's blows lose on B: a spear or pike on foot against foot without one (SPEAR_FOOT_EDGE, round 10b B9). */
export function spearFootEdge(asq: Squad, bsq: Squad): number {
  if (mounted(asq.type) || mounted(bsq.type)) return 0;
  return MELEE[asq.type.melee].brace > BRACE_MIN && MELEE[bsq.type.melee].brace <= BRACE_MIN ? SPEAR_FOOT_EDGE : 0;
}

/** Scratch outcome of a blow. */
const blow: MeleeOutcome = { result: 'miss', damage: 0 };

/** A's blow arrives at B: roll the one land roll and take its damage off B's squad. */
function land(world: World, cs: CombatState, asq: Squad, a: Soldier, b: Soldier, bsq: Squad): void {
  const time = world.time;
  const dx = a.pos.x - b.pos.x;
  const dz = a.pos.z - b.pos.z;
  const reach = strikeRange(asq, bsq) + 0.3;
  let result: MeleeResult;
  // Wheel Away (abilities/hooks.ts, round 10b): riders pulling out take no free blows for a moment.
  if (!b.alive || dx * dx + dz * dz > reach * reach || wheeling(bsq)) {
    result = 'miss';
    world.events.push({ kind: 'swing', attacker: a.id, target: b.id, result }, world.tick);
    return;
  }
  const down = isDown(b, time);
  const fromB = Math.abs(angleDiff(b.facing, Math.atan2(dx, dz)));
  const behind = down || fromB > BEHIND_ANGLE;
  // Out of supply squads fight with less skill (round 10b, supply.ts).
  // Set spears fight foot a little worse (abilities/hooks.ts spearsSkillCut, round 10b).
  // England's Network of Castles: men near a castle in a fight are a little better (sim/nations/network.ts).
  // Japan's Bushido: a shock squad in its last stand fights better and as if fresh (sim/nations/japan.ts).
  // Japan's Kirikomi (abilities/hooks.ts kirikomiSkill, round 16): men cutting in fight better.
  const skillA = effectiveSkill(asq.type.skill - supplySkill(asq) - spearsSkillCut(asq, bsq) + networkSkill(asq) + bushidoSkill(world, asq) + kirikomiSkill(asq) + warSkill(asq, time), emboldened(asq, world.tick, time));
  const skillB = effectiveSkill(bsq.type.skill - supplySkill(bsq) - spearsSkillCut(bsq, asq) + networkSkill(bsq) + bushidoSkill(world, bsq) + kirikomiSkill(bsq) + warSkill(bsq, time), emboldened(bsq, world.tick, time));
  // Play-test round 4: a rider strikes down at a man on foot, unless he holds a spear or pike; and a
  // spear or pike on foot meets a rider point first.
  const rapid = a.actionDur === KIRIKOMI.swingDur;
  const edge = mountedEdge(asq, bsq) - spearFootEdge(asq, bsq) + (rapid ? KIRIKOMI.openingAccuracy : 0);
  // A pilum stuck in B's shield (Rome's Pila, abilities/hooks.ts, round 10b): it blocks nothing.
  const shieldB = shieldOf(bsq, b, time);
  // Play-test round 13: one roll to land; a landed blow takes damage x counter x shield x armour x
  // flank or rear off B's squad pool (tables.ts meleeDamage). A chunk that breaks kills B, the man in
  // this duel. The retreat and hero shares come off in takeHp.
  rollMelee(
    world.rng,
    {
      land: Math.min(0.9, meleeLandChance(skillA, skillB, bushidoFatigue(world, asq, a.fatigue), behind, asq.rank) + edge),
      skillB,
      canParry: !behind,
      shieldFront: shieldB !== 'none' && !down && fromB <= SHIELD_ARC,
      shield: shieldB,
      testudo: bsq.testudo,
      armor: bsq.type.armor,
      weapon: MELEE[asq.type.melee],
      counter: counter(mounted(bsq.type) && squareLive(asq) ? 'spear' : unitClass(asq.type), bsq.type, true),
      side: behind ? REAR_BONUS : fromB > SHIELD_ARC ? FLANK_BONUS : 1,
      // Forge gear (play-test round 10b): A's edges, B's armour.
      // Kirikomi (abilities/hooks.ts kirikomiBlow, round 16): a harder first blow; spears hit men cutting in harder.
      // The expansion nations' ambush and high ground (nations/warEdges.ts, round 17).
      killMul: squadCombatOf(asq).gear.meleeKill * kirikomiBlow(asq, a, bsq, time) * warBlow(world, asq, bsq),
      armorAdd: armorBonus(squadCombatOf(bsq).gear, bsq.type),
    },
    blow,
  );
  // A pounce can tear down only its chosen foe, even on a flank or against an archer.
  const damage = asq.type.melee === 'claw' ? Math.min(blow.damage, hpPerMan(bsq.type)) : blow.damage;
  const killed = damage > 0 ? takeHp(world, bsq, damage) : 0;
  result = killed > 0 ? 'kill' : blow.result;
  world.events.push({ kind: 'swing', attacker: a.id, target: b.id, result }, world.tick);
  markAttacked(world, bsq, asq);
  if (killed > 0) {
    killMen(world, cs, bsq, killed, b, b.pos.x, b.pos.z, asq, 'melee', a.pos.x, a.pos.z, FORCE_MELEE);
    return;
  }
  // England's Bill Hooks (round 10b, sim/nations/billHooks.ts): a bill blow that reaches a rider may pull him down.
  if ((result === 'wound' || result === 'armor' || result === 'shield') && !down && hooksRiders(world, asq, bsq) && billHook(world, cs, asq, a, b, bsq)) return;
  if (result === 'wound') {
    struck(world, cs, b, bsq, 'melee');
  } else if ((result === 'parry' || result === 'shield') && cs.strike[b.id] === 0 && !down) {
    b.action = 'block';
    b.actionStart = time;
    b.actionDur = BLOCK_DUR;
  }
}
