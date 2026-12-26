// Attack detection (docs/TECH.md section 24.6, GDD 11): a wound, death or structure hit on something
// a player owns, caused by an enemy, marks or refreshes an AttackSpot. The attacker comes from the
// events just before the hit (the blow, the shot's impact, the burst, the canister blast), else from a
// live enemy projectile or trap at the victim, else from any enemy squad within ENEMY_NEAR (for a
// charge wound, else the enemy anti-cavalry work the rider ran into).

import { ATTACK_GLOW } from '../../data/alerts';
import { FIELDWORKS } from '../../data/fieldworks';
import type { ProjectileKind } from '../../data/weapons';
import { regionAt } from '../cities';
import type { DeathCause } from '../types';
import type { World } from '../World';
import { canAlert, CAUSE_INDEX, isFoe, pushAlert, type AlertState } from './state';
import { ENEMY_NEAR, PROJ_RING, SHOT_NEAR, TRAP_NEAR, WORK_NEAR } from './tuning';

const MASK = PROJ_RING - 1;
const R2 = ATTACK_GLOW.radius * ATTACK_GLOW.radius;
const CANISTER = CAUSE_INDEX.canister;

const deathCauseOf = (kind: ProjectileKind): DeathCause => (kind === 'firepot' ? 'fire' : kind);

/** Owner of the squad a soldier belongs to (also a dead one), else of the squad id, else -1. */
function ownerOf(world: World, soldier: number, squad: number): number {
  const sq = world.squadOfSoldier(soldier) ?? (squad >= 0 ? world.getSquad(squad) : undefined);
  return sq === undefined ? -1 : sq.owner;
}

/** Remember who fired a projectile (`shot` and `structureShot` events). */
export function rememberShot(st: AlertState, projectile: number, owner: number): void {
  if (projectile < 0) return;
  const slot = projectile & MASK;
  st.projId[slot] = projectile;
  st.projOwner[slot] = owner;
}

/** A soldier fired: remember the projectile's owner. */
export function noteShot(world: World, st: AlertState, shooter: number, squad: number, projectile: number): void {
  rememberShot(st, projectile, ownerOf(world, shooter, squad));
}

/** A structure shot (a canister blast with no shooter may follow on the same tick). */
export function noteStructureShot(world: World, st: AlertState, building: number, projectile: number, tick: number): void {
  const b = world.getBuilding(building);
  const owner = b === undefined ? -1 : b.owner;
  st.structOwner = owner;
  st.structTick = tick;
  rememberShot(st, projectile, owner);
}

/** A melee blow wounded or killed `target`. */
export function noteBlow(world: World, st: AlertState, attacker: number, target: number, tick: number): void {
  st.hitSoldier = target;
  st.hitOwner = ownerOf(world, attacker, -1);
  st.hitTick = tick;
}

function projectileOwner(world: World, st: AlertState, id: number): number {
  if (id < 0) return -1;
  const slot = id & MASK;
  if (st.projId[slot] === id) return st.projOwner[slot]!;
  const list = world.projectiles;
  for (let i = 0; i < list.length; i++) if (list[i]!.id === id) return list[i]!.owner;
  return -1;
}

/** A projectile ended: on a soldier (`target`), or on the ground or a structure (a burst may follow). */
export function noteImpact(world: World, st: AlertState, projectile: number, kind: ProjectileKind, target: number, tick: number): void {
  const owner = projectileOwner(world, st, projectile);
  const c = CAUSE_INDEX[deathCauseOf(kind)];
  st.causeOwner[c] = owner;
  st.causeTick[c] = tick;
  if (target >= 0) {
    st.hitSoldier = target;
    st.hitOwner = owner;
    st.hitTick = tick;
  } else {
    st.areaOwner = owner;
    st.areaTick = tick;
  }
}

/** A canister blast: from a gun crew, or from a tower (the structure shot just before it). */
export function noteCanister(world: World, st: AlertState, shooter: number, squad: number, tick: number): void {
  const owner = shooter >= 0 || squad >= 0 ? ownerOf(world, shooter, squad) : st.structTick === tick ? st.structOwner : -1;
  st.causeOwner[CANISTER] = owner;
  st.causeTick[CANISTER] = tick;
}

