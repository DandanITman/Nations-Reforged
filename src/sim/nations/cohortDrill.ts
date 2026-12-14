// Cohort Drill (Rome, Forge, age 3; data/nationTechs.ts COHORT_DRILL): drilled legions. Read by
// combat/testudo.ts and units/movement.ts (and render, the shield lock blend):
// - The testudo closes up sooner: it forms with an enemy COHORT_DRILL.near times as far as TESTUDO.near,
//   and the shields lock COHORT_DRILL.lockSpeed times as fast on screen.
// - A formed testudo moves at COHORT_DRILL.pace of run speed (TESTUDO.pace without the tech).
// - It holds COHORT_DRILL.hold seconds after the general leaves or falls (it never forms without him).
// stepTestudo calls drilled() once per testudo squad and tick, which marks the squad for the per-squad
// readers that have no world at hand (movement, render). Allocation free after the first mark.

import { COHORT_DRILL } from '../../data/nationTechs';
import { TESTUDO } from '../../data/rome';
import type { Squad } from '../types';
import type { World } from '../World';
import { nationFx } from './common';

/** Squads whose owner has Cohort Drill (marked by drilled(); a squad never changes owner). */
const marked = new WeakSet<Squad>();
/** Sim time each drilled squad last stood near its general. */
const ledAt = new WeakMap<Squad, number>();

/** True when the squad's owner has Cohort Drill (marks the squad for the readers below). */
export function drilled(world: World, sq: Squad): boolean {
  if (marked.has(sq)) return true;
  if (!nationFx(world, sq.owner).cohortDrill) return false;
  marked.add(sq);
  return true;
}

/** True when the squad is marked as drilled (render and movement; no world needed). */
export const isDrilled = (sq: Squad): boolean => marked.has(sq);

/** Share of run speed a formed testudo of the squad moves at. */
export const testudoPace = (sq: Squad): number => (marked.has(sq) ? COHORT_DRILL.pace : TESTUDO.pace);

/** Distance (m) within which an enemy squad makes the squad's testudo form. */
export const testudoNear = (sq: Squad): number => (marked.has(sq) ? TESTUDO.near * COHORT_DRILL.near : TESTUDO.near);

/**
 * The general check of a drilled squad: `led` is the aura test now. True when the block may stay: led, or
 * formed and led within the last COHORT_DRILL.hold seconds. Squads without the drill get `led` back.
 */
export function drillLed(sq: Squad, led: boolean, time: number): boolean {
  if (!marked.has(sq)) return led;
  if (led) {
    ledAt.set(sq, time);
    return true;
  }
  const at = ledAt.get(sq);
  return sq.testudo && at !== undefined && time - at <= COHORT_DRILL.hold;
}
