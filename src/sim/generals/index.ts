// Generals (docs/TECH.md section 24.3, GDD 10.2 and 9.10): the aura, skills with cooldowns, the
// general's death and promotion to an army's general. Combat reads the aura and Inspire from ./buffs
// (a led squad fights better and aims better). The army brain casts skills through castSkill when its
// auto-cast toggles say so.

import { GENERAL_AURA, GENERAL_SKILLS, type GeneralSkill } from '../../data/armies';
import { leadsArmies } from '../../data/units';
import type { Army, Command, Soldier, Squad } from '../types';
import type { World } from '../World';
import { atPeace, PEACE_REASON } from '../peace';
import { campOf, campProblem, pitchCamp, stepCamps, strikeCamp } from '../camps';
import { buffOf } from './buffs';
import { nationFx } from '../nations/common';
import { signalVolley } from '../nations/nagashino';
import { stepFollow } from './follow';

export { emboldened, inAura, inspired } from './buffs';
export { takeGenerals } from './follow';

/** Forced March: walk and run speed multiplier while it lasts. */
export const FORCED_MARCH_SPEED = 1.2;
/** Fatigue every soldier of a forced march takes when it ends (GDD 10.2: "then tires"). */
export const FORCED_MARCH_FATIGUE = 0.35;

/** The skills in a fixed order (index into the per-general cooldown array). */
export const SKILL_ORDER: readonly GeneralSkill[] = ['rally', 'inspire', 'forcedMarch', 'siegeCamp', 'nagashino'];
const SKILL_INDEX: Record<GeneralSkill, number> = { rally: 0, inspire: 1, forcedMarch: 2, siegeCamp: 3, nagashino: 4 };

/** A general leading an army, as last seen by the generals step. */
interface Leader {
  army: number;
  owner: number;
  x: number;
  z: number;
  /** Tick it was last seen leading. */
  tick: number;
  /** A hero leading (play-test round 10): his fall is reported by heroFell, not generalDied. */
  hero: boolean;
}

/** A Forced March under way: the squads it sped up and when it ends. */
interface March {
  squads: number[];
  until: number;
}

interface GeneralsState {
  /** Sim time each general's skills are ready again (by SKILL_ORDER), by squad id. */
  ready: Map<number, Float64Array>;
  /** Generals leading an army, by squad id, and their ids in a stable order. */
  leaders: Map<number, Leader>;
  leaderIds: number[];
  marches: March[];
}

const states = new WeakMap<World, GeneralsState>();

function stateOf(world: World): GeneralsState {
  let st = states.get(world);
  if (st === undefined) {
    st = { ready: new Map(), leaders: new Map(), leaderIds: [], marches: [] };
    states.set(world, st);
  }
  return st;
}

/** Per-general cooldowns used by a remote player's army panel. */
export function generalTimers(world: World): Map<number, Float64Array> {
  return stateOf(world).ready;
}

/** A general: one mounted officer with a standard (`special: 'general'`), or a hero, who leads like one (play-test round 10). */
export const isGeneral = (sq: Squad): boolean => leadsArmies(sq.type);

/** First living soldier, or undefined. */
function leadOf(sq: Squad): Soldier | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/** The army `id` is the general of, or undefined. */
function armyLedBy(world: World, id: number): Army | undefined {
  const armies = world.armies;
  for (let i = 0; i < armies.length; i++) if (armies[i]!.general === id) return armies[i];
  return undefined;
}

/** The army a general belongs to (the one it leads, or the one it serves in), or undefined. */
export function generalArmy(world: World, g: Squad): Army | undefined {
  if (g.army >= 0) {
    const a = world.getArmy(g.army);
    if (a !== undefined && (a.general === g.id || a.squads.includes(g.id))) return a;
  }
  return armyLedBy(world, g.id);
}

