// Torches and building fires (play-test round 2, docs/TECH.md section 33.x). Foot soldiers and
// cavalry with a building target (any enemy building: isTarget) throw a burning torch at it every
// TORCH.intervalMin to intervalMax seconds once they stand within TORCH.range of its footprint. The
// torch flies a short arc (a 'torchThrown' event carries it for render; the sim keeps only its landing
// point and time) and, landing on the building, does a little damage and adds fire. Fire (0 to 1 per
// building) burns a share of the building's maximum integrity each TORCH.tick by material. An established
// fire on an ordinary building keeps burning until doused. All damage goes through
// damageBuilding with the thrower's owner, so the Town Hall break rule (sim/capture/hall.ts) holds.
// Rams, ladders, engines and guns never throw torches; ranged infantry shoot the defenders first.
// A castle ditch never burns (play-test round 3): foot fill it instead (fill.ts).
// State lives in a WeakMap per world (not saved: saves replay the commands). Deterministic: world.rng.

import { BUILDINGS } from '../../data/buildings';
import { IRON_BURN } from '../../data/castle';
import type { WallMaterial } from '../../data/forts';
import { RANGED, TORCH } from '../../data/weapons';
import { hostile } from '../cities/sides';
import { ironBound } from '../forts/upgradeState';
import { damageBuilding, isPiece, isStructure } from '../structures';
import type { Building, Soldier, Squad } from '../types';
import type { World } from '../World';
import { GRAVITY, LAUNCH_Y_FOOT, LAUNCH_Y_MOUNTED } from './constants';
import { len } from './scan';
import { liveTarget } from './siegeState';
import { surrounding } from './surround';
import { structureAimPoint } from './siegeShots';
import { isDown, type CombatState } from './state';
import { footprintDistance, structureTop } from './structureHits';
import { gauss, mounted } from './tables';

/** One building on fire. */
interface Fire {
  b: Building;
  /** 0 to 1. */
  fire: number;
  /** Owner of the last torch: the burn's damage is theirs (Town Hall break, alerts). */
  by: number;
  /** Last fresh ignition, independent of the fire's own damage ticks. */
  litAt: number;
}

/** A torch in the air: where and when it lands. */
interface TorchFlight {
  b: Building;
  owner: number;
  /** Seconds flown and flight time. */
  t: number;
  T: number;
  x: number;
  y: number;
  z: number;
}

interface TorchState {
  flights: TorchFlight[];
  pool: TorchFlight[];
  /** Burning buildings in the order they caught fire (the burn order is fixed for replays). */
  burning: Fire[];
  byId: Map<number, Fire>;
  /** Seconds since the last burn tick. */
  tickT: number;
  /** Round 16 (siege pass 2): sapping damage gathered per squad id, not yet dealt (dealt SAP_STEP at a time). */
  sap: Map<number, number>;
}

const states = new WeakMap<World, TorchState>();

function stateOf(world: World): TorchState {
  let s = states.get(world);
  if (s === undefined) {
    s = { flights: [], pool: [], burning: [], byId: new Map(), tickT: 0, sap: new Map() };
    states.set(world, s);
  }
  return s;
}

const aim = { x: 0, z: 0 };

/**
 * Round 16 (siege pass 2, "work for the foot"): men with torches at an enemy wall piece, gate or tower also sap
 * its foot with picks and bars: each man in throwing range takes this much integrity a second off it, by
 * material, plus the localized breach work below. Dealt as 'melee' structure hits of at least SAP_STEP.
 */
export const SAP: Readonly<Record<WallMaterial, number>> = {
  wood: 0.3,
  earth: 0.2,
  mudbrick: 0.2,
  stone: 0.1,
  brick: 0.08,
  concrete: 0.02,
  sand: 0.2,
  hesco: 0.05,
};
/** Sapping lands in hits of at least this much integrity (fewer events). */
export const SAP_STEP = 5;

// ---- Materials ----

/**
 * What `b` burns as: a wall piece by its style, normal buildings and siege camps as wood, Town Halls,
 * forts and wonders as stone. (Sites burn as wood with TORCH.siteMult: see torchDamage and burnShare.)
 */
