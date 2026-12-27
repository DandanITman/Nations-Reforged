// Structures that shoot (docs/TECH.md section 23.2): every finished Town Hall, armed tower, border fort,
// river fort and siege fort shoots STRUCTURE_FIRE volleys at the nearest enemy squad within its
// weapon's range, from the structure's top, through the combat projectile code and hit table, as a
// steady unranked shooter at rest. Towers and forts spread the shots of a volley over its period. A
// Town Hall fires its volley as one quick burst (TOWN_HALL_VOLLEY_GAP apart, from points across its
// roof): 1 arrow every 3 s with nobody inside, plus one per TOWN_BELL.citizensPerArrow citizens
// sheltering inside (the town bell, TECH 24.4), and a capital's Town Hall three times that until the
// rush guard ends (GDD 13.4). Concealed buildings and sites do not shoot; kills credit no squad. They
// shoot at hostile squads only (teams), and cover turns its share of the hits into misses.
// A wall, tower or fort with a mounted engine (castle upgrade, data/castle.ts) independently
// shoots it on its own slow cadence, a little above the top: bolts that go through 2 men, or stones
// that burst on a clump. It picks siege engine squads first (MountDef.enginePull).
// Play-test round 6: a scholars' home building shoots too while scholars shelter in it (stepShelterFire).
// Play-test round 10: a Watch Fort with arrow slits (castle upgrade) shoots WATCH_FIRE with tower bows
// (stepWatchFire); with fire arrows every arrow it shoots is flaming (Projectile.fire, burning.ts).
// Play-test round 10: citizens sheltering in a fort (the town bell) add one arrow per
// TOWN_BELL.citizensPerArrow to its volley; a Watch Fort or Supply Fort (STRUCTURE_FIRE shots 0) shoots
// only those arrows, on its own shooter, beside any arrow slits.
// Play-test round 10b: England's Royal Keep shoots like a strong fort (STRUCTURE_FIRE.royal_keep). While
// its Beacon Fires burn (sim/signature), every lit English tower and fort shoots faster, with fire arrows.

import { TOWN_BELL } from '../../data/alerts';
import { MOUNTS, WATCH_FIRE } from '../../data/castle';
import { CAPTURE, STRUCTURE_FIRE, TOWER_FIRE, TOWER_WEAPONS } from '../../data/forts';
import { SCHOLAR } from '../../data/scholars';
import { COUNCIL } from '../../data/signatures';
import { RANGED, type RangedWeaponDef } from '../../data/weapons';
import { scholarsInside, shelterArrows, shelterHomes } from '../economy/scholarState';
import { scatterHit } from '../abilities/hooks';
import { beaconRate } from '../signature/state';
import { coverAt } from '../fieldworks/cover';
import { pieceUpgrades, upgradesOf } from '../forts/upgradeState';
import { shelteredIn, shelterVolley } from '../fieldworks/shelter';
import { terrainAt } from '../map/heightfield';
import { TerrainKind } from '../map/types';
import type { Building, Squad } from '../types';
import type { World } from '../World';
import {
  FORT_TOP,
  MISS_MAX,
  MISS_MIN,
  RUSH_GUARD_MULT,
  SCATTER_K,
  STRUCTURE_JITTER,
  STRUCTURE_SCAN,
  TARGET_Y_FOOT,
  TARGET_Y_MOUNTED,
  TOWN_HALL_ROOF_SPREAD,
  TOWN_HALL_TOP,
  TOWN_HALL_VOLLEY_GAP,
} from './constants';
import { flightTime, launchFromStructure } from './projectiles';
import { pickTarget } from './ranged';
import { len } from './scan';
import { screened } from './screen';
import { mantletCover, TOWER_AIM, TOWER_SLOW, towerSuppression } from './siegeCover';
import { shooterOf, type SiegeState } from './siegeState';
import { foe } from './sides';
import { squadCombatOf, type CombatState } from './state';
import { structureTop } from './structureHits';
import { gauss, HIT, mounted, rangedHitChance, rollHit } from './tables';
import { wallLift } from './wallMen';

type FireKind = keyof typeof STRUCTURE_FIRE;

/**
 * Embrasures cover their side of the town, including the foot of the wall
 * and the first part of a breach. Towers across the square cannot fire
 * through the town to join the same volley. Standalone forts are unchanged.
 */
