// Play-test round 16 (siege pass 2): cover and suppression at the walls. "They wait a lot, don't really
// take down walls properly": the foot now go up to the walls to work, so they need a way to live there.
//
// Mantlets: the army brain (armies/orders/assault.ts) gives the foot of a Conquer City order mantlets
// (big wheeled shields, free) while they approach, work at the walls and wait at the gate, outside the
// ring. A man of such a squad hit from the front (the side of the city) has MANTLET_COVER of the hit
// turned into a miss: much against arrows, bullets and sling stones, less against bolts, stones and
// round shot. The brain renews them every think (MANTLET_HOLD); they end once the squad is inside the
// ring or the order changes. Towers (structureFire.ts) and men (ranged.ts, the men on the walls) read
// them with the field work and wall cover (the larger counts).
//
// Suppression of towers: arrows and bullets that strike an enemy tower (structureHits.ts hitStructure)
// suppress it (TOWER_SUPPRESS per hit, at most 1, fading with TOWER_SUPPRESS_FADE): it shoots
// slower and less well (structureFire.ts: the volley period / (1 - TOWER_SLOW x s), the hit chance as a
// squad's suppression of TOWER_AIM x s). Archers of a Conquer City order shoot at towers that cover the
// way in on the brain's word (volleyTower: ranged.ts shoots the tower when the squad has no attack order).
//
// State: per world, by squad and building id, not saved (saves replay the commands) and rebuilt the same
// on a replay. The tower suppression is part of the sim (it changes tower fire): save/hash.ts hashes it.
// Deterministic: no random numbers here. No allocation per shot.

import type { ProjectileKind } from '../../data/weapons';
import type { Building, Squad } from '../types';
import type { World } from '../World';

/** Share of hits from the front turned into misses behind mantlets, by projectile. */
export const MANTLET_COVER: Readonly<Record<ProjectileKind, number>> = {
  arrow: 0.85,
  bullet: 0.8,
  sling: 0.85,
  bolt: 0.5,
  stone: 0.3,
  roundshot: 0.3,
  firepot: 0.3,
};
/** Mantlets given by a think last this long (s): the brain renews them while the squad is at the walls. */
export const MANTLET_HOLD = 3;
/** Suppression a tower takes per arrow, sling stone or bullet that strikes it. */
export const TOWER_SUPPRESS: Readonly<Partial<Record<ProjectileKind, number>>> = { arrow: 0.03, sling: 0.03, bullet: 0.06 };
/**
 * Round 16b (siege3): tower suppression fades by this time constant (s): each second it loses 1 / TOWER_SUPPRESS_FADE
 * of what is left (half gone in about 8 s), and under TOWER_SUPPRESS_MIN it is none. It was a flat 0.1 a second:
 * then one or two squads of bows held a tower at 0 and three at 0.9. Now the level follows the weight of fire:
 * about 0.2 to 0.3 for one squad, 0.5 or more for two, near full for three (siegeCover.test.ts).
 */
export const TOWER_SUPPRESS_FADE = 11;
export const TOWER_SUPPRESS_MIN = 0.02;
/** At full suppression a tower's volley period is 1 / (1 - TOWER_SLOW) as long. */
export const TOWER_SLOW = 0.3;
/** At full suppression a tower's shots take TOWER_AIM x 0.5 off their hit chance (tables.ts reads squad suppression at 0.5). */
export const TOWER_AIM = 0.6;
/** Engine shots (round shot, stones, bolts, fire pots) do this many times their damage to towers (structureHits.ts). */
export const TOWER_ENGINE = 4;
/** A volley order at a tower (volleyTower) lasts this long (s) unless renewed. */
const VOLLEY_HOLD = 3;

interface Mantlet {
  until: number;
  /** The point the squad faces (the city): shots from that side are covered. */
  x: number;
  z: number;
  /** Share of MANTLET_COVER they give (1; the lighter Walking Walls of the Kievan Rus less, round 17). */
  share: number;
}

interface Suppress {
  s: number;
  at: number;
}

interface Volley {
  b: Building;
  until: number;
}

interface Help {
  helper: Squad;
  engine: Squad;
  until: number;
}

interface CoverState {
  mantlets: Map<number, Mantlet>;
  towers: Map<number, Suppress>;
  volleys: Map<number, Volley>;
  /** Round 16b (siege3): armies making ladders (army id to the time the word runs out). */
  ladders: Map<number, number>;
  /** Round 16b (siege3): battery work: by helper squad id; the engines helped this tick; men at work by engine id (scratch). */
  helpers: Map<number, Help>;
  helped: Set<number>;
  count: Map<number, number>;
}

const states = new WeakMap<World, CoverState>();