export function torchMaterial(b: Building): WallMaterial {
  if (isPiece(b)) return b.fort !== null ? b.fort.material : 'stone';
  if (b.type === 'siege_camp') return 'wood';
  return BUILDINGS[b.type].kind === 'normal' && b.type !== 'town_hall' ? 'wood' : 'stone';
}

/**
 * A material share from `table` for `b`: sites as wood x siteMult, gates at least gateWood of wood. An
 * iron-bound gate (castle upgrade, play-test round 5) takes IRON_BURN of that.
 */
function share(b: Building, table: Readonly<Record<WallMaterial, number>>): number {
  if (b.state === 'site') return table.wood * TORCH.siteMult;
  const v = table[torchMaterial(b)];
  if (b.type !== 'gate') return v;
  const g = Math.max(v, table.wood * TORCH.gateWood);
  return ironBound(b) ? g * IRON_BURN : g;
}

/** Integrity one landing torch takes off `b`. */
export const torchDamage = (b: Building): number => TORCH.damage * share(b, TORCH.direct);

/** Share of `b`'s maximum integrity a full fire burns per second. */
export const burnShare = (b: Building): number => share(b, TORCH.burn);

// ---- Fire ----

/** Farms and ordinary buildings, including their sites. Exclude the Town Hall and armed signatures. */
export function canSustainFire(b: Building): boolean {
  return BUILDINGS[b.type].kind === 'normal' && !isStructure(b);
}

/** Fire on `b`, 0 (none) to 1 (full). Pure read: render, audio and UI size flames and smoke by it. */
export function buildingFire(world: World, b: Building): number {
  const f = states.get(world)?.byId.get(b.id);
  return f === undefined || f.b !== b ? 0 : f.fire;
}

/** Add `amount` of fire to `b` (capped at 1), set by owner `by`. */
export function addFire(world: World, b: Building, amount: number, by: number): void {
  // A castle ditch does not burn (play-test round 3): foot fill it instead (fill.ts).
  if (b.state === 'razed' || !(amount > 0) || b.type === 'ditch') return;
  const s = stateOf(world);
  let f = s.byId.get(b.id);
  if (f === undefined || f.b !== b) {
    f = { b, fire: 0, by, litAt: world.time };
    s.byId.set(b.id, f);
    s.burning.push(f);
  }
  f.fire = Math.min(1, f.fire + amount);
  f.by = by;
  f.litAt = world.time;
}

// A battered timber building mustn't keep showing flames once its actual fire is out.
// A later hit can still light it up. This is only for render and audio.
const outAt = new WeakMap<Building, number>();
export const extinguishedSinceHit = (b: Building): boolean => (outAt.get(b) ?? -Infinity) >= Math.max(0, b.hitAt);

/** Host snapshots only drive the guest's readout. No fire enters the guest's damage loop. */
export function setReplicaFires(world: World, rows: [number, number][]): void {
  const { byId } = stateOf(world);
  for (const f of byId.values()) outAt.delete(f.b);
  byId.clear();
  for (const [id, fire] of rows) {
    const b = world.getBuilding(id);
    if (b === undefined || !Number.isFinite(fire) || fire < 0 || fire > 1) continue;
    byId.set(id, { b, fire, by: -1, litAt: world.time });
    if (fire === 0) outAt.set(b, world.time);
  }
}

/** Work on a fire for dt seconds. Farmers wait for a lull in the attack and forgo gathering while helping. */
export function douseFire(world: World, b: Building, dt: number, farmer = false): boolean {
  const f = states.get(world)?.byId.get(b.id);
  if (f === undefined || f.b !== b || f.fire <= 0) return false;
  if (farmer && world.time - f.litAt < TORCH.farmDelay) return false;
  f.fire = Math.max(0, f.fire - (farmer ? TORCH.farmDouse : TORCH.douse) * dt);
  if (f.fire === 0) outAt.set(b, world.time);
  return true;
}

// ---- Who throws ----

/**
 * Squads that throw torches at a building target: military foot and cavalry with no crewed piece,
 * except fire pot throwers (their pots already hurt walls: ranged.ts).
 */