/** One sim tick of generals: deaths and death shock, promotion, auras, Forced March timers and siege camps. */
export function stepGenerals(world: World, dt: number): void {
  void dt;
  const st = stateOf(world);
  const tick = world.tick;

  // Generals killed this tick (destroyed squads leave world.squads at the end of the tick).
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    if (sq.destroyed && isGeneral(sq)) generalFell(world, st, sq.id, sq);
  }

  const armies = world.armies;
  for (let i = 0; i < armies.length; i++) {
    const army = armies[i]!;
    if (army.general !== -1) {
      const g = world.getSquad(army.general);
      if (g === undefined || g.destroyed) generalFell(world, st, army.general, g);
      else if (g.owner !== army.owner || !isGeneral(g)) army.general = -1;
    }
    if (army.general === -1) promote(world, army);
    if (army.general === -1) continue;
    const g = world.getSquad(army.general)!;
    const lead = leadOf(g);
    if (lead === undefined) continue;
    note(st, g, army, lead.pos.x, lead.pos.z, tick);
    aura(world, army, g, lead.pos.x, lead.pos.z, tick);
  }

  // Leaders not seen this tick: gone from the world (died where the step above could not see it), or
  // no longer leading (left the army, the army was disbanded).
  const ids = st.leaderIds;
  for (let i = ids.length - 1; i >= 0; i--) {
    const id = ids[i]!;
    const l = st.leaders.get(id)!;
    if (l.tick === tick) continue;
    const g = world.getSquad(id);
    if (g === undefined || g.destroyed) generalFell(world, st, id, g);
    else dropLeader(st, id);
  }

  // Generals following a hand-ordered attack from behind (follow.ts).
  stepFollow(world);

  // Forced marches that ran out: back to normal speed, and the men are tired.
  const marches = st.marches;
  for (let i = marches.length - 1; i >= 0; i--) {
    const m = marches[i]!;
    if (world.time < m.until) continue;
    for (let k = 0; k < m.squads.length; k++) {
      const s = world.getSquad(m.squads[k]!);
      if (s === undefined || s.destroyed) continue;
      // Back to normal speed, unless something else (a relic carrier's pace) set it since.
      if (s.speedMult === FORCED_MARCH_SPEED) s.speedMult = 1;
      for (let j = 0; j < s.soldiers.length; j++) {
        const so = s.soldiers[j]!;
        if (so.alive) so.fatigue = Math.min(1, so.fatigue + FORCED_MARCH_FATIGUE);
      }
    }
    marches[i] = marches[marches.length - 1]!;
    marches.length--;
  }

  // Siege camps going up, packing up when their general left or fell (sim/camps).
  stepCamps(world, dt);
}

/** Remember that `g` leads `army` this tick, at (x, z). */
function note(st: GeneralsState, g: Squad, army: Army, x: number, z: number, tick: number): void {
  const id = g.id;
  let l = st.leaders.get(id);
  if (l === undefined) {
    l = { army: army.id, owner: army.owner, x, z, tick, hero: g.type.special === 'hero' };
    st.leaders.set(id, l);
    st.leaderIds.push(id);
  }
  l.army = army.id;
  l.owner = army.owner;
  l.x = x;
  l.z = z;
  l.tick = tick;
}

function dropLeader(st: GeneralsState, id: number): void {
  if (!st.leaders.delete(id)) return;
  const ids = st.leaderIds;
  const i = ids.indexOf(id);
  if (i >= 0) {
    ids[i] = ids[ids.length - 1]!;
    ids.length--;
  }
}

/** An army without a general takes the first living general among its squads (one per army). */
function promote(world: World, army: Army): void {
  const ids = army.squads;
  for (let i = 0; i < ids.length; i++) {
    const s = world.getSquad(ids[i]!);
    if (s === undefined || s.destroyed || s.owner !== army.owner || !isGeneral(s)) continue;
    army.general = s.id;
    return;
  }
}

/** Mark the army's squads within the aura radius of the general at (gx, gz). */
function aura(world: World, army: Army, g: Squad, gx: number, gz: number, tick: number): void {
  if (g.garrison >= 0) return;
  const r2 = GENERAL_AURA.radius * GENERAL_AURA.radius;
  buffOf(g).auraTick = tick;
  const ids = army.squads;
  for (let i = 0; i < ids.length; i++) {
    const s = world.getSquad(ids[i]!);
    if (s === undefined || s.destroyed || s === g || s.garrison >= 0) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz <= r2) buffOf(s).auraTick = tick;
  }
}