export function towerCovers(tower: Building, city: { x: number; z: number }, x: number, z: number): boolean {
  const dx = tower.x - city.x;
  const dz = tower.z - city.z;
  const r2 = dx * dx + dz * dz;
  return r2 < 36 || (x - city.x) * dx + (z - city.z) * dz >= 0.25 * r2;
}

/** Standalone scenario towers have built-in archers. Wall towers need a crew. A mount fires separately. */
export function armedTower(b: Building): boolean {
  return b.type === 'tower' && (b.fort === null || b.fort.weapon !== null);
}

/** The weapon a shooting structure uses: towers by their crew, everything else tower bows. */
export function structureWeapon(b: Building): RangedWeaponDef {
  if (b.type === 'tower') return TOWER_WEAPONS[b.fort?.weapon ?? 'arrows'];
  return RANGED.tower_bow;
}

/** Volley of a shooting structure: towers by their weapon, the rest by type (undefined when it does not shoot). */
function fireOf(b: Building): { shots: number; period: number } | undefined {
  if (b.type === 'wall' || b.type === 'gate') return undefined;
  if (b.type === 'tower') return armedTower(b) ? TOWER_FIRE[b.fort?.weapon ?? 'arrows'] : undefined;
  if (b.council) return COUNCIL.fire;
  return STRUCTURE_FIRE[b.type as FireKind];
}

/**
 * Arrows per volley of Town Hall `b` at full integrity with `sheltered` citizens inside: the empty
 * volley plus one per TOWN_BELL.citizensPerArrow citizens (rounded up), times RUSH_GUARD_MULT for a
 * capital inside the rush guard.
 */
export function townHallArrows(world: World, b: Building, sheltered = shelteredIn(world, b.id)): number {
  let shots = (STRUCTURE_FIRE.town_hall?.shots ?? 1) + Math.ceil(sheltered / TOWN_BELL.citizensPerArrow);
  const city = world.getCity(b.city);
  if (city !== undefined && city.capital && world.time < CAPTURE.rushGuard) shots *= RUSH_GUARD_MULT;
  return shots;
}

/** Shots per volley of a finished shooting structure (0 when it does not shoot). */
export function structureShots(world: World, b: Building): number {
  const fire = fireOf(b);
  if (fire === undefined) return 0;
  // Citizens sheltering in a fort add arrows as in a Town Hall (play-test round 10).
  const shots = b.type === 'town_hall' ? townHallArrows(world, b) : fire.shots + shelterVolley(shelteredIn(world, b.id));
  if (shots <= 0) return 0;
  // A battered structure has fewer places left to shoot from: volleys shrink with its integrity.
  const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
  return Math.max(1, Math.round(shots * share));
}

/** A mounted engine sits this far above the structure's top (m). */
const MOUNT_LIFT = 1;

/** Royal Keep battlement height (m): its model tops out near 18 m with the turrets. */
const KEEP_TOP = 15;

/** Height (m above the ground) the structure shoots from. */
function shootHeight(b: Building): number {
  if (b.type === 'tower' || b.type === 'wall') return structureTop(b);
  // Round 10b: the Royal Keep shoots from its battlements, well above a fort's.
  if (b.type === 'royal_keep') return KEEP_TOP;
  if (b.council) return 5.1; // Timber lookout firing ports.
  return b.type === 'town_hall' ? TOWN_HALL_TOP : FORT_TOP;
}