function stateOf(world: World): CoverState {
  let s = states.get(world);
  if (s === undefined) {
    s = { mantlets: new Map(), towers: new Map(), volleys: new Map(), ladders: new Map(), helpers: new Map(), helped: new Set(), count: new Map() };
    states.set(world, s);
  }
  return s;
}

/** Install visible tower suppression without replaying projectile hits. */
export function setReplicaSuppression(world: World, rows: [number, number][]): void {
  const towers = stateOf(world).towers;
  towers.clear();
  for (const [id, s] of rows) towers.set(id, { s, at: world.time });
}

// ---- Mantlets ----

/** Give squad `sq` mantlets facing (x, z) for MANTLET_HOLD seconds (the brain renews them). */
export function setMantlets(world: World, sq: Squad, x: number, z: number, share = 1): void {
  const map = stateOf(world).mantlets;
  const m = map.get(sq.id);
  if (m === undefined) map.set(sq.id, { until: world.time + MANTLET_HOLD, x, z, share });
  else {
    m.until = world.time + MANTLET_HOLD;
    m.x = x;
    m.z = z;
    m.share = share;
  }
}

/** Take squad `sq`'s mantlets away now (it went in through the breach). */
export function dropMantlets(world: World, sq: Squad): void {
  states.get(world)?.mantlets.delete(sq.id);
}

/** True while squad `sq` has mantlets. Pure read (UI, tests). */
export function hasMantlets(world: World, sq: Squad): boolean {
  const m = states.get(world)?.mantlets.get(sq.id);
  return m !== undefined && world.time <= m.until;
}

/** Round 16 (siegelook): the point squad `sq`'s mantlets face (the city) into `out`; false when it has none. Pure read (render). */
export function mantletFacing(world: World, sq: Squad, out: { x: number; z: number }): boolean {
  const m = states.get(world)?.mantlets.get(sq.id);
  if (m === undefined || world.time > m.until) return false;
  out.x = m.x;
  out.z = m.z;
  return true;
}

/**
 * Cover squad `sq`'s mantlets give against a shot of `kind` from (fromX, fromZ): MANTLET_COVER when the
 * shot comes from the side the squad faces (within 90 degrees of the way to its point), else 0.
 */
export function mantletCover(world: World, sq: Squad, fromX: number, fromZ: number, kind: ProjectileKind): number {
  const m = states.get(world)?.mantlets.get(sq.id);
  if (m === undefined || world.time > m.until) return 0;
  const ax = sq.anchor.x;
  const az = sq.anchor.z;
  if ((fromX - ax) * (m.x - ax) + (fromZ - az) * (m.z - az) <= 0) return 0;
  return MANTLET_COVER[kind] * m.share;
}

// ---- Tower suppression ----

/** A tower's suppression now, 0 to 1. Pure read. */
export function towerSuppression(world: World, b: Building): number {
  const t = states.get(world)?.towers.get(b.id);
  if (t === undefined) return 0;
  const s = t.s * Math.exp(-(world.time - t.at) / TOWER_SUPPRESS_FADE);
  return s < TOWER_SUPPRESS_MIN ? 0 : s;
}

/** A shot of `kind` struck tower `b`: add its suppression (structureHits.ts hitStructure). */
export function suppressTower(world: World, b: Building, kind: ProjectileKind): void {
  const add = TOWER_SUPPRESS[kind];
  if (add === undefined || b.type !== 'tower') return;
  const map = stateOf(world).towers;
  const now = towerSuppression(world, b);
  const t = map.get(b.id);
  const s = Math.min(1, now + add);
  if (t === undefined) map.set(b.id, { s, at: world.time });
  else {
    t.s = s;
    t.at = world.time;
  }
}

// ---- Volleys at towers ----

/** Squad `sq` (bows, slings) shoots at tower `b` for VOLLEY_HOLD seconds while it has no attack order (the brain renews it). */
export function volleyAt(world: World, sq: Squad, b: Building): void {
  const map = stateOf(world).volleys;
  const v = map.get(sq.id);
  if (v === undefined) map.set(sq.id, { b, until: world.time + VOLLEY_HOLD });
  else {
    v.b = b;
    v.until = world.time + VOLLEY_HOLD;
  }
}

/** Stop squad `sq`'s volley at a tower. */
export function stopVolley(world: World, sq: Squad): void {
  states.get(world)?.volleys.delete(sq.id);
}

/** The tower squad `sq` shoots at on the brain's word now, or null (ranged.ts). */
export function volleyTower(world: World, sq: Squad): Building | null {
  const v = states.get(world)?.volleys.get(sq.id);
  if (v === undefined || world.time > v.until || v.b.state === 'razed' || sq.order.kind === 'attack') return null;
  return v.b;
}

// ---- Ladder making (round 16b, siege3) ----

/** A ladder-making word of the army brain lasts this long (s) unless renewed. */
const LADDER_HOLD = 3;