/** Any squad hostile to `owner` with its anchor within ENEMY_NEAR of (x, z), or -1. */
function enemySquadNear(world: World, st: AlertState, owner: number, x: number, z: number): number {
  const r2 = ENEMY_NEAR * ENEMY_NEAR;
  const list = world.squads;
  for (let i = 0; i < list.length; i++) {
    const sq = list[i]!;
    if (sq.destroyed || !isFoe(st, sq.owner, owner)) continue;
    const dx = sq.anchor.x - x;
    const dz = sq.anchor.z - z;
    if (dx * dx + dz * dz <= r2) return sq.owner;
  }
  return -1;
}

/** Owner of a live projectile hostile to `owner` within SHOT_NEAR of (x, z), or -1. */
function enemyShotNear(world: World, st: AlertState, owner: number, x: number, z: number): number {
  const r2 = SHOT_NEAR * SHOT_NEAR;
  const list = world.projectiles;
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    if (!isFoe(st, p.owner, owner)) continue;
    const dx = p.x - x;
    const dz = p.z - z;
    if (dx * dx + dz * dz <= r2) return p.owner;
  }
  return -1;
}

/** Owner of a trap hostile to `owner` within TRAP_NEAR of (x, z), or -1. */
function enemyTrapNear(world: World, st: AlertState, owner: number, x: number, z: number): number {
  const r2 = TRAP_NEAR * TRAP_NEAR;
  const list = world.traps;
  for (let i = 0; i < list.length; i++) {
    const t = list[i]!;
    if (!isFoe(st, t.owner, owner)) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    if (dx * dx + dz * dz <= r2) return t.owner;
  }
  return -1;
}

/**
 * Owner of a finished anti-cavalry field work hostile to `owner` that a rider at (x, z) ran into, or -1.
 * A work the same charge broke is already razed (debris) when its wounds are read, so it counts too.
 */
function enemyWorkNear(world: World, st: AlertState, owner: number, x: number, z: number): number {
  const list = world.fieldworks;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    if (f.state === 'site' || !FIELDWORKS[f.kind].antiCav || !isFoe(st, f.owner, owner)) continue;
    const r = (f.w + f.d) * 0.5 + WORK_NEAR;
    const dx = f.x - x;
    const dz = f.z - z;
    if (dx * dx + dz * dz <= r * r) return f.owner;
  }
  return -1;
}

/** Who hurt soldier `soldier` of `owner` at (x, z) on `tick`, or -1 when no enemy did. */
function attackerOf(world: World, st: AlertState, soldier: number, cause: DeathCause, tick: number, owner: number, x: number, z: number): number {
  if (st.hitTick === tick && st.hitSoldier === soldier) return st.hitOwner;
  const c = CAUSE_INDEX[cause];
  if (st.causeTick[c] === tick && isFoe(st, st.causeOwner[c]!, owner)) return st.causeOwner[c]!;
  switch (cause) {
    case 'arrow':
    case 'bullet':
    case 'roundshot':
    case 'sling':
    case 'bolt':
    case 'stone':
    case 'fire': {
      const by = enemyShotNear(world, st, owner, x, z);
      if (by >= 0) return by;
      break;
    }
    case 'trap':
      return enemyTrapNear(world, st, owner, x, z);
    case 'charge': {
      // A charge wound with no blow before it: the enemy it charged, or the stakes it ran into.
      const by = enemySquadNear(world, st, owner, x, z);
      return by >= 0 ? by : enemyWorkNear(world, st, owner, x, z);
    }
    default:
      break;
  }
  return enemySquadNear(world, st, owner, x, z);
}

/** A spot of `owner` within the glow radius of (x, z) already hit this tick (nothing to add). */
function refreshedNear(world: World, owner: number, x: number, z: number): boolean {
  const spots = world.attackSpots;
  const now = world.time;
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i]!;
    if (s.owner !== owner || s.last < now) continue;
    const dx = s.x - x;
    const dz = s.z - z;
    if (dx * dx + dz * dz <= R2) return true;
  }
  return false;
}