export function throwsTorches(sq: Squad): boolean {
  if (sq.type.role !== 'military' || sq.type.gun !== null) return false;
  return sq.type.ranged === null || RANGED[sq.type.ranged].structure <= 0;
}

/**
 * True when `sq` should go to throwing distance of its building now: torch squads, but ranged ones
 * only while they have no enemy squad to shoot.
 */
export const torchesNow = (sq: Squad): boolean => throwsTorches(sq) && (sq.type.ranged === null || sq.target === -1);

/** Drop a soldier's torch timers (a squad taken off its building, or a soldier busy elsewhere). */
function clearMan(cs: CombatState, id: number): void {
  cs.hackHit[id] = 0;
  cs.hackT[id] = Number.NaN;
}

/**
 * A torch squad with a building target, once per tick (siege.ts stepSiege): each free soldier within
 * TORCH.range of the footprint starts a throw on his own random interval (the first one staggered),
 * and the torch leaves his hand TORCH.release into the clip. Soldiers in a duel, knocked down or
 * reloading wait; a moving squad does not throw. The man's timers are cs.hackT and cs.hackHit.
 */
export function stepTorchSquad(world: World, cs: CombatState, sq: Squad, dt: number): void {
  const b = !sq.retreating ? liveTarget(world, sq) : null;
  if (b === null || b.type === 'ditch') return;
  const time = world.time;
  const rng = world.rng;
  // Round 14 (surround): men standing round the building throw while their anchor still walks.
  const can = (sq.path.length === 0 || surrounding(sq)) && torchesNow(sq);
  let sappers = 0;
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (!so.alive) continue;
    const id = so.id;
    if (!can || so.foe !== -1 || isDown(so, time)) {
      clearMan(cs, id);
      continue;
    }
    const inRange = footprintDistance(b, so.pos.x, so.pos.z) <= TORCH.range;
    if (inRange) sappers++;
    if (cs.hackHit[id] === 1) {
      if (time < so.actionStart + TORCH.release - 1e-9) continue;
      cs.hackHit[id] = 0;
      // A duel, a flinch or a shot of his own cut the throw short: no torch.
      if (so.action === 'torch') throwTorch(world, sq, so, b);
      continue;
    }
    if (!inRange) {
      cs.hackT[id] = Number.NaN;
      continue;
    }
    let t = cs.hackT[id]!;
    if (t !== t) t = rng.range(TORCH.firstMin, TORCH.firstMax);
    t -= dt;
    if (t > 0 || (so.action !== 'none' && so.action !== 'torch' && time < so.actionStart + so.actionDur)) {
      cs.hackT[id] = t;
      continue;
    }
    so.action = 'torch';
    so.actionStart = time;
    so.actionDur = TORCH.clip;
    cs.hackHit[id] = 1;
    cs.hackT[id] = rng.range(TORCH.intervalMin, TORCH.intervalMax);
  }
  if (sappers > 0) sapPiece(world, sq, b, sappers, dt);
}

/** Round 16 (siege pass 2): `men` of squad `sq` sap piece `b` for `dt` seconds (SAP). */
function sapPiece(world: World, sq: Squad, b: Building, men: number, dt: number): void {
  if (!isPiece(b) || b.state === 'razed' || !hostile(world, sq.owner, b.owner)) return;
  // Sappers only need to open a passage, even on a long span. A full squad
  // working at the wall opens stone in about half a minute. Towers take longer.
  const breach = b.type === 'tower' ? 0.00065 : 0.00155;
  const rate = SAP[torchMaterial(b)] + b.maxIntegrity * breach;
  const s = stateOf(world);
  const acc = (s.sap.get(sq.id) ?? 0) + men * rate * dt;
  if (acc < SAP_STEP) {
    s.sap.set(sq.id, acc);
    return;
  }
  s.sap.set(sq.id, 0);
  structureAimPoint(b, sq.anchor.x, sq.anchor.z, aim);
  damageBuilding(world, b, acc, 'melee', aim.x, world.groundY(aim.x, aim.z) + 1, aim.z, sq.owner);
}