/** The army brain says army `army` is making its ladders now (assault.ts, MAKE_LADDERS); renewed every think. */
export function setLadderMaking(world: World, army: number): void {
  stateOf(world).ladders.set(army, world.time + LADDER_HOLD);
}

/** True while army `army` is making ladders for its attack on the walls. Pure read (render, audio, UI, tests). */
export function makingLadders(world: World, army: number): boolean {
  const until = states.get(world)?.ladders.get(army);
  return until !== undefined && world.time <= until;
}

// ---- Battery work (round 16b, siege3) ----
//
// The foot the siege has no safe work for at the walls serve the engines: a squad the army brain posts by an
// engine that shoots walls (helpEngine, renewed every think) hauls stones and shot, digs its platform and
// stands guard by it. While at least HELP_MEN of its men stand within HELP_REACH of the piece and are free,
// the engine sets up in HELP_SETUP of its time and loads in HELP_RELOAD of it (artillery.ts reads engineHelp).
// The helpers play the work clip. Not saved, not hashed: the brain gives the same words on a replay.

/** A battery word of the army brain lasts this long (s) unless renewed. */
const HELP_HOLD = 3;
/** Helpers count within this of the piece (m), and at least this many of them free to work. */
export const HELP_REACH = 14;
export const HELP_MEN = 4;
/** A helped engine's set-up time and reload are these shares of the plain ones. */
export const HELP_SETUP = 0.5;
export const HELP_RELOAD = 0.75;
/** A helper's work stroke lasts this long (s). */
const HELP_TICK = 1.6;

/** Squad `helper` serves engine squad `engine` for HELP_HOLD seconds (the brain renews it). */
export function helpEngine(world: World, helper: Squad, engine: Squad): void {
  const map = stateOf(world).helpers;
  const h = map.get(helper.id);
  if (h === undefined) map.set(helper.id, { helper, engine, until: world.time + HELP_HOLD });
  else {
    h.helper = helper;
    h.engine = engine;
    h.until = world.time + HELP_HOLD;
  }
}

/** The engine squad `sq` serves now on the brain's word (its id), or -1. Pure read (render, UI, tests). */
export function batteryOf(world: World, sq: Squad): number {
  const h = states.get(world)?.helpers.get(sq.id);
  return h === undefined || world.time > h.until || h.engine.destroyed ? -1 : h.engine.id;
}

/** True while engine `engine` has helpers at work by it (stepBattery counts them once a tick). */
export function engineHelp(world: World, engine: Squad): boolean {
  return states.get(world)?.helped.has(engine.id) === true;
}

/**
 * Once a tick (siege.ts stepSiege): the helpers of every engine (helpEngine) that stand by it, free and still,
 * work (the 'work' clip), and an engine with HELP_MEN of them is helped this tick: its set-up runs faster here
 * (the rest of 1 / HELP_SETUP; units/movement.ts runs the plain timer), its reload in artillery.ts.
 */
export function stepBattery(world: World, dt: number): void {
  const s = states.get(world);
  if (s === undefined || s.helpers.size === 0) {
    s?.helped.clear();
    return;
  }
  const time = world.time;
  s.helped.clear();
  s.count.clear();
  for (const [id, h] of s.helpers) {
    const sq = h.helper;
    const g = h.engine.gun;
    if (time > h.until || sq.destroyed || h.engine.destroyed || g === null) {
      s.helpers.delete(id);
      continue;
    }
    if (sq.engaged || sq.retreating || sq.path.length > 0 || sq.order.kind === 'attack') continue;
    let men = 0;
    for (let i = 0; i < sq.soldiers.length; i++) {
      const so = sq.soldiers[i]!;
      if (!so.alive || so.foe !== -1) continue;
      const dx = so.pos.x - g.pos.x;
      const dz = so.pos.z - g.pos.z;
      if (dx * dx + dz * dz > HELP_REACH * HELP_REACH) continue;
      if (so.action !== 'none' && so.action !== 'work' && time < so.actionStart + so.actionDur) continue;
      men++;
      if (so.action !== 'work' || time >= so.actionStart + so.actionDur) {
        so.action = 'work';
        so.actionStart = time;
        so.actionDur = HELP_TICK;
      }
    }
    if (men > 0) s.count.set(h.engine.id, (s.count.get(h.engine.id) ?? 0) + men);
  }
  for (const [id, men] of s.count) {
    if (men < HELP_MEN) continue;
    s.helped.add(id);
    const e = world.getSquad(id);
    const g = e?.gun;
    if (e === undefined || g === undefined || g === null || g.deployed || e.path.length > 0 || e.order.kind === 'move') continue;
    if (g.setupLeft > 0) g.setupLeft = Math.max(0, g.setupLeft - dt * (1 / HELP_SETUP - 1));
  }
}
