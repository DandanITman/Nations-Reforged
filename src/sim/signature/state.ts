// Signature building state (play-test round 10b, sim/signature): who has one, the power cooldowns and
// what runs now, and the passive bonuses read where they happen (combat, economy). A leaf of the sim: it
// imports data and types only, so combat and economy can read it without an import cycle. The step and
// the commands are in ./index.ts.

import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { nationKit, type NationId } from '../../data/nations';
import { SIGNATURE, SIGNATURES, signatureOfType, type SignatureDef } from '../../data/signatures';
import type { UnitTypeDef } from '../../data/units';
import type { Building, Squad } from '../types';
import type { World } from '../World';

/** What one player's signature does now. */
export interface PlayerSig {
  /** The player's nation. */
  nation: NationId;
  /** A finished signature building of the player's own nation stands (refreshed once a second). */
  has: boolean;
  /** Its id (the first found), or -1. */
  building: number;
  /** City of each standing Royal Keep (England), for its integrity and repair bonus. */
  keepCities: number[];
  /** Sim time the power can be cast again. */
  readyAt: number;
  /** Sim time of the last cast, and when its effect ends (castAt when it acts at once). */
  castAt: number;
  until: number;
  /** Egypt: the doubled food cap is in the caps now. */
  capOn: boolean;
}

/** A Swift Relay under way: the squads it sped up and when it ends. */
export interface Relay {
  owner: number;
  squads: number[];
  until: number;
}

export interface SigState {
  players: PlayerSig[];
  /** Sim time of the next has-check, speed check and army reveal. */
  checkAt: number;
  speedAt: number;
  revealAt: number;
  /** Beacon Fires: sim time each lit tower or fort catches (by building id), cleared when they go out. */
  beacons: Map<number, number>;
  relays: Relay[];
}

const states = new WeakMap<World, SigState>();

export function stateOf(world: World): SigState {
  let st = states.get(world);
  if (st === undefined) {
    st = {
      players: world.players.map((p) => ({
        nation: nationKit(p.nation),
        has: false,
        building: -1,
        keepCities: [],
        readyAt: 0,
        castAt: -Infinity,
        until: -Infinity,
        capOn: false,
      })),
      checkAt: 0,
      speedAt: 0,
      revealAt: 0,
      beacons: new Map(),
      relays: [],
    };
    states.set(world, st);
  }
  return st;
}

/** The player's record without making the state (undefined before any signature step). */
export const peek = (world: World, player: number): PlayerSig | undefined => states.get(world)?.players[player];

/** The signature a nation builds. */
export const signatureFor = (nation: NationId): SignatureDef => SIGNATURES[nation];

/** True when `type` is a signature building type. */
export const isSignatureType = (type: BuildingTypeId): boolean => signatureOfType(type) !== undefined;

/** True when the player has a finished signature building of its own nation now. Pure read. */
export function hasSignature(world: World, player: number): boolean {
  return peek(world, player)?.has === true;
}

/** Sim time the player's power is ready again (0 when never cast). */
export function powerReadyAt(world: World, player: number): number {
  return peek(world, player)?.readyAt ?? 0;
}

/** Seconds until the player's power is ready (0 = now). */
export function powerCooldown(world: World, player: number): number {
  return Math.max(0, powerReadyAt(world, player) - world.time);
}

/** Sim time the player last cast its power (-Infinity: never). */
export function powerCastAt(world: World, player: number): number {
  return peek(world, player)?.castAt ?? -Infinity;
}

/** Sim time the player's running power ends (-Infinity, or a past time, when none runs). */
export function powerUntil(world: World, player: number): number {
  return peek(world, player)?.until ?? -Infinity;
}

/** True while the player's power with a duration runs. */
export function powerActive(world: World, player: number): boolean {
  const p = peek(world, player);
  return p !== undefined && world.time < p.until;
}

/** True while `player`'s Beacon Fires burn. */
export function beaconLit(world: World, player: number): boolean {
  const p = peek(world, player);
  return p !== undefined && p.nation === 'england' && world.time < p.until;
}

