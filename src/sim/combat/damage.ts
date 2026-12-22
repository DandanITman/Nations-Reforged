// Deaths, damage, knockdowns and veterancy (docs/TECH.md section 15.7). Play-test round 13: every hit
// takes HP off its squad's pool (health.ts, Rise of Nations style); each chunk of hpPerMan the pool
// drops past kills one man, the man struck first, then the nearest. killSoldier and woundSoldier are
// the old style hits kept for the rules that still think in men (fire, siege splinters, wall falls): a
// "kill" is one man's HP of damage, a "wound" half of it. Charges keep a kill roll, then a kill. Traps,
// murder holes and bill hooks take a share of a man's HP (hitShare).

import { clamp } from '../../core/math';
import { RETREAT } from '../../data/armies';
import { baseHp, hpPerMan } from '../../data/counters';
import { cuttingIn } from '../abilities/hooks';
import { hostile } from '../cities/sides';
import type { DeathCause, Soldier, Squad } from '../types';
import { aliveCount } from '../units/formation';
import type { World } from '../World';
import { atPeace } from '../peace';
import { HIT_DUR, KNOCKDOWN_DUR, RANK_KILLS } from './constants';
import { healthScale } from './health';
import { heroSpare } from '../heroes/buffs';
import { castraSpare } from '../signature/state';
import { isDown, squadCombatOf, type CombatState } from './state';

/** Remember who hit this squad (for "preferring one that attacks this squad"). */
export function markAttacked(world: World, victim: Squad, attacker: Squad): void {
  if (!hostile(world, attacker.owner, victim.owner)) return;
  const sc = squadCombatOf(victim);
  sc.attackedBy = attacker.id;
  sc.attackedAt = world.time;
  squadCombatOf(attacker).struckAt = world.time;
}

/**
 * A structure (tower, Town Hall, fort) shot at this squad: it counts as under fire (city healing
 * waits for quiet), with no attacking squad to answer.
 */
export function markShotAt(world: World, victim: Squad): void {
  squadCombatOf(victim).shotAt = world.time;
}

/**
 * Share of a hit's damage squad `vsq` takes (play-test round 13: what spared() rolled before). A
 * retreating squad takes RETREAT.damage (GDD 10.3: 25% less damage). Heroes (sim/heroes/buffs: the
 * hero, his aura, his war cry, an elite squad) and the Castra Praetoria (Roman infantry in own
 * territory, sim/signature) take off their chance; the best of them applies. No rng.
 */
export function takenShare(world: World, vsq: Squad): number {
  const hero = Math.max(heroSpare(vsq, world.tick, world.time), castraSpare(world, vsq));
  return clamp(Math.min(vsq.retreating ? RETREAT.damage : 1, 1 - hero), 0, 1);
}

/**
 * Round 13: always false. The pool takes takenShare off every hit (takeHp), so a hit is never shrugged
 * off whole; kept for the hit sites in other files that still ask before a kill or wound.
 */
export function spared(world: World, vsq: Squad): boolean {
  void world;
  void vsq;
  return false;
}

/** Unit push direction from (ax, az) toward (bx, bz), or a fallback when they coincide. */
function pushDir(ax: number, az: number, bx: number, bz: number, out: { x: number; z: number }): void {
  const dx = bx - ax;
  const dz = bz - az;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > 1e-6) {
    out.x = dx / l;
    out.z = dz / l;
  } else {
    out.x = 0;
    out.z = 1;
  }
}

const dir = { x: 0, z: 0 };

/** The short `hit` flinch: interrupts a swing in progress (not while knocked flat). */
function flinch(world: World, cs: CombatState, victim: Soldier): void {
  if (isDown(victim, world.time)) return;
  victim.action = 'hit';
  victim.actionStart = world.time;
  victim.actionDur = HIT_DUR;
  cs.strike[victim.id] = 0;
}

/**
 * Take `dmg` HP (times takenShare unless `raw`) off squad `vsq`'s pool and return how many men it
 * kills: one for each chunk of hpPerMan the pool drops past. Sets vsq.hurt; the caller kills the men
 * (killMen) after its own events, so an impact still comes before its death. Never leaves living men
 * with no HP: the last chunk only breaks when the whole pool is gone.
 */
