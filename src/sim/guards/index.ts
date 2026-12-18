// Guard animals (play-test round 5, data/guards.ts): the buyGuards command puts a kennel by a walled
// city's Town Hall and keeps a pack of the nation's animals alive for free (one more every
// GUARDS.respawn seconds while below the pack size). The pack is the city's guard: it waits at its
// post by the kennel, sets on the enemy nearest it inside the leash (foot first) and comes back when
// the fight is over or runs off the leash. Player orders are clamped to the leash or dropped
// (takeGuards, called by World before squad orders apply). Guards have their own role ('guard'), so
// armies, the AI's forces, capture, torches and population all leave them out. A city that changes
// hands keeps its kennel for the new owner; the old pack dies with the city.

import { clamp } from '../../core/math';
import { GUARDS, KENNELS, type KennelDef } from '../../data/guards';
import { BUILDINGS } from '../../data/buildings';
import { ageDef } from '../../data/ages';
import { getUnitType } from '../../data/units';
import { hostile } from '../cities/sides';
import { orderAttack, releaseCombat } from '../combat';
import { killSoldier } from '../combat/damage';
import { combatStateOf, squadCombatOf } from '../combat/state';
import { lacking, notEnough, payCost, refuse, validPlayer } from '../forts/common';
import { hiddenFrom } from '../heroes/buffs';
import { orderMove, orderStop } from '../units/orders';
import type { City, Command, Squad } from '../types';
import type { World } from '../World';
import { atPeace } from '../peace';

/** A city's kennel and its pack. */
export interface Kennel {
  city: number;
  /** Who the pack belongs to now (the city's owner). */
  owner: number;
  /** Where the kennel stands, and the way its door faces (away from the Town Hall). */
  x: number;
  z: number;
  facing: number;
  /** Leash centre (the Town Hall) and radius (m). */
  cx: number;
  cz: number;
  leash: number;
  /** The pack's squad id, or -1 while it has none. */
  squad: number;
  /** Where the pack waits with nothing to fight (in front of the kennel unless the player moved it). */
  postX: number;
  postZ: number;
  /** Sim time the next animal comes, or -1 while the pack is full. */
  nextAt: number;
  /** Sim time of the next leash measure. */
  measureAt: number;
}

interface GuardState {
  kennels: Kennel[];
  thinkAt: number;
}

const states = new WeakMap<World, GuardState>();

function stateOf(world: World): GuardState {
  let st = states.get(world);
  if (st === undefined) {
    st = { kennels: [], thinkAt: 0 };
    states.set(world, st);
  }
  return st;
}

/** A guard animal squad. */
export const isGuard = (sq: Squad): boolean => sq.type.role === 'guard';

/** Every kennel of the world (render and UI read them). */
export function kennels(world: World): readonly Kennel[] {
  return stateOf(world).kennels;
}

/** Install the visible kennels in a guest's read-only world. */
export function setReplicaKennels(world: World, list: Kennel[]): void {
  stateOf(world).kennels = list;
}

/** The kennel of a city, or undefined. */
export function kennelOf(world: World, city: number): Kennel | undefined {
  const list = stateOf(world).kennels;
  for (let i = 0; i < list.length; i++) if (list[i]!.city === city) return list[i];
  return undefined;
}

/** The kennel a guard squad belongs to, or undefined. */
export function kennelOfSquad(world: World, squad: number): Kennel | undefined {
  const list = stateOf(world).kennels;
  for (let i = 0; i < list.length; i++) if (list[i]!.squad === squad) return list[i];
  return undefined;
}

/** The kennel and animals of a player's nation. */
export function kennelDef(world: World, player: number): KennelDef {
  return KENNELS[world.players[player]!.nation];
}

/** True when some wall ring of the city is finished: every wall, gate and tower of it stands. */
export function wallsFinished(world: World, cityId: number): boolean {
  const rings = new Map<number, boolean>();
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== cityId || b.fort === null || BUILDINGS[b.type].kind !== 'piece') continue;
    rings.set(b.fort.ring, (rings.get(b.fort.ring) ?? true) && b.state === 'done');
  }
  for (const done of rings.values()) if (done) return true;
  return false;
}

/** True when the city has any wall piece in any state. */
function hasWalls(world: World, cityId: number): boolean {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city === cityId && b.fort !== null && BUILDINGS[b.type].kind === 'piece') return true;
  }
  return false;
}

/**
 * The guard upgrade of a city for its owner: price and why it cannot be bought now (null when it
 * can), or null when the city has no walls at all (the button stays hidden).
 */