/** Every shooting structure: scan for a target now and then, and shoot on its volley cadence. */
export function stepStructureFire(world: World, cs: CombatState, ss: SiegeState, dt: number): void {
  const list = ss.structures;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.state !== 'done' || b.concealed) continue;
    const fire = fireOf(b);
    if (fire === undefined) continue;
    // A fort that shoots only with citizens sheltering in it (shots 0) waits for them.
    if (fire.shots <= 0 && structureShots(world, b) <= 0) continue;
    const sh = shooterOf(b);
    const w = structureWeapon(b);
    if (sh.shotT > 0) sh.shotT = Math.max(0, sh.shotT - dt);
    sh.scanT -= dt;
    let t = sh.target !== -1 ? world.getSquad(sh.target) : undefined;
    if (t !== undefined && (t.destroyed || !foe(cs, t.owner, b.owner) || squadCombatOf(t).alive === 0 || screened(t))) t = undefined;
    if (sh.scanT <= 0 || (t === undefined && sh.target !== -1)) {
      sh.scanT = Math.max(0, sh.scanT) + STRUCTURE_SCAN;
      sh.target = scan(world, cs, ss, b, w, sh.target, 0, 0);
      t = sh.target !== -1 ? world.getSquad(sh.target) : undefined;
    }
    if (t === undefined || sh.shotT > 0) continue;
    // A Town Hall fixes the size of a volley when it starts; arrows left from a volley whose target
    // was lost go at the next target found.
    const hall = b.type === 'town_hall';
    if (hall && sh.left === 0) {
      sh.size = structureShots(world, b);
      sh.left = sh.size;
    }
    const shots = hall ? sh.size : structureShots(world, b);
    if (shots <= 0) continue;
    // Beacon Fires (play-test round 10b, sim/signature): a lit tower or fort shoots faster, with fire arrows.
    const beacon = hall ? 1 : beaconRate(world, b);
    if (!shoot(world, cs, b, w, t, dt, hall ? sh.size - sh.left : -1, 0, beacon > 1 || fireArrows(world, b))) {
      // Nobody of the target squad is quite in range: look again at the next scan.
      sh.target = -1;
      continue;
    }
    const J = STRUCTURE_JITTER;
    if (!hall) {
      // Round 16 (siege pass 2): a suppressed tower shoots slower (siegeCover.ts).
      const slow = b.type === 'tower' ? 1 - TOWER_SLOW * towerSuppression(world, b) : 1;
      sh.shotT = (fire.period / shots / beacon / slow) * world.rng.range(1 - J, 1 + J);
      continue;
    }
    sh.left--;
    const gap = Math.min(TOWN_HALL_VOLLEY_GAP, (0.6 * fire.period) / shots);
    // The next volley starts a period (jittered once per volley) after this one started.
    sh.shotT = sh.left > 0 ? gap : Math.max(gap, fire.period * world.rng.range(1 - J, 1 + J) - (shots - 1) * gap);
  }
  stepMountFire(world, cs, ss, dt);
  stepWatchFire(world, cs, ss, dt);
  stepShelterFire(world, cs, ss, dt);
}

/** True when `b` is a Watch Fort with fire arrows: its arrows are flaming. Pure read. */
export function fireArrows(world: World, b: Building): boolean {
  return b.type === 'watch_fort' && pieceUpgrades(world, b)?.fireArrows === true;
}

/** Arrows per volley of Watch Fort `b`'s slits (0 without them), fewer as it is battered. */
export function watchShots(world: World, b: Building): number {
  if (b.type !== 'watch_fort' || pieceUpgrades(world, b)?.slits !== true) return 0;
  const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
  return Math.max(1, Math.round(WATCH_FIRE.shots * share));
}

/**
 * Watch Forts with arrow slits (play-test round 10): each shoots WATCH_FIRE.shots tower arrows every
 * WATCH_FIRE.period seconds (spread over it, jittered) at the nearest enemy in range, flaming once it
 * has fire arrows. The upgrade record keeps its aim (a watch fort takes no mounted engine). This adds to
 * any arrows of citizens sheltering in it (the main loop, STRUCTURE_FIRE.watch_fort).
 */
function stepWatchFire(world: World, cs: CombatState, ss: SiegeState, dt: number): void {
  const list = upgradesOf(world).list;
  for (let i = 0; i < list.length; i++) {
    const u = list[i]!;
    const b = u.b;
    if (!u.slits || b.type !== 'watch_fort' || b.state !== 'done' || b.concealed || world.getBuilding(b.id) !== b) continue;
    const shots = watchShots(world, b);
    const w = RANGED.tower_bow;
    if (u.shotT > 0) u.shotT = Math.max(0, u.shotT - dt);
    u.scanT -= dt;
    let t = u.target !== -1 ? world.getSquad(u.target) : undefined;
    if (t !== undefined && (t.destroyed || !foe(cs, t.owner, b.owner) || squadCombatOf(t).alive === 0 || screened(t))) t = undefined;
    if (u.scanT <= 0 || (t === undefined && u.target !== -1)) {
      u.scanT = Math.max(0, u.scanT) + STRUCTURE_SCAN;
      u.target = scan(world, cs, ss, b, w, u.target, 0, 0);
      t = u.target !== -1 ? world.getSquad(u.target) : undefined;
    }
    if (t === undefined || u.shotT > 0) continue;
    const beacon = beaconRate(world, b);
    if (!shoot(world, cs, b, w, t, dt, -1, 0, u.fireArrows || beacon > 1)) {
      u.target = -1;
      continue;
    }
    u.shotT = (WATCH_FIRE.period / shots / beacon) * world.rng.range(1 - STRUCTURE_JITTER, 1 + STRUCTURE_JITTER);
  }
}