/**
 * A general died (GDD 9.10): the army has no general any more (its squads lose the aura and the
 * skills), and `generalDied` reports it (army -1 when it led none).
 */
function generalFell(world: World, st: GeneralsState, id: number, g: Squad | undefined): void {
  const l = st.leaders.get(id);
  let army: Army | undefined = armyLedBy(world, id);
  if (army === undefined && l !== undefined) army = world.getArmy(l.army);
  if (l === undefined && army === undefined && g === undefined) return;
  dropLeader(st, id);
  st.ready.delete(id);
  const owner = g?.owner ?? l?.owner ?? army?.owner ?? -1;
  let x = 0;
  let z = 0;
  if (g !== undefined) {
    // Where he fell: the last soldier of a destroyed squad keeps his position.
    const so = g.soldiers[0];
    x = so !== undefined ? so.pos.x : g.anchor.x;
    z = so !== undefined ? so.pos.z : g.anchor.z;
  } else if (l !== undefined) {
    x = l.x;
    z = l.z;
  }
  if (army !== undefined) {
    if (army.general === id) army.general = -1;
  }
  // A hero's fall has its own report (heroes/index.ts heroFell): one card, not two.
  if (g !== undefined ? g.type.special === 'hero' : l?.hero === true) return;
  world.events.push({ kind: 'generalDied', army: army?.id ?? -1, owner, squad: id, x, z }, world.tick);
}

// ---- Skills ----

function readyOf(st: GeneralsState, id: number): Float64Array {
  let r = st.ready.get(id);
  if (r === undefined) {
    r = new Float64Array(SKILL_ORDER.length).fill(-Infinity);
    st.ready.set(id, r);
  }
  return r;
}

/**
 * Seconds until a general's skill is ready (0 = ready), or -1 when the squad is not a general. Siege
 * Camp reads 0 while the general has a camp: casting it then strikes the camp.
 */
export function skillCooldown(world: World, squad: number, skill: GeneralSkill): number {
  const g = world.getSquad(squad);
  if (g === undefined || g.destroyed || !isGeneral(g)) return -1;
  if (skill === 'siegeCamp' && campOf(world, squad) !== undefined) return 0;
  const r = stateOf(world).ready.get(squad);
  const i = SKILL_INDEX[skill];
  if (r === undefined || i === undefined) return 0;
  return Math.max(0, r[i]! - world.time);
}

/** Why the general cannot cast `skill` now (short UI text), or null when it can. */
export function skillProblem(world: World, g: Squad | undefined, skill: GeneralSkill): string | null {
  if (g === undefined || g.destroyed || !isGeneral(g)) return 'Not a general';
  if (GENERAL_SKILLS[skill] === undefined) return 'Unknown skill';
  if (skill === 'nagashino' && atPeace(world)) return PEACE_REASON;
  // Strike Camp: always.
  if (skill === 'siegeCamp' && campOf(world, g.id) !== undefined) return null;
  if (g.retreating && !(skill === 'forcedMarch' && generalArmy(world, g)?.order.kind === 'retreat')) {
    // Forced March still speeds a whole army's retreat; Rally and Inspire wait.
    return 'The general is retreating';
  }
  if (g.garrison >= 0 || leadOf(g) === undefined) return 'The general cannot be seen';
  const left = skillCooldown(world, g.id, skill);
  if (left > 0) return `Ready in ${Math.ceil(left)} s`;
  if (skill === 'forcedMarch' && generalArmy(world, g) === undefined) return 'Not leading an army';
  // Nagashino Volley (play-test round 10b): Japan's signature tech, for its generals only.
  if (skill === 'nagashino' && !nationFx(world, g.owner).nagashino) return 'Needs Nagashino Volley';
  if (skill === 'siegeCamp') return campProblem(world, g);
  return null;
}

/**
 * Cast a general's skill now (by hand or by the army brain's auto-cast): checks it is a living
 * general with the skill ready, applies it, starts the cooldown and pushes `skillUsed`. Siege Camp
 * pitches a camp, or strikes the general's camp when he has one. Returns true when it was cast.
 */