/** Sim time the beacon on tower or fort `b` catches in the running Beacon Fires, or Infinity when it is not lit. */
export function beaconLightAt(world: World, b: Building): number {
  if (!beaconLit(world, b.owner)) return Infinity;
  return states.get(world)!.beacons.get(b.id) ?? Infinity;
}

/**
 * Shot rate multiplier of a shooting structure: SIGNATURE.keep.beaconRate while its beacon burns, else 1.
 * Cheap: one array read for every player without a running Beacon Fires.
 */
export function beaconRate(world: World, b: Building): number {
  const p = peek(world, b.owner);
  if (p === undefined || !(world.time < p.until) || p.nation !== 'england') return 1;
  const at = states.get(world)!.beacons.get(b.id);
  return at !== undefined && world.time >= at ? SIGNATURE.keep.beaconRate : 1;
}

/** True while `player`'s Swift Relay runs. */
export function relayOn(world: World, player: number): boolean {
  const p = peek(world, player);
  return p !== undefined && p.nation === 'japan' && world.time < p.until;
}

/** True while `player`'s Nile Inundation runs. */
export function inundationOn(world: World, player: number): boolean {
  const p = peek(world, player);
  return p !== undefined && p.nation === 'egypt' && world.time < p.until;
}

const nearWater = new WeakMap<Building, boolean>();

/** True when farm `b` lies within SIGNATURE.stables.waterReach of river or lake water (cached per building). */
export function farmNearWater(world: World, b: Building): boolean {
  let v = nearWater.get(b);
  if (v === undefined) {
    v = b.type === 'farm' && waterWithin(world, b.x, b.z, SIGNATURE.stables.waterReach + Math.max(b.w, b.d) * 0.5);
    nearWater.set(b, v);
  }
  return v;
}

/** True when a height-grid vertex under the water level lies within `r` of (x, z). */
function waterWithin(world: World, x: number, z: number, r: number): boolean {
  const map = world.map;
  const res = map.heightRes;
  const h = map.heights;
  const sea = map.waterLevel;
  const ix0 = Math.max(0, Math.floor((x - r) / res));
  const ix1 = Math.min(map.hw - 1, Math.ceil((x + r) / res));
  const iz0 = Math.max(0, Math.floor((z - r) / res));
  const iz1 = Math.min(map.hd - 1, Math.ceil((z + r) / res));
  const r2 = r * r;
  for (let iz = iz0; iz <= iz1; iz++) {
    const dz = iz * res - z;
    for (let ix = ix0; ix <= ix1; ix++) {
      const dx = ix * res - x;
      if (dx * dx + dz * dz <= r2 && h[iz * map.hw + ix]! < sea) return true;
    }
  }
  return false;
}

// ---- Passives, read where they happen ----

const DEFENCE: ReadonlySet<BuildingTypeId> = new Set<BuildingTypeId>(['tower', 'gate', 'wall', 'watch_fort', 'border_fort', 'supply_fort', 'siege_fort', 'river_fort']);

/** True when `b` is an own tower, gate, wall or fort of a city with the owner's Royal Keep. */
function keepGuards(world: World, b: Building): boolean {
  const p = peek(world, b.owner);
  if (p === undefined || p.keepCities.length === 0 || !DEFENCE.has(b.type)) return false;
  const city = BUILDINGS[b.type].kind === 'fort' ? world.territory.cityAt(b.x, b.z) : b.city;
  return p.keepCities.includes(city);
}

/** Integrity multiplier the Royal Keep gives `b` (1 for most buildings). */
export function keepIntegrityMul(world: World, b: Building): number {
  return keepGuards(world, b) ? SIGNATURE.keep.integrity : 1;
}

/** Repair speed multiplier the Royal Keep gives `b` (1 for most buildings). */
export function keepRepairMul(world: World, b: Building): number {
  return keepGuards(world, b) ? SIGNATURE.keep.repair : 1;
}

const FOOT_LINES = new Set(['spear', 'shock', 'archers', 'gunpowder']);

