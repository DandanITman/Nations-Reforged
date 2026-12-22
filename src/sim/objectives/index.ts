// Map objectives, events and optional victories (docs/TECH.md section 26): city-states, neutral forts,
// signal towers, the evolving landmark, ruins, relics and priests, the main gold mine and the gold
// rush, the dam, mercenary camps, supply depots, the sacred grove, raiders, wonders, and the relic and
// wonder countdowns. The parts live beside this file: setup (sites into objectives), citystate
// (city-states, bribes, quests), hold (hold squares), effects (what held objectives give), relics and
// tasks (priests and scouts), ruins, dam, raiders and events (raids, gold rush), guards (neutral
// garrisons), victory (countdowns), commands (orders and offers) and pick. This one runs the tick and
// exports the public API. Wonder building, relic and wonder bonuses, gold mines and supply depots are
// the economy's (sim/economy).

import type { ThiefPrize } from '../../data/objectives';
import type { Cost } from '../../data/resources';
import type { Command, Squad } from '../types';
import type { World } from '../World';
import { atPeace } from '../peace';
import { applyCommand, offerFor } from './commands';
import { stepDam } from './dam';
import { stepEffects } from './effects';
import { stepEvents } from './events';
import { stepFreeCities } from './freeCities';
import { thinkGuards } from './guards';
import { stepHold } from './hold';
import { raiderSquad, thinkRaids } from './raiders';
import { stepRelics } from './relics';
import { setup } from './setup';
import { objOf } from './state';
import { dropTask as dropTaskIn, setTask, stepTasks, taskOf } from './tasks';
import { thievesProblem, thinkThieves } from './thieves';
import { BRAIN_PHASE, EFFECT_PHASE, EFFECT_TICKS, HOLD_TICKS, PATHS_PER_TICK } from './tuning';
import { pruneBlocked } from './util';
import { checkCountdowns, stepCountdowns } from './victory';

export { objectiveAt, relicAt } from './pick';
export { mercenaryType } from './commands';
export { cartOf, paysThieves } from './thieves';
export { landmarkBonus } from './effects';
export { carriedBy, templeProblem } from './relics';

/** Turn the map's sites into objectives, relics and neutral cities at the match start (after the players). */
export function setupObjectives(world: World): void {
  setup(world);
}

/** One sim tick of objectives, events and countdowns (last in the tick). */
export function stepObjectives(world: World, dt: number): void {
  if (!(dt > 0)) return;
  const st = objOf(world);
  st.pathBudget = PATHS_PER_TICK;
  const tick = world.tick;
  // Cooldowns count down every tick (the UI shows them).
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i]!;
    if (o.kind === 'mercenaryCamp' && o.timer > 0) o.timer = Math.max(0, o.timer - dt);
  }
  stepRelics(world);
  stepTasks(world, st, dt);
  if (st.ready) {
    if (tick % EFFECT_TICKS === EFFECT_PHASE) stepFreeCities(world, st);
    stepEvents(world, st, dt);
    if (!atPeace(world)) st.holdAcc += dt;
    if (st.holdAcc > 0 && tick % HOLD_TICKS === 0) {
      stepHold(world, st, st.holdAcc);
      st.holdAcc = 0;
    }
    if (tick % EFFECT_TICKS === EFFECT_PHASE) stepEffects(world, st, EFFECT_TICKS * dt);
    if (tick % EFFECT_TICKS === BRAIN_PHASE) {
      pruneBlocked(world, st);
      thinkRaids(world, st);
      thinkGuards(world, st);
      thinkThieves(world, st, EFFECT_TICKS * dt);
    }
    for (let i = 0; i < objectives.length; i++) {
      const o = objectives[i]!;
      if (o.kind === 'dam') stepDam(world, st, o);
    }
  }
  if (tick % EFFECT_TICKS === EFFECT_PHASE) checkCountdowns(world, st);
  stepCountdowns(world);
}

/** What stops a player's choice at a thieves' camp (a prize, or paying them to go), or null. */
export function thievesOffer(world: World, player: number, objective: number, choice: ThiefPrize | 'pay'): string | null {
  const o = world.getObjective(objective);
  return o === undefined ? 'Gone' : thievesProblem(world, objOf(world), player, o, choice);
}

/** Apply an objective command: bribe, exploreRuin, pickRelic, houseRelic, hireMercenaries, thieves. */
export function applyObjectiveCommand(world: World, cmd: Command): void {
  applyCommand(world, objOf(world), cmd);
}

/** The bribe or hire button of an objective for a player: price and what blocks it (null when allowed). */
export function objectiveOffer(world: World, player: number, objective: number): { cost: Cost; problem: string | null } | null {
  const o = world.getObjective(objective);
  return o === undefined ? null : offerFor(world, objOf(world), player, o);
}

/** True when the squad is one of the neutral side's raiders (render draws raider banners). */
export function isRaider(world: World, squad: number): boolean {
  return raiderSquad(objOf(world), squad);
}

/** True once the dam broke and the valley flooded. */
export function damFlooded(world: World): boolean {
  return objOf(world).flooded;
}

/**
 * Auto Scout sends a scout to ruins (sim/scouts): like exploreRuin, but ruins out of reach are given
 * up quietly. False when it cannot go.
 */
export function autoExplore(world: World, sq: Squad, objective: number): boolean {
  const o = world.getObjective(objective);
  if (o === undefined || o.kind !== 'ruins' || o.used || sq.type.role !== 'scout') return false;
  setTask(world, objOf(world), sq, 'explore', o.id, true);
  return true;
}

/** End the squad's priest or scout task, if it has one. */
export function dropTask(world: World, squad: number): void {
  dropTaskIn(objOf(world), squad);
}

/** What a priest or scout is walking to do (UI), or null. */
export function squadTask(world: World, squad: number): { kind: 'pick' | 'house' | 'explore'; target: number } | null {
  const t = taskOf(objOf(world), squad);
  return t === undefined ? null : { kind: t.kind, target: t.target };
}