/** The bow of a home building while scholars shelter in it: tower bows, at SCHOLAR.fireRange. */
const SHELTER_BOW: RangedWeaponDef = { ...RANGED.tower_bow, range: SCHOLAR.fireRange };

/**
 * Scholars' home buildings (play-test round 6, economy/scholars.ts): while scholars shelter inside,
 * the building shoots shelterArrows(n) arrows every SCHOLAR.firePeriod seconds (spread over it) at
 * the nearest enemy within SCHOLAR.fireRange, fewer as it is battered.
 */
function stepShelterFire(world: World, cs: CombatState, ss: SiegeState, dt: number): void {
  const homes = shelterHomes(world);
  if (homes === undefined || homes.size === 0) return;
  for (const id of homes.keys()) {
    const b = world.getBuilding(id);
    if (b === undefined || b.state !== 'done' || b.concealed) continue;
    const arrows = shelterArrows(scholarsInside(world, id));
    if (arrows <= 0) continue;
    const share = b.maxIntegrity > 0 ? b.integrity / b.maxIntegrity : 1;
    const shots = Math.max(1, Math.round(arrows * share));
    const sh = shooterOf(b);
    const w = SHELTER_BOW;
    if (sh.shotT > 0) sh.shotT = Math.max(0, sh.shotT - dt);
    sh.scanT -= dt;
    let t = sh.target !== -1 ? world.getSquad(sh.target) : undefined;
    if (t !== undefined && (t.destroyed || !foe(cs, t.owner, b.owner) || squadCombatOf(t).alive === 0 || screened(t))) t = undefined;
    if (sh.scanT <= 0 || (t === undefined && sh.target !== -1)) {
      sh.scanT = Math.max(0, sh.scanT) + STRUCTURE_SCAN;
      sh.target = scan(world, cs, ss, b, w, sh.target, 0, 0);
      t = sh.target !== -1 ? world.getSquad(sh.target) : undefined;
    }
    if (t === undefined || sh.shotT > 0) continue;
    if (!shoot(world, cs, b, w, t, dt, -1, 0)) {
      sh.target = -1;
      continue;
    }
    sh.shotT = (SCHOLAR.firePeriod / shots) * world.rng.range(1 - STRUCTURE_JITTER, 1 + STRUCTURE_JITTER);
  }
}

/**
 * Mounted engines (castle upgrades): each finished wall, tower or fort with one shoots its weapon every
 * MountDef.period seconds (jittered) at the best target in range, siege engines first.
 */
function stepMountFire(world: World, cs: CombatState, ss: SiegeState, dt: number): void {
  const list = upgradesOf(world).list;
  for (let i = 0; i < list.length; i++) {
    const u = list[i]!;
    const b = u.b;
    if (u.mount === null || b.state !== 'done' || b.concealed || world.getBuilding(b.id) !== b) continue;
    if (b.type === 'wall') {
      if (b.fort === null || u.mount !== 'ballista') continue;
    } else if (b.type !== 'tower' && fireOf(b) === undefined) continue;
    const def = MOUNTS[u.mount];
    const w = RANGED[def.weapon];
    if (u.shotT > 0) u.shotT = Math.max(0, u.shotT - dt);
    u.scanT -= dt;
    let t = u.target !== -1 ? world.getSquad(u.target) : undefined;
    if (t !== undefined && (t.destroyed || !foe(cs, t.owner, b.owner) || squadCombatOf(t).alive === 0 || screened(t))) t = undefined;
    if (u.scanT <= 0 || (t === undefined && u.target !== -1)) {
      u.scanT = Math.max(0, u.scanT) + STRUCTURE_SCAN;
      u.target = scan(world, cs, ss, b, w, u.target, def.enginePull, def.minRange);
      t = u.target !== -1 ? world.getSquad(u.target) : undefined;
    }
    if (t === undefined || u.shotT > 0) continue;
    if (!shoot(world, cs, b, w, t, dt, -1, MOUNT_LIFT)) {
      u.target = -1;
      continue;
    }
    u.shotT = def.period * world.rng.range(1 - STRUCTURE_JITTER, 1 + STRUCTURE_JITTER);
  }
}