/** Roman infantry: military foot of the four foot lines. */
export const isInfantry = (t: UnitTypeDef): boolean => t.role === 'military' && t.mount === 'none' && t.gun === null && FOOT_LINES.has(t.line);

/** Melee skill points the Castra gives `owner`'s unit type `t` everywhere (0 for most). */
export function castraSkill(world: World, owner: number, t: UnitTypeDef): number {
  const p = peek(world, owner);
  return p !== undefined && p.has && p.nation === 'rome' && isInfantry(t) ? SIGNATURE.castra.skill : 0;
}

/** Share of kills and wounds squad `sq` shrugs off from the Castra: Roman infantry in own territory (0 for most). */
export function castraSpare(world: World, sq: Squad): number {
  const p = peek(world, sq.owner);
  if (p === undefined || !p.has || p.nation !== 'rome' || !isInfantry(sq.type)) return 0;
  return world.territory.ownerAt(sq.anchor.x, sq.anchor.z) === sq.owner ? SIGNATURE.castra.homeSpare : 0;
}

/** True when `t` rides a chariot. */
const chariot = (t: UnitTypeDef): boolean => t.mount === 'chariot';

/** Train time multiplier from the owner's signature for unit type `t` (Egypt's chariots; 1 for most). */
export function signatureTrainMul(world: World, owner: number, t: UnitTypeDef): number {
  const p = peek(world, owner);
  return p !== undefined && p.has && p.nation === 'egypt' && chariot(t) ? SIGNATURE.stables.chariotTrain : 1;
}

/** Cost multiplier from the owner's signature for unit type `t` (Egypt's chariots; 1 for most). */
export function signatureCostMul(world: World, owner: number, t: UnitTypeDef): number {
  const p = peek(world, owner);
  return p !== undefined && p.has && p.nation === 'egypt' && chariot(t) ? SIGNATURE.stables.chariotCost : 1;
}

/** Train time multiplier of building `b` itself (the Castra trains foot faster; 1 for most). */
export function buildingTrainMul(b: Building, t: UnitTypeDef): number {
  if (b.practice==='sanctuary' && t.id==='kh_elite') return .75;
  if (b.practice==='stud' && t.nation==='mongols' && t.mount==='horse') return .8;
  return b.type === 'castra' && FOOT_LINES.has(t.line) ? SIGNATURE.castra.train : 1;
}

/** Gather cap multiplier for `player` (the Royal Stables), and its food cap on top (Nile Inundation). */
export function signatureCapMul(world: World, player: number): number {
  const p = peek(world, player);
  return p !== undefined && p.has && p.nation === 'egypt' ? SIGNATURE.stables.caps : 1;
}
export function signatureFoodCapMul(world: World, player: number): number {
  return inundationOn(world, player) ? SIGNATURE.stables.foodCap : 1;
}

/** Food multiplier of farm `b` (Nile Inundation on a farm near water; 1 otherwise). Hot: one array read when off. */
export function inundationFoodMul(world: World, owner: number, b: Building): number {
  const p = peek(world, owner);
  if (p === undefined || !(world.time < p.until) || p.nation !== 'egypt' || b.type !== 'farm') return 1;
  return world.players[owner]?.nation !== 'egypt' || farmNearWater(world, b) ? SIGNATURE.stables.farmFood : 1;
}

// ---- Japan: the faster types ----

const fastTypes = new WeakMap<UnitTypeDef, UnitTypeDef>();
export const slowOf = new WeakMap<UnitTypeDef, UnitTypeDef>();

/** The faster copy of type `t` (walk and run; a charge keeps its pace). */
export function fastOf(t: UnitTypeDef): UnitTypeDef {
  let f = fastTypes.get(t);
  if (f === undefined) {
    const k = SIGNATURE.relay.speed;
    f = { ...t, walkSpeed: t.walkSpeed * k, runSpeed: t.runSpeed * k };
    fastTypes.set(t, f);
    slowOf.set(f, t);
  }
  return f;
}

/** True when the squad's type is a relay copy. */
export const isRelayFast = (sq: Squad): boolean => slowOf.has(sq.type);