export function guardOffer(world: World, cityId: number): { cost: typeof GUARDS.cost; problem: string | null; bought: boolean } | null {
  const city = world.getCity(cityId);
  if (city === undefined || !hasWalls(world, cityId)) return null;
  const cost = GUARDS.cost;
  if (kennelOf(world, cityId) !== undefined) return { cost, problem: 'Already built', bought: true };
  return { cost, problem: problemOf(world, city), bought: false };
}

function problemOf(world: World, city: City): string | null {
  if (city.ruined) return 'The city is in ruins';
  const hall = world.getBuilding(city.townHall);
  if (hall === undefined || hall.state !== 'done') return 'Needs a finished Town Hall';
  const ps = world.player(city.owner);
  if (ps.age < GUARDS.minAge) return `Needs the ${ageDef(GUARDS.minAge).name}`;
  if (!wallsFinished(world, city.id)) return 'Needs finished walls';
  const r = lacking(ps, GUARDS.cost);
  return r === null ? null : notEnough(r);
}

/** The buyGuards command: pay, place the kennel and let the whole pack out at once. */
export function applyGuardCommand(world: World, cmd: Extract<Command, { kind: 'buyGuards' }>): void {
  const p = cmd.player;
  if (!validPlayer(world, p)) return;
  const city = world.getCity(cmd.city);
  if (city === undefined || city.owner !== p) {
    refuse(world, p, 'Not your city');
    return;
  }
  if (kennelOf(world, city.id) !== undefined) {
    refuse(world, p, 'Already built');
    return;
  }
  const why = hasWalls(world, city.id) ? problemOf(world, city) : 'Needs finished walls';
  if (why !== null) {
    refuse(world, p, why);
    return;
  }
  payCost(world.player(p), GUARDS.cost);
  const hall = world.getBuilding(city.townHall)!;
  const k: Kennel = {
    city: city.id,
    owner: p,
    x: 0,
    z: 0,
    facing: 0,
    cx: hall.x,
    cz: hall.z,
    leash: GUARDS.leash,
    squad: -1,
    postX: 0,
    postZ: 0,
    nextAt: -1,
    measureAt: -1,
  };
  placeKennel(world, k, hall.x, hall.z, Math.max(hall.w, hall.d) / 2, hall.rot);
  measure(world, k);
  stateOf(world).kennels.push(k);
  const type = getUnitType(kennelDef(world, p).unit);
  spawnPack(world, k, type.squadSize);
}

/**
 * The kennel's spot: GUARDS.kennelGap from the hall's edge, behind the hall first, then round it,
 * on open ground clear of the city's buildings. The post is a few meters out from its door.
 */
function placeKennel(world: World, k: Kennel, hx: number, hz: number, half: number, rot: number): void {
  const nav = world.map.nav;
  const d = half + GUARDS.kennelGap;
  const order = [4, 3, 5, 2, 6, 1, 7, 0];
  let best = -1;
  for (let i = 0; i < order.length && best < 0; i++) {
    const a = rot + (order[i]! * Math.PI) / 4;
    const x = hx + Math.sin(a) * d;
    const z = hz + Math.cos(a) * d;
    if (!nav.isWalkable(x, z) || !nav.isWalkable(x + Math.sin(a) * 4, z + Math.cos(a) * 4) || crowded(world, k.city, x, z)) continue;
    best = a;
  }
  const a = best < 0 ? rot + Math.PI : best;
  let x = hx + Math.sin(a) * d;
  let z = hz + Math.cos(a) * d;
  if (best < 0) {
    const out = { x, z };
    if (nav.nearestWalkableInto(x, z, 20, out)) {
      x = out.x;
      z = out.z;
    }
  }
  k.x = x;
  k.z = z;
  k.facing = a;
  k.postX = x + Math.sin(a) * 4;
  k.postZ = z + Math.cos(a) * 4;
}

/** True when a building of the city stands within 2 m of a kennel at (x, z). */
function crowded(world: World, cityId: number, x: number, z: number): boolean {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== cityId || b.state === 'razed') continue;
    const r = Math.max(b.w, b.d) / 2 + 2;
    if ((b.x - x) ** 2 + (b.z - z) ** 2 < r * r) return true;
  }
  return false;
}

/** The leash: GUARDS.leash, grown to reach GUARDS.wallReach past the city's farthest wall piece. */
function measure(world: World, k: Kennel): void {
  let far = 0;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== k.city || b.fort === null || BUILDINGS[b.type].kind !== 'piece') continue;
    const d = Math.hypot(b.x - k.cx, b.z - k.cz) + Math.max(b.w, b.d) / 2;
    if (d > far) far = d;
  }
  k.leash = clamp(far + GUARDS.wallReach, GUARDS.leash, GUARDS.leashMax);
  k.measureAt = world.time + GUARDS.measure;
}