/**
 * The nearest enemy squad through the squad centre hash. Batteries check the centre, other shooters
 * check the near edge. Shots that pick a man (arrows, bolts and bullets) skip a squad none of whose men is
 * in range, so a long block at the edge of range cannot hold the structure's fire. The current target
 * wins small differences (`cur`); siege engine squads count `pull` m nearer, and squads whose centre is
 * nearer than `min` are skipped (a mounted stone thrower). Returns its id or -1.
 */
function scan(world: World, cs: CombatState, ss: SiegeState, b: Building, w: RangedWeaponDef, cur: number, pull: number, min: number): number {
  const range = w.range;
  const men = w.projectile !== 'roundshot' && w.projectile !== 'stone';
  const hash = ss.squadHash;
  const n = hash.query(b.x, b.z, range + ss.maxSquadR, ss.qbuf);
  const city = (b.type === 'tower' || b.type === 'wall') && b.city >= 0 ? world.getCity(b.city) : undefined;
  let best = -1;
  let bestGap = Infinity;
  for (let k = 0; k < n; k++) {
    const j = ss.qbuf[k]!;
    const sq = world.squads[ss.squadIdx[j]!]!;
    if (sq.destroyed || !foe(cs, sq.owner, b.owner)) continue;
    if ((sq.delivery || sq.job?.kind === 'trade') && world.players[b.owner]?.neutral && world.getCity(b.city)?.freeCity) continue;
    const sc = cs.scs[ss.squadIdx[j]!]!;
    // Not a general his guard screens (round 10b, screen.ts).
    if (sc.alive === 0 || sc.screened) continue;
    const d = len(sc.cx - b.x, sc.cz - b.z);
    // Batteries aim at the middle of a formation. A straggler cannot draw a shot far beyond the ring.
    const gap = w.projectile === 'roundshot' ? d : d - sc.radius;
    if (gap > range || d < min) continue;
    if (city && !towerCovers(b, city, sc.cx, sc.cz)) continue;
    const score = gap - (sq.id === cur ? 3 : 0) - (pull > 0 && sq.type.line === 'siege' ? pull : 0);
    if (score >= bestGap || (men && !manInRange(sq, b.x, b.z, range))) continue;
    bestGap = score;
    best = sq.id;
  }
  return best;
}