/** Refresh the nearest spot of `owner` within the glow radius, or open a new one (and sound the alert). */
function markSpot(world: World, st: AlertState, owner: number, x: number, z: number): void {
  const spots = world.attackSpots;
  const now = world.time;
  let best = -1;
  let bestD = R2;
  for (let i = 0; i < spots.length; i++) {
    const s = spots[i]!;
    if (s.owner !== owner) continue;
    const dx = s.x - x;
    const dz = s.z - z;
    const d = dx * dx + dz * dz;
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best >= 0) {
    spots[best]!.last = now;
    return;
  }
  const region = regionAt(world.map, x, z);
  spots.push({ owner, region, x, z, first: now, last: now });
  pushAlert(world, st, 'attack', owner, region, x, z);
}

const isShotCause = (cause: DeathCause): boolean =>
  cause === 'arrow' || cause === 'bullet' || cause === 'roundshot' || cause === 'sling' || cause === 'bolt' || cause === 'stone' || cause === 'fire';

/** A soldier was wounded or killed (`wound` and `death` events). */
export function soldierHit(world: World, st: AlertState, soldier: number, squad: number, cause: DeathCause, tick: number): void {
  if (cause === 'attrition') return;
  const so = world.soldier(soldier);
  if (so === undefined) return;
  const owner = ownerOf(world, soldier, squad);
  if (!canAlert(world, st, owner)) return;
  const x = so.pos.x;
  const z = so.pos.z;
  // A visiting merchant attacked out of his host's sight is not the host's alarm (round 18).
  const sq = world.squadOfSoldier(soldier) ?? world.getSquad(squad);
  if (sq?.guest === true && !world.vision.visible(owner, x, z)) return;
  if (refreshedNear(world, owner, x, z)) return;
  const by = attackerOf(world, st, soldier, cause, tick, owner, x, z);
  if (isFoe(st, by, owner)) {
    markSpot(world, st, owner, x, z);
    return;
  }
  // Round shot ploughs through men before its impact event: look again once the tick's events are read.
  if (isShotCause(cause) && !(st.hitTick === tick && st.hitSoldier === soldier) && st.pendCount < st.pendOwner.length) {
    const k = st.pendCount++;
    st.pendOwner[k] = owner;
    st.pendCause[k] = CAUSE_INDEX[cause];
    st.pendTick[k] = tick;
    st.pendX[k] = x;
    st.pendZ[k] = z;
  }
}

/** Hits whose shot was only named by a later event of the same tick (see soldierHit). */
export function resolvePending(world: World, st: AlertState): void {
  for (let k = 0; k < st.pendCount; k++) {
    const c = st.pendCause[k]!;
    const owner = st.pendOwner[k]!;
    if (st.causeTick[c] !== st.pendTick[k] || !isFoe(st, st.causeOwner[c]!, owner)) continue;
    const x = st.pendX[k]!;
    const z = st.pendZ[k]!;
    if (!refreshedNear(world, owner, x, z)) markSpot(world, st, owner, x, z);
  }
  st.pendCount = 0;
}

/** A structure of `owner` took a hit at (x, z) (`structureHit`). */
export function structureHit(world: World, st: AlertState, owner: number, x: number, z: number, tick: number): void {
  if (!canAlert(world, st, owner) || refreshedNear(world, owner, x, z)) return;
  let by = st.areaTick === tick && isFoe(st, st.areaOwner, owner) ? st.areaOwner : -1;
  if (by < 0) by = enemySquadNear(world, st, owner, x, z);
  if (by < 0) by = enemyShotNear(world, st, owner, x, z);
  if (!isFoe(st, by, owner)) return;
  markSpot(world, st, owner, x, z);
}

/** Drop spots ATTACK_GLOW.hold seconds after their last hit. */
export function expireSpots(world: World): void {
  const spots = world.attackSpots;
  const now = world.time;
  for (let i = spots.length - 1; i >= 0; i--) {
    if (now - spots[i]!.last > ATTACK_GLOW.hold + 1e-9) spots.splice(i, 1);
  }
}
