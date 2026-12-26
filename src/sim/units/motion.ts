// Per-squad movement state the Squad contract does not carry: cached slot offsets, soldier
// velocities and settle bookkeeping. Kept beside the squad in a WeakMap, rebuilt on demand.

import { wrapAngle, type Vec2 } from '../../core/math';
import { RANGED } from '../../data/weapons';
import { squareOn } from '../abilities/hooks';
import type { FormationKind, Squad, SquadOrder } from '../types';
import type { MarchGroup } from './group';
import { aliveCount, layoutInto, rankCount, SPACING } from './formation';
import { assignSlots, fillRanks } from './slots';
import { assignSquare } from './square';

export interface SquadMotion {
  /** Slot offsets of the current layout (lx right, lz forward), indexed by slot (0..layoutCount-1). */
  ox: Float32Array;
  oz: Float32Array;
  layoutCount: number;
  layoutFiles: number;
  layoutFormation: FormationKind | null;
  /** The layout was made with the testudo gaps (Squad.testudo, Rome). */
  layoutTestudo: boolean;
  /** The layout is England's hollow square (abilities/hooks.ts squareOn, round 10b); `face` holds each slot's face and row (units/square.ts). */
  layoutSquare: boolean;
  face: Uint8Array;
  /** Soldier velocities, indexed like squad.soldiers. */
  vx: Float32Array;
  vz: Float32Array;
  /** Anchor facing at the start of the current tick. */
  prevFacing: number;
  /** Mean distance of soldiers from their slots last tick. */
  lag: number;
  /** Seconds since the anchor finished its order. */
  settle: number;
  /** Set when the anchor or slots jumped this tick: soldiers ignore the slot velocity once. */
  jumped: boolean;
  /**
   * Per soldier (indexed like squad.soldiers): a local path around an obstacle to the slot, used
   * only while the straight line to the slot is blocked. Null when walking straight.
   */
  detour: (Vec2[] | null)[];
  /** Seconds since each soldier's detour was planned. */
  detourAge: Float32Array;
  /** NavGrid.version the detours were planned against; a change drops them all. */
  navVersion: number;
  /**
   * Heavy squads near castle ditches (play-test round 3): the waypoint whose leg was last checked for
   * ditch cells, and the nav version it was checked on (units/movement.ts heavyLeg).
   */
  legX: number;
  legZ: number;
  legVersion: number;
  /** The group march this squad walks in (units/group.ts), or null; its index in the group's lists. */
  group: MarchGroup | null;
  groupIndex: number;
  /** A group member's way round an obstacle to its slot, next waypoint first, and its age (s). */
  groupPath: Vec2[] | null;
  groupPathAge: number;
  /** Speed cap (m/s) while `paceOrder` is the squad's order (an army march leg keeps its slowest pace). */
  pace: number;
  paceOrder: SquadOrder | null;
  /**
   * The squad sprints (group.ts SPRINT times its run speed) while this is its order: a member far from
   * its slot in a group march or an army march catches up instead of holding the rest back (play-test round 10).
   */
  sprintOrder: SquadOrder | null;
}

const motions = new WeakMap<Squad, SquadMotion>();

export function motionOf(squad: Squad): SquadMotion {
  let m = motions.get(squad);
  if (m === undefined) {
    const n = squad.soldiers.length;
    m = {
      ox: new Float32Array(0),
      oz: new Float32Array(0),
      layoutCount: -1,
      layoutFiles: -1,
      layoutFormation: null,
      layoutTestudo: false,
      layoutSquare: false,
      face: new Uint8Array(0),
      vx: new Float32Array(n),
      vz: new Float32Array(n),
      prevFacing: squad.facing,
      lag: 0,
      settle: 0,
      jumped: false,
      detour: new Array<Vec2[] | null>(n).fill(null),
      detourAge: new Float32Array(n),
      navVersion: -1,
      legX: Number.NaN,
      legZ: Number.NaN,
      legVersion: -1,
      group: null,
      groupIndex: -1,
      groupPath: null,
      groupPathAge: 0,
      pace: Number.NaN,
      paceOrder: null,
      sprintOrder: null,
    };
    motions.set(squad, m);
  }
  return m;
}

