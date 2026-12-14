// The Roman testudo (play-test round 8, data/rome.ts): Roman heavy foot lock shields into a tight
// block (the testudo, the Byzantine shield wall) by themselves when they fight. Once per combat tick,
// after charges start and before anyone strikes or shoots, each squad that can form one is checked:
//
// - It forms when the squad is in a melee, a missile was shot at it in the last TESTUDO.fireHold
//   seconds, it stands its ground (Stand Ground stance), a charge comes at its spear front, or an
//   enemy war squad is within TESTUDO.near meters. It then holds for TESTUDO.linger seconds after the
//   last reason ends, so it does not flicker.
// - It breaks at once when the squad runs (a plain move order, not an attack move, with no missile shot
//   at it in the last TESTUDO.fireHold seconds), charges, retreats, flees a melee, shelters, climbs a
//   wall, or is set to loose order (the player's way to keep it open). Play-test round 9, the legion
//   march: a squad under missile fire keeps the block on a plain move and walks at TESTUDO.pace.
// - Only a led squad forms or keeps it (user rule, play-test round 8: "testudo formation only occurs
//   when general is around"). Led is the general aura's own test, generals/buffs.ts emboldened: the
//   squad stood within GENERAL_AURA.radius of its own army's general in the last generals step, or is
//   under his Inspire. When the general dies or walks out of range the block opens at once, with no
//   linger. A squad that has a reason but no general is noted (testudoNeedsGeneral) for the UI.
//
// Squad.testudo is the result. Readers: tables.ts (missile shields), melee.ts (melee shields),
// charge.ts (a charge into its front is braced), units/motion.ts and movement.ts (gaps and pace), the
// renderer (the locked shield pose) and the UI. Deterministic: no rng, only sim state and time.

import { formsTestudo, TESTUDO } from '../../data/rome';
import { emboldened } from '../generals/buffs';
import { drilled, drillLed, testudoNear } from '../nations/cohortDrill';
import type { Squad } from '../types';
import type { World } from '../World';
import type { CombatState, SquadCombat } from './state';
import { offGround } from './wallMen';

/** Squads that have a reason to form the testudo but no general near (the UI's "needs a general"). */
const unled = new WeakSet<Squad>();

/** True when the squad would stand in a testudo now but has no general near (UI only). */
export const testudoNeedsGeneral = (sq: Squad): boolean => unled.has(sq);

/** Set Squad.testudo for every squad (combat tick, after stepCharges). */
export function stepTestudo(world: World, cs: CombatState): void {
  const squads = world.squads;
  const time = world.time;
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const sc = cs.scs[q]!;
    if (!formsTestudo(sq.type)) {
      sq.testudo = false;
      continue;
    }
    unled.delete(sq);
    if (breaks(sq, sc, time)) {
      sq.testudo = false;
      sc.testudoUntil = -Infinity;
      continue;
    }
    const why = reason(world, sq, sc, time);
    // Rome's Cohort Drill (round 10b, sim/nations/cohortDrill.ts): a formed block holds a while without him.
    drilled(world, sq);
    if (!drillLed(sq, emboldened(sq, world.tick, time), time)) {
      // No general near: the block opens at once (no linger) and the UI says why.
      sq.testudo = false;
      sc.testudoUntil = -Infinity;
      if (why) unled.add(sq);
      continue;
    }
    if (why) sc.testudoUntil = time + TESTUDO.linger;
    sq.testudo = time < sc.testudoUntil;
  }
}

/** Something that opens the block at once. */
function breaks(sq: Squad, sc: SquadCombat, time: number): boolean {
  if (sq.destroyed || sc.alive === 0 || sq.garrison >= 0 || offGround(sq)) return true;
  if (sq.formation !== 'tight' || sq.retreating || sq.charging || sc.fleeRun || sc.disengageT > 0) return true;
  // A plain move order runs, unless missiles fly at the squad (the legion march, round 9); an attack
  // move (a sweep) advances formed.
  return sq.order.kind === 'move' && sq.order.sweep === undefined && !(time - sc.missileAt < TESTUDO.fireHold);
}

/** A reason to stand in the testudo now. */
function reason(world: World, sq: Squad, sc: SquadCombat, time: number): boolean {
  if (sq.engaged || sc.braceHold || sq.stance === 'standGround') return true;
  if (time - sc.missileAt < TESTUDO.fireHold) return true;
  if (sc.enemyGap >= testudoNear(sq)) return false;
  const e = world.getSquad(sc.nearestEnemy);
  return e !== undefined && e.type.role === 'military';
}