/** `n` animals out of the kennel: a new pack squad, or more for the one there is. */
function spawnPack(world: World, k: Kennel, n: number): void {
  const typeId = kennelDef(world, k.owner).unit;
  const sq = k.squad >= 0 ? world.getSquad(k.squad) : undefined;
  if (sq === undefined || sq.destroyed) {
    const s = world.spawnSquad(k.owner, typeId, { x: k.postX, z: k.postZ }, k.facing, n);
    // The pack fights what reaches it; the guards step below decides every chase.
    s.stance = 'standGround';
    k.squad = s.id;
    return;
  }
  const sc = squadCombatOf(sq);
  for (let i = 0; i < n; i++) {
    const so = world.addSoldier(sq, k.x, k.z, k.facing);
    sc.alive++;
    world.events.push({ kind: 'reinforced', soldier: so.id, squad: sq.id, owner: sq.owner, x: k.x, z: k.z }, world.tick);
  }
  // Grow the per-soldier arrays now, so combat writes later this tick are not dropped.
  combatStateOf(world);
}

/** Living animals of a squad. */
function aliveOf(sq: Squad): number {
  let n = 0;
  for (let i = 0; i < sq.soldiers.length; i++) if (sq.soldiers[i]!.alive) n++;
  return n;
}

/** The pack dies with its city (captured, destroyed or ruined). */
function killPack(world: World, k: Kennel): void {
  const sq = k.squad >= 0 ? world.getSquad(k.squad) : undefined;
  k.squad = -1;
  if (sq === undefined || sq.destroyed) return;
  const cs = combatStateOf(world);
  for (let i = 0; i < sq.soldiers.length; i++) {
    const so = sq.soldiers[i]!;
    if (so.alive) killSoldier(world, cs, so, sq, null, 'attrition', so.pos.x, so.pos.z, 0);
  }
}

/** One sim tick: kennels follow their cities, packs refill, and on the think schedule they hunt or come home. */
export function stepGuards(world: World, dt: number): void {
  void dt;
  const st = stateOf(world);
  const list = st.kennels;
  if (list.length === 0) return;
  const think = world.time + 1e-9 >= st.thinkAt;
  if (think) st.thinkAt = world.time + GUARDS.think;
  for (let i = list.length - 1; i >= 0; i--) {
    const k = list[i]!;
    const city = world.getCity(k.city);
    if (city === undefined || city.ruined) {
      killPack(world, k);
      list.splice(i, 1);
      continue;
    }
    if (city.owner !== k.owner) {
      // A new owner keeps the kennel; the old pack dies and the new one comes in as the pack refills.
      killPack(world, k);
      k.owner = city.owner;
      k.postX = k.x + Math.sin(k.facing) * 4;
      k.postZ = k.z + Math.cos(k.facing) * 4;
      k.nextAt = world.time + GUARDS.respawn;
    }
    let sq = k.squad >= 0 ? world.getSquad(k.squad) : undefined;
    if (sq !== undefined && sq.destroyed) sq = undefined;
    if (sq === undefined) k.squad = -1;
    refill(world, k, sq);
    if (!think) continue;
    if (world.time >= k.measureAt) measure(world, k);
    if (sq !== undefined && !atPeace(world)) hunt(world, k, sq);
  }
}

/** One more animal every GUARDS.respawn seconds while the pack is below its size. */
function refill(world: World, k: Kennel, sq: Squad | undefined): void {
  const size = getUnitType(kennelDef(world, k.owner).unit).squadSize;
  const alive = sq !== undefined ? aliveOf(sq) : 0;
  if (alive >= size) {
    k.nextAt = -1;
    return;
  }
  if (k.nextAt < 0) {
    k.nextAt = world.time + GUARDS.respawn;
    return;
  }
  if (world.time + 1e-9 < k.nextAt) return;
  // The hall must stand for the kennel to breed: a broken or razed hall waits.
  const hall = world.getBuilding(world.getCity(k.city)!.townHall);
  if (hall === undefined || hall.state === 'razed') return;
  spawnPack(world, k, 1);
  k.nextAt = alive + 1 < size ? world.time + GUARDS.respawn : -1;
}

/** Distance of a squad's centre from the leash centre. */
function fromCentre(k: Kennel, sq: Squad): number {
  const sc = squadCombatOf(sq);
  return Math.hypot(sc.cx - k.cx, sc.cz - k.cz);
}