export function takeHp(world: World, vsq: Squad, dmg: number, raw = false): number {
  if (vsq.destroyed || !(dmg > 0)) return 0;
  const alive = aliveCount(vsq);
  if (alive === 0) return 0;
  const h = hpPerMan(vsq.type);
  const hp = alive * h - clamp(vsq.hurt, 0, h) - dmg * (raw ? 1 : takenShare(world, vsq)) / healthScale(vsq);
  if (hp <= 1e-6) {
    vsq.hurt = 0;
    return alive;
  }
  const left = clamp(Math.ceil(hp / h - 1e-9), 1, alive);
  vsq.hurt = clamp(left * h - hp, 0, h - 1e-6);
  return alive - left;
}

/**
 * Kill `n` men of `vsq`: `first` when he lives, then each time the living man nearest (nx, nz). Each
 * death pushes from (fromX, fromZ) (die).
 */
export function killMen(
  world: World,
  cs: CombatState,
  vsq: Squad,
  n: number,
  first: Soldier | null,
  nx: number,
  nz: number,
  killer: Squad | null,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): void {
  for (let k = 0; k < n; k++) {
    let so: Soldier | null = null;
    if (k === 0 && first !== null && first.alive) so = first;
    else {
      let bestD = Infinity;
      const men = vsq.soldiers;
      for (let i = 0; i < men.length; i++) {
        const m = men[i]!;
        if (!m.alive) continue;
        const d = (m.pos.x - nx) ** 2 + (m.pos.z - nz) ** 2;
        if (d < bestD) {
          bestD = d;
          so = m;
        }
      }
    }
    if (so === null) return;
    die(world, cs, so, vsq, killer, cause, fromX, fromZ, force);
  }
}

/**
 * A hit of `dmg` HP on squad `vsq` that struck man `victim` (null: none in particular, the men nearest
 * (fromX, fromZ) die): takeHp, then killMen, the victim first. Returns the men it killed.
 */
export function hurtSquad(
  world: World,
  cs: CombatState,
  vsq: Squad,
  dmg: number,
  victim: Soldier | null,
  killer: Squad | null,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): number {
  if (atPeace(world)) return 0;
  const n = takeHp(world, vsq, dmg);
  if (n > 0) {
    const nx = victim !== null ? victim.pos.x : fromX;
    const nz = victim !== null ? victim.pos.z : fromZ;
    killMen(world, cs, vsq, n, victim, nx, nz, killer, cause, fromX, fromZ, force);
  }
  return n;
}

/**
 * A blow that is not a weapon hit (a trap, a dropped stone, a charge impact, a bill hook): `share` of one
 * of `vsq`'s men's base HP off its pool (hurtSquad), `victim` first among the dead. Returns the men it
 * killed; when `victim` lives on, the caller flinches him (struck) or knocks him down.
 */
export function hitShare(
  world: World,
  cs: CombatState,
  victim: Soldier,
  vsq: Squad,
  killer: Squad | null,
  share: number,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): number {
  if (!victim.alive || !(share > 0)) return 0;
  return hurtSquad(world, cs, vsq, share * baseHp(vsq.type), victim, killer, cause, fromX, fromZ, force);
}

/** A hit that killed no one: event `wound` (the renderer's flinch, alerts, sound) and the short `hit` flinch. */
export function struck(world: World, cs: CombatState, victim: Soldier, vsq: Squad, cause: DeathCause): void {
  if (atPeace(world) || !victim.alive) return;
  world.events.push({ kind: 'wound', soldier: victim.id, squad: vsq.id, cause }, world.tick);
  // A lion already in the air finishes its pounce through a wound. Death and knockdown still stop it.
  if (vsq.type.melee !== 'claw' || victim.action !== 'swing') flinch(world, cs, victim);
}

/**
 * Kill a soldier, old style: one man's HP of damage (baseHp: a general takes GENERAL_TOUGHNESS of
 * these, a retreating squad takes RETREAT.damage of it), so he dies when it breaks a chunk and only
 * flinches when it does not. 'attrition' (a removal, not a blow) always kills him outright.
 */
export function killSoldier(
  world: World,
  cs: CombatState,
  victim: Soldier,
  vsq: Squad,
  killer: Squad | null,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): void {
  if (!victim.alive) return;
  if (cause === 'attrition') {
    die(world, cs, victim, vsq, killer, cause, fromX, fromZ, force);
    return;
  }
  if (hurtSquad(world, cs, vsq, baseHp(vsq.type), victim, killer, cause, fromX, fromZ, force) === 0) struck(world, cs, victim, vsq, cause);
}