/** Height (m above its ground) a torch lands at on `b`: on the roof or wall top, low on a farm. */
function landHeight(b: Building): number {
  if (!BUILDINGS[b.type].solid && b.type !== 'gate') return 0.2;
  return Math.min(structureTop(b), 4) * 0.6;
}

/** The torch leaves the hand: aim at the nearest face, a little inside, with a small spread. */
function throwTorch(world: World, sq: Squad, so: Soldier, b: Building): void {
  const rng = world.rng;
  const sx = so.pos.x;
  const sz = so.pos.z;
  const sy = world.surfaceY(sx, sz) + (mounted(sq.type) ? LAUNCH_Y_MOUNTED : LAUNCH_Y_FOOT);
  structureAimPoint(b, sx, sz, aim);
  const tx = aim.x + gauss(rng) * TORCH.scatter;
  const tz = aim.z + gauss(rng) * TORCH.scatter;
  const ty = world.groundY(tx, tz) + landHeight(b);
  const d = len(tx - sx, tz - sz);
  const T = Math.max(0.35, Math.sqrt((2 * d * Math.tan(TORCH.angle)) / GRAVITY));
  const s = stateOf(world);
  const f = s.pool.pop() ?? { b, owner: 0, t: 0, T: 0, x: 0, y: 0, z: 0 };
  f.b = b;
  f.owner = sq.owner;
  f.t = 0;
  f.T = T;
  f.x = tx;
  f.y = ty;
  f.z = tz;
  s.flights.push(f);
  world.events.push(
    { kind: 'torchThrown', soldier: so.id, squad: sq.id, building: b.id, x: sx, y: sy, z: sz, tx, ty, tz, t: T },
    world.tick,
  );
}

// ---- The torch step: flights land, fires burn ----

/** After the siege step: land the torches due, then burn every fire on its TORCH.tick. */
export function stepTorches(world: World, dt: number): void {
  const s = states.get(world);
  if (s === undefined) return;
  const flights = s.flights;
  let w = 0;
  for (let i = 0; i < flights.length; i++) {
    const f = flights[i]!;
    f.t += dt;
    if (f.t < f.T - 1e-9) {
      flights[w++] = f;
      continue;
    }
    land(world, f);
    s.pool.push(f);
  }
  flights.length = w;
  if (s.burning.length === 0) {
    s.tickT = 0;
    return;
  }
  s.tickT += dt;
  if (s.tickT < TORCH.tick - 1e-9) return;
  const step = s.tickT;
  s.tickT = 0;
  burn(world, s, step);
}

/** A torch came down: on its building (still standing and an enemy's) it hurts it and adds fire. */
function land(world: World, f: TorchFlight): void {
  const b = f.b;
  if (b.state === 'razed' || b.type === 'ditch' || !hostile(world, f.owner, b.owner)) return;
  if (footprintDistance(b, f.x, f.z) > TORCH.landSlack) return;
  if (damageBuilding(world, b, torchDamage(b), 'torch', f.x, f.y, f.z, f.owner)) return;
  addFire(world, b, TORCH.fireAdd, f.owner);
}

/** Burn for `dt` seconds. Retire fires on razed, removed or friendly buildings. */
function burn(world: World, s: TorchState, dt: number): void {
  const list = s.burning;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const f = list[i]!;
    const b = f.b;
    let out = b.state === 'razed' || f.fire <= 0 || world.getBuilding(b.id) !== b || !hostile(world, f.by, b.owner);
    if (!out) {
      const dmg = f.fire * b.maxIntegrity * burnShare(b) * dt;
      const y = world.groundY(b.x, b.z) + landHeight(b);
      damageBuilding(world, b, dmg, 'fire', b.x, y, b.z, f.by);
      if (f.fire < TORCH.sustained || !canSustainFire(b)) f.fire -= TORCH.decay * dt;
      if (f.fire < 1e-9) {
        f.fire = 0;
        outAt.set(b, world.time);
      }
      out = b.state === 'razed' || f.fire <= 0;
    }
    if (out) {
      if (s.byId.get(b.id) === f) s.byId.delete(b.id);
      continue;
    }
    list[w++] = f;
  }
  list.length = w;
}