/** True when a living soldier of `sq` stands within `range` of (x, z). */
function manInRange(sq: Squad, x: number, z: number, range: number): boolean {
  const r2 = range * range;
  const soldiers = sq.soldiers;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    if (!so.alive) continue;
    const dx = so.pos.x - x;
    const dz = so.pos.z - z;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

/**
 * One shot at squad `tsq`. False when no man of it is in range. `k` is the
 * arrow's place in a Town Hall volley (-1 for other structures): it leaves from its own spot on the
 * roof, so a volley is seen as many arrows. The hit chance is still taken from the hall's centre. A
 * mounted engine shoots from `lift` m above the top. A stone (a mounted stone
 * thrower) lobs at the squad's centre with the siege scatter and bursts there. `fire`: arrows go out
 * flaming (a Watch Fort's fire arrows).
 */
function shoot(world: World, cs: CombatState, b: Building, w: RangedWeaponDef, tsq: Squad, dt: number, k: number, lift: number, fire = false): boolean {
  const rng = world.rng;
  const ground = world.groundY(b.x, b.z);
  const sy = ground + shootHeight(b) + lift;
  const tsc = squadCombatOf(tsq);
  const city = (b.type === 'tower' || b.type === 'wall') && b.city >= 0 ? world.getCity(b.city) : undefined;
  if (city && !towerCovers(b, city, tsc.cx, tsc.cz)) return false;
  if (w.projectile === 'stone') {
    const d = len(tsc.cx - b.x, tsc.cz - b.z);
    if (d - tsc.radius > w.range) return false;
    const sd = (1 - w.accuracy) * (SCATTER_K * d + 1);
    const tx = tsc.cx + gauss(rng) * sd;
    const tz = tsc.cz + gauss(rng) * sd;
    const T = flightTime('stone', len(tx - b.x, tz - b.z), w.speed);
    launchFromStructure(world, cs, b, 'stone', w, b.x, sy, b.z, tx, world.groundY(tx, tz), tz, T, null, null, 'miss');
    return true;
  }
  if (w.projectile === 'roundshot') {
    const d = len(tsc.cx - b.x, tsc.cz - b.z);
    if (d > w.range) return false;
    const sd = 0.03 * d + 1;
    const tx = tsc.cx + gauss(rng) * sd;
    const tz = tsc.cz + gauss(rng) * sd;
    const T = flightTime('roundshot', len(tx - b.x, tz - b.z), w.speed);
    // A structure's ball strikes the first enemy man in its way (round 13: HIT arms it, projectiles.ts).
    launchFromStructure(world, cs, b, 'roundshot', w, b.x, sy, b.z, tx, world.groundY(tx, tz), tz, T, null, null, HIT);
    return true;
  }
  const tgt = pickTarget(world, tsq, b.x, b.z, w.range);
  if (tgt === null) return false;
  const big = mounted(tsq.type);
  // A man on a wall is shot at up on its walk.
  const tLift = wallLift(tsq);
  const tg = world.surfaceY(tgt.pos.x, tgt.pos.z) + tLift;
  const dist = len(tgt.pos.x - b.x, tgt.pos.z - b.z);
  const base = rangedHitChance({
    weapon: w,
    dist,
    cavalry: big,
    forest: terrainAt(world.map, tgt.pos.x, tgt.pos.z) === TerrainKind.Forest,
    dh: sy - (tg + (big ? TARGET_Y_MOUNTED : TARGET_Y_FOOT)),
    gait: 'idle',
    // Round 16 (siege pass 2): a tower under the archers' fire shoots less well (siegeCover.ts).
    suppression: b.type === 'tower' ? TOWER_AIM * towerSuppression(world, b) : 0,
    rank: 0,
    led: false,
  });
  const kind = w.projectile;
  // One hit roll (play-test round 13; the hit's damage comes off the squad's pool on arrival).
  // Scattered riders are hit less (abilities/hooks.ts, round 10b). Round 16: men behind mantlets too.
  const result = rollHit(rng, base * scatterHit(tsq), Math.max(coverAt(world, tgt, b.x, b.z), mantletCover(world, tsq, b.x, b.z, kind))) ? HIT : 'miss';
  // Lead the target by its current velocity over the flight time.
  const lead = flightTime(kind, dist, w.speed);
  let tx = tgt.pos.x + ((tgt.pos.x - tgt.prevPos.x) / dt) * lead;
  let tz = tgt.pos.z + ((tgt.pos.z - tgt.prevPos.z) / dt) * lead;
  let ty: number;
  if (result === 'miss') {
    const ang = rng.range(-Math.PI, Math.PI);
    const r = rng.range(MISS_MIN, MISS_MAX);
    tx += Math.sin(ang) * r;
    tz += Math.cos(ang) * r;
    ty = world.groundY(tx, tz);
  } else {
    ty = world.surfaceY(tx, tz) + tLift + (big ? TARGET_Y_MOUNTED : TARGET_Y_FOOT);
  }
  let sx = b.x;
  let sz = b.z;
  if (k >= 0) {
    // Three across and two deep over the roof, turned with the hall (no rng: replays stay put).
    const lat = ((k % 3) - 1) * TOWN_HALL_ROOF_SPREAD;
    const fwd = ((Math.floor(k / 3) % 2) - 0.5) * TOWN_HALL_ROOF_SPREAD;
    const c = Math.cos(b.rot);
    const s = Math.sin(b.rot);
    sx += c * lat + s * fwd;
    sz += -s * lat + c * fwd;
  }
  const T = flightTime(kind, len(tx - sx, tz - sz), w.speed);
  const proj = launchFromStructure(world, cs, b, kind, w, sx, sy, sz, tx, ty, tz, T, result === 'miss' && kind !== 'bullet' ? null : tgt, tsq, result);
  if (fire && kind === 'arrow') proj.fire = true;
  return true;
}