/** The pack's look: keep a fight on the leash, pick a new one, or walk home. */
function hunt(world: World, k: Kennel, sq: Squad): void {
  if (sq.garrison >= 0 || sq.retreating) return;
  const far = k.leash + GUARDS.slack;
  const out = Math.hypot(sq.anchor.x - k.cx, sq.anchor.z - k.cz) > far;
  if (sq.order.kind === 'attack') {
    const t = world.getSquad(sq.order.target);
    if (!out && t !== undefined && !t.destroyed && t.garrison < 0 && fromCentre(k, t) <= far) return;
    goHome(world, k, sq);
    return;
  }
  if (out) {
    goHome(world, k, sq);
    return;
  }
  const t = pickTarget(world, k, sq);
  if (t !== null) {
    orderAttack(world, [sq], t.id);
    return;
  }
  if (sq.order.kind === 'hold' && !sq.engaged && Math.hypot(sq.anchor.x - k.postX, sq.anchor.z - k.postZ) > GUARDS.homeSlack) goHome(world, k, sq);
}

/** The enemy squad nearest the pack whose centre is inside the leash, foot before mounted. */
function pickTarget(world: World, k: Kennel, sq: Squad): Squad | null {
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  const r2 = k.leash * k.leash;
  let best: Squad | null = null;
  let bestD = Infinity;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const t = squads[q]!;
    if (t.destroyed || t.garrison >= 0 || !hostile(world, sq.owner, t.owner) || hiddenFrom(t, sq.owner)) continue;
    const tc = squadCombatOf(t);
    if (tc.alive === 0 || (tc.cx - k.cx) ** 2 + (tc.cz - k.cz) ** 2 > r2) continue;
    let d = Math.hypot(tc.cx - ax, tc.cz - az);
    if (t.type.mount !== 'none') d += GUARDS.mountedPenalty;
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

/** Back to the post at a run, out of any fight. */
function goHome(world: World, k: Kennel, sq: Squad): void {
  releaseCombat(world, [sq]);
  orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: { x: k.postX, z: k.postZ }, facing: k.facing, frontage: null });
}

/** (x, z) pulled onto the kennel's leash circle when it lies outside. */
function clampToLeash(k: Kennel, x: number, z: number): { x: number; z: number } {
  const dx = x - k.cx;
  const dz = z - k.cz;
  const d = Math.hypot(dx, dz);
  const r = k.leash - 2;
  if (d <= r) return { x, z };
  return { x: k.cx + (dx / d) * r, z: k.cz + (dz / d) * r };
}

/**
 * World calls this for every squad order before it applies: guard squads leave `squads` and get
 * their own version of the order. A move (or attack move) is clamped to the leash and becomes the
 * pack's new post; a stop makes the spot it stops at the post; an attack on an enemy inside the
 * leash stands (the pack stays in `squads`), one outside is refused; formation changes stand; every
 * other order (stance, structures, walls) is dropped for guards.
 */
export function takeGuards(world: World, squads: Squad[], cmd: Command): void {
  let any = false;
  for (let i = 0; i < squads.length; i++) if (isGuard(squads[i]!)) any = true;
  if (!any) return;
  const guards: Squad[] = [];
  let w = 0;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (isGuard(sq)) guards.push(sq);
    else squads[w++] = sq;
  }
  squads.length = w;
  for (let i = 0; i < guards.length; i++) {
    const sq = guards[i]!;
    const k = kennelOfSquad(world, sq.id);
    // A pack with no kennel (a test or sandbox spawn) takes orders like any squad.
    if (k === undefined) {
      squads.push(sq);
      continue;
    }
    switch (cmd.kind) {
      case 'move':
      case 'attackMove': {
        if (!Number.isFinite(cmd.target.x) || !Number.isFinite(cmd.target.z)) break;
        const p = clampToLeash(k, cmd.target.x, cmd.target.z);
        k.postX = p.x;
        k.postZ = p.z;
        sq.manualAt = world.time;
        releaseCombat(world, [sq]);
        const facing = cmd.facing !== null && Number.isFinite(cmd.facing) ? cmd.facing : null;
        orderMove(world.map.nav, [sq], { kind: 'move', squadIds: [sq.id], target: p, facing, frontage: null });
        break;
      }
      case 'stop': {
        const p = clampToLeash(k, sq.anchor.x, sq.anchor.z);
        k.postX = p.x;
        k.postZ = p.z;
        sq.manualAt = world.time;
        releaseCombat(world, [sq]);
        orderStop(sq);
        break;
      }
      case 'setFormation':
        squads.push(sq);
        break;
      case 'attack': {
        const t = world.getSquad(cmd.target);
        if (t !== undefined && !t.destroyed && fromCentre(k, t) <= k.leash) squads.push(sq);
        else refuse(world, sq.owner, 'Guards stay by their city');
        break;
      }
      default:
        break;
    }
  }
}