export function castSkill(world: World, squad: Squad | number, skill: GeneralSkill): boolean {
  const g = typeof squad === 'number' ? world.getSquad(squad) : squad;
  if (g === undefined || skillProblem(world, g, skill) !== null) return false;
  const def = GENERAL_SKILLS[skill];
  const lead = leadOf(g)!;
  const gx = lead.pos.x;
  const gz = lead.pos.z;
  const st = stateOf(world);
  if (skill === 'siegeCamp') {
    // Strike Camp: free, no cooldown, no skillUsed (campStruck reports it).
    const camp = campOf(world, g.id);
    if (camp !== undefined) {
      strikeCamp(world, camp, 'order');
      return true;
    }
  }
  switch (skill) {
    case 'rally':
      rally(world, g, gx, gz, def.radius);
      break;
    case 'inspire':
      inspire(world, g, gx, gz, def.radius, def.duration);
      break;
    case 'forcedMarch':
      forcedMarch(world, st, generalArmy(world, g)!, def.duration);
      break;
    case 'siegeCamp':
      pitchCamp(world, g);
      break;
    case 'nagashino':
      signalVolley(world, g, gx, gz);
      break;
  }
  readyOf(st, g.id)[SKILL_INDEX[skill]] = world.time + def.cooldown;
  world.events.push({ kind: 'skillUsed', squad: g.id, owner: g.owner, skill, x: gx, z: gz }, world.tick);
  return true;
}

/** Rally: the owner's squads within the radius shake off their fatigue at once. */
function rally(world: World, g: Squad, gx: number, gz: number, radius: number): void {
  const r2 = radius * radius;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.owner !== g.owner || s.destroyed || s.garrison >= 0) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz > r2) continue;
    for (let i = 0; i < s.soldiers.length; i++) {
      const so = s.soldiers[i]!;
      if (so.alive) so.fatigue = 0;
    }
  }
}

/** Inspire: the owner's squads nearby count as led and carry no suppression for `duration` seconds. */
function inspire(world: World, g: Squad, gx: number, gz: number, radius: number, duration: number): void {
  const r2 = radius * radius;
  const until = world.time + duration;
  const squads = world.squads;
  for (let q = 0; q < squads.length; q++) {
    const s = squads[q]!;
    if (s.owner !== g.owner || s.destroyed || s.retreating || s.garrison >= 0) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz > r2) continue;
    s.suppression = 0;
    buffOf(s).inspireUntil = until;
  }
}

/** Forced March: the army's squads move FORCED_MARCH_SPEED times faster for `duration` seconds. */
function forcedMarch(world: World, st: GeneralsState, army: Army, duration: number): void {
  const ids: number[] = [];
  for (let i = 0; i < army.squads.length; i++) {
    const s = world.getSquad(army.squads[i]!);
    if (s === undefined || s.destroyed) continue;
    s.speedMult = FORCED_MARCH_SPEED;
    ids.push(s.id);
  }
  if (army.general !== -1 && !ids.includes(army.general)) {
    const g = world.getSquad(army.general);
    if (g !== undefined && !g.destroyed) {
      g.speedMult = FORCED_MARCH_SPEED;
      ids.push(g.id);
    }
  }
  st.marches.push({ squads: ids, until: world.time + duration });
}

/** Push a short refusal for the UI. */
function refuse(world: World, owner: number, reason: string): void {
  world.events.push({ kind: 'refused', owner, reason }, world.tick);
}

/** Apply a general command: generalSkill (the player must own the general; the skill must be ready). */
export function applyGeneralCommand(world: World, cmd: Command): void {
  if (cmd.kind !== 'generalSkill') return;
  const g = world.getSquad(cmd.squad);
  if (g === undefined || g.destroyed || g.owner !== cmd.player) {
    refuse(world, cmd.player, 'Not your general');
    return;
  }
  const why = skillProblem(world, g, cmd.skill);
  if (why !== null) {
    refuse(world, cmd.player, why);
    return;
  }
  castSkill(world, g, cmd.skill);
}