/**
 * Bring the cached layout in line with the squad's living count, files and formation (with the
 * unit's spacing, or the crew layout around a gun). When the living count changes, slots are
 * reassigned so they stay packed (0..count-1). Allocates only when the squad grows.
 */
export function syncLayout(squad: Squad, m: SquadMotion): void {
  const n = squad.soldiers.length;
  if (m.vx.length < n) {
    const vx = new Float32Array(n);
    const vz = new Float32Array(n);
    vx.set(m.vx);
    vz.set(m.vz);
    m.vx = vx;
    m.vz = vz;
    const age = new Float32Array(n);
    age.set(m.detourAge);
    m.detourAge = age;
    while (m.detour.length < n) m.detour.push(null);
  }
  const count = aliveCount(squad);
  const square = squareOn(squad);
  if (count === m.layoutCount && squad.files === m.layoutFiles && squad.formation === m.layoutFormation && squad.testudo === m.layoutTestudo && square === m.layoutSquare) return;
  const countChanged = m.layoutCount !== -1 && count !== m.layoutCount;
  const squareChanged = square !== m.layoutSquare;
  // Only the living count changed (not the files, formation, testudo or square).
  const countOnly = countChanged && !squareChanged && squad.files === m.layoutFiles && squad.formation === m.layoutFormation && squad.testudo === m.layoutTestudo;
  if (m.ox.length < n) {
    m.ox = new Float32Array(n);
    m.oz = new Float32Array(n);
  }
  if (square && m.face.length < n) m.face = new Uint8Array(n);
  layoutInto(squad.type, count, squad.files, squad.formation, m.ox, m.oz, squad.testudo, square ? m.face : null);
  m.layoutCount = count;
  m.layoutFiles = squad.files;
  m.layoutFormation = squad.formation;
  m.layoutTestudo = squad.testudo;
  m.layoutSquare = square;
  let outOfRange = false;
  for (const so of squad.soldiers) if (so.alive && (so.slot < 0 || so.slot >= count)) outOfRange = true;
  // The hollow square (round 10b) takes its men nearest first; a block sorts them into ranks. A volley
  // squad that only lost men fills its gaps from the rear and keeps its ranks (play-test round 13).
  if (countChanged || outOfRange || squareChanged) {
    if (square) assignSquare(squad, m.ox, m.oz, count);
    else if (countOnly && volleyRanks(squad)) fillRanks(squad, count);
    else assignSlots(squad, squad.anchor.x, squad.anchor.z, squad.facing);
  }
}

/** True for foot that fire volleys by rank (gunpowder infantry, not a crewed piece). */
const volleyRanks = (squad: Squad): boolean => squad.gun === null && squad.type.ranged !== null && RANGED[squad.type.ranged].volley;

/** Face and row code of a man's slot in England's hollow square (units/square.ts), or -1 when the squad is not in one. */
export function squareSlot(squad: Squad, slot: number): number {
  const m = motions.get(squad);
  return m !== undefined && m.layoutSquare && slot >= 0 && slot < m.layoutCount ? m.face[slot]! : -1;
}

/** Turns bigger than this are done as an about-face (rear rank leads) instead of a wheel. */
export const ABOUT_FACE = (135 * Math.PI) / 180;

/** Depth of the block from front rank to rear rank in meters. */
export function blockDepth(sq: Squad, m: SquadMotion): number {
  return (rankCount(Math.max(1, m.layoutCount), sq.files) - 1) * SPACING[sq.formation].rank * sq.type.spacing;
}

/** Turn the block around on the spot: the rear rank becomes the front rank. */
export function aboutFace(sq: Squad, m: SquadMotion, depth: number): void {
  const f = sq.facing;
  sq.anchor.x -= Math.sin(f) * depth;
  sq.anchor.z -= Math.cos(f) * depth;
  sq.facing = wrapAngle(f + Math.PI);
  assignSlots(sq, sq.anchor.x, sq.anchor.z, sq.facing);
  m.jumped = true;
}