function die(
  world: World,
  cs: CombatState,
  victim: Soldier,
  vsq: Squad,
  killer: Squad | null,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): void {
  if (!victim.alive) return;
  victim.alive = false;
  victim.diedAt = world.time;
  victim.foe = -1;
  victim.action = 'none';
  victim.actionStart = world.time;
  victim.actionDur = 0;
  victim.speed = 0;
  victim.gait = 'idle';
  cs.strike[victim.id] = 0;
  // Lions drag their prey back toward them. Mounted units and other animals keep their own falls.
  const maul = cause === 'melee' && killer?.type.melee === 'claw' && vsq.type.mount === 'none';
  if (maul) pushDir(victim.pos.x, victim.pos.z, fromX, fromZ, dir);
  else pushDir(fromX, fromZ, victim.pos.x, victim.pos.z, dir);
  world.events.push(
    {
      kind: 'death', soldier: victim.id, squad: vsq.id, cause, dirX: dir.x, dirZ: dir.z, force,
      maul: maul || undefined,
      kirikomi: (cause === 'melee' || cause === 'charge') && killer !== null && cuttingIn(killer, world.time) ? true : undefined,
    },
    world.tick,
  );
  const sc = squadCombatOf(vsq);
  sc.alive = Math.max(0, sc.alive - 1);
  if (killer !== null && hostile(world, killer.owner, vsq.owner)) creditKill(world, killer);
  if (!vsq.destroyed) {
    let any = false;
    for (let i = 0; i < vsq.soldiers.length; i++) {
      const so = vsq.soldiers[i]!;
      if (so.alive) {
        any = true;
        break;
      }
    }
    if (!any) {
      vsq.destroyed = true;
      vsq.hurt = 0;
      vsq.engaged = false;
      vsq.charging = false;
      world.events.push(
        { kind: 'squadDestroyed', squad: vsq.id, owner: vsq.owner, x: victim.pos.x, z: victim.pos.z },
        world.tick,
      );
    }
  }
}

/** One kill for veterancy: ranks at 10, 25 and 50 kills. */
export function creditKill(world: World, sq: Squad): void {
  sq.kills++;
  while (sq.rank < RANK_KILLS.length && sq.kills >= RANK_KILLS[sq.rank]!) {
    sq.rank++;
    if (sq.type.nation === 'mexica') {
      const player = world.player(sq.owner);
      player.prestige = (player.prestige ?? 0) + 1;
      player.resources.wealth += 10;
      player.stats.gathered.wealth += 10;
    }
    world.events.push({ kind: 'rankUp', squad: sq.id, rank: sq.rank }, world.tick);
  }
}

/**
 * Wound a soldier, old style: half a man's HP of damage (hurtSquad). He dies when it breaks a chunk,
 * else he flinches (event `wound`). Returns what it came to ('shrug' is no longer returned).
 */
export function woundSoldier(
  world: World,
  cs: CombatState,
  victim: Soldier,
  vsq: Squad,
  attacker: Squad | null,
  cause: DeathCause,
  fromX: number,
  fromZ: number,
  force: number,
): 'wound' | 'kill' | 'shrug' {
  if (!victim.alive) return 'kill';
  hurtSquad(world, cs, vsq, 0.5 * baseHp(vsq.type), victim, attacker, cause, fromX, fromZ, force);
  if (!victim.alive) return 'kill';
  struck(world, cs, victim, vsq, cause);
  return 'wound';
}

/** Knocked flat by a charge for KNOCKDOWN_DUR: drops its duel, cannot fight until it is up. */
export function knockDown(
  world: World,
  cs: CombatState,
  victim: Soldier,
  vsq: Squad,
  fromX: number,
  fromZ: number,
  force: number,
): void {
  victim.action = 'knockdown';
  victim.actionStart = world.time;
  victim.actionDur = KNOCKDOWN_DUR;
  victim.foe = -1;
  victim.speed = 0;
  victim.gait = 'idle';
  cs.strike[victim.id] = 0;
  cs.aimX[victim.id] = Number.NaN;
  cs.aimZ[victim.id] = Number.NaN;
  pushDir(fromX, fromZ, victim.pos.x, victim.pos.z, dir);
  world.events.push(
    { kind: 'knockdown', soldier: victim.id, squad: vsq.id, dirX: dir.x, dirZ: dir.z, force: clamp(force, 0, 1) },
    world.tick,
  );
}
