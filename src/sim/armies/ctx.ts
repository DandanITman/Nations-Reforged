// The context of one army think (docs/TECH.md section 24.2): the army, its brain, the squads the
// brain may command now (not retreating, not under the player's override), the army centre and
// strength, and what the owner sees. One context object is reused for every think.

import { ARMY, DOCTRINES, type DoctrineDef } from '../../data/armies';
import { leadsArmies } from '../../data/units';
import type { Army, Squad } from '../types';
import type { World } from '../World';
import { isManual, takenBack } from './manual';
import { contactsOf } from './sense';
import { regionById, type ArmiesState, type Brain, type Contact } from './state';
import { aliveOf, strengthOf } from './strength';

/** How a squad fights and where it goes in the army's march box and battle line. */
export type Role = 'melee' | 'spear' | 'ranged' | 'cavalry' | 'siege' | 'gun' | 'general' | 'support';

export function roleOf(sq: Squad): Role {
  const t = sq.type;
  // A hero leads like a general (play-test round 10): he stays with the general, out of the brain's fights.
  if (leadsArmies(t)) return 'general';
  if (t.gun !== null) return t.line === 'artillery' ? 'gun' : 'siege';
  if (t.role !== 'military' || t.special === 'engineer') return 'support';
  if (t.mount === 'horse' || t.mount === 'chariot') return 'cavalry';
  if (t.ranged !== null) return 'ranged';
  return t.line === 'spear' ? 'spear' : 'melee';
}

export interface Ctx {
  world: World;
  st: ArmiesState;
  army: Army;
  b: Brain;
  owner: number;
  doc: DoctrineDef;
  time: number;
  /** Members the brain may order now. */
  squads: Squad[];
  /** Every living member (also those under override or retreating). */
  members: Squad[];
  /** Centre of the commandable squads (of every member when none is commandable). */
  cx: number;
  cz: number;
  soldiers: number;
  strength: number;
  /** Mean strength of a member squad (for "Waiting for N more units"). */
  squadMean: number;
  /** Enemy squads the owner sees now or remembers. */
  contacts: readonly Contact[];
}

export const ctx: Ctx = {
  world: null as unknown as World,
  st: null as unknown as ArmiesState,
  army: null as unknown as Army,
  b: null as unknown as Brain,
  owner: -1,
  doc: DOCTRINES.methodical,
  time: 0,
  squads: [],
  members: [],
  cx: 0,
  cz: 0,
  soldiers: 0,
  strength: 0,
  squadMean: 0,
  contacts: [],
};

/**
 * True when the brain may order this squad now (GDD 10.1: the player's override wins for a while; a squad
 * hand-ordered out of the army's order, manual.ts, is left alone until the army gets a new order, which
 * takes it back at once).
 */
export function commandable(world: World, sq: Squad): boolean {
  if (sq.destroyed || sq.retreating || sq.garrison >= 0 || isManual(world, sq)) return false;
  return world.time - sq.manualAt >= ARMY.overrideHold || takenBack(world, sq);
}

/**
 * True when the army goes through with its order: it marches, storms and pushes, and does not stop on the way
 * to weigh the odds again (caution.ts). Taking a city always commits, a computer's army too (round 17: its
 * General weighs the target once before the wave leaves, and calls it home once when it is beaten,
 * ai/military). A player's Attack Area and Capture Objective commit as well, whoever leads it: losing the
 * general mid-fight must not send the survivors home. A computer's Attack Area is a sack or a defence, its
 * Capture Objective a small party, and an ad hoc group (negative id) was only pointed at a place: those still
 * weigh the odds.
 */
export function committed(c: Ctx): boolean {
  if (c.army.id < 0) return false;
  const o = c.army.order;
  return o.kind === 'conquer' || o.kind === 'chainConquest' || o.kind === 'siege' || (o.kind === 'frontLine' && o.push) ||
    ((o.kind === 'attackRegion' || o.kind === 'captureObjective') && c.world.players[c.owner]?.isHuman === true);
}

/** Fill the context for a think of `army`. False when the army has no living squad. */
export function fillCtx(world: World, st: ArmiesState, army: Army, b: Brain): boolean {
  const c = ctx;
  c.world = world;
  c.st = st;
  c.army = army;
  c.b = b;
  c.owner = army.owner;
  c.doc = DOCTRINES[army.doctrine] ?? DOCTRINES.methodical;
  c.time = world.time;
  c.squads.length = 0;
  c.members.length = 0;
  let soldiers = 0;
  let strength = 0;
  let sx = 0;
  let sz = 0;
  let ax = 0;
  let az = 0;
  for (let i = 0; i < army.squads.length; i++) {
    const sq = world.getSquad(army.squads[i]!);
    if (sq === undefined || sq.destroyed) continue;
    const alive = aliveOf(sq);
    if (alive === 0) continue;
    c.members.push(sq);
    soldiers += alive;
    strength += strengthOf(sq, alive);
    ax += sq.anchor.x;
    az += sq.anchor.z;
    // An Attack Area group (groups.ts, negative id) commands its squads at once: a direct order takes a squad out of it.
    if (army.id < 0 ? !sq.retreating && sq.garrison < 0 : commandable(world, sq)) {
      c.squads.push(sq);
      sx += sq.anchor.x;
      sz += sq.anchor.z;
    }
  }
  if (c.members.length === 0) return false;
  if (c.squads.length > 0) {
    c.cx = sx / c.squads.length;
    c.cz = sz / c.squads.length;
  } else {
    c.cx = ax / c.members.length;
    c.cz = az / c.members.length;
  }
  c.soldiers = soldiers;
  c.strength = strength;
  c.squadMean = strength / c.members.length;
  c.contacts = contactsOf(world, st, army.owner);
  return true;
}

/** A region's name, or "the region". */
export function regionName(c: Ctx, id: number): string {
  return regionById(c.world, c.st, id)?.name ?? 'the region';
}

/** Squads still needed to reach `ratio` x `enemy` strength (at least 1 when short). */
export function squadsShort(c: Ctx, enemy: number, ratio: number): number {
  const need = enemy * ratio - c.strength;
  if (need <= 0) return 0;
  return Math.max(1, Math.ceil(need / Math.max(1, c.squadMean)));
}

/** "Waiting for N more units". */
export const waitLabel = (n: number): string => `Waiting for ${n} more unit${n === 1 ? '' : 's'}`;

/** A facing kept from think to think (Brain.goalFacing): set to `f` the first time, then kept. */
export function stickyFacing(c: Ctx, f: number): number {
  const b = c.b;
  if (b.goalFacing !== b.goalFacing) b.goalFacing = f;
  return b.goalFacing;
}

/** Distance between two points. */
export const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);
