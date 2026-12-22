// Fortifications (docs/TECH.md section 23.3): the Fortify planner and its ring of wall pieces, gates
// open to their owner only, wall styles per nation and era and their upgrades, upkeep, border walls,
// traps and active defenses, and the signal chain. The parts live beside this file: geometry (geom),
// terrain reading (terrain), obstacles, the ground a ring encloses (raster), wall lines and their nav
// seals (line, ring), what the planner reads about a city (citygeo), the layouts (layouts), the
// planner with its reachability flood (plan, flood), placing and upgrading (place), pieces on the nav
// grid and upkeep (pieces), traps (traps, scan), the signal chain (signal), the ground inside a
// city's rings that its capture square counts (inside), and planning in time slices and the Fortify
// estimate (work, estimate; TECH 31). Play-test round 3: the castle ditch round a ring and its flooding
// into a moat (ditch). Play-test round 5: castle upgrades on one piece or fort (upgrades, upgradeState).

import type { FortLayout, TowerWeapon } from '../../data/forts';
import type { Cost } from '../../data/resources';
import { refuse } from '../economy/players';
import type { Command } from '../types';
import type { World } from '../World';
import { validPlayer } from './common';
import { digDitch, floodMoat, stepDitches } from './ditch';
import { setDrawbridge, stepDrawbridges } from './drawbridge';
import { estimateFor, type FortEstimate } from './estimate';
import { stepEarthworks, type Foundation } from './earthwork';
import { stepPieces, stepUpkeep } from './pieces';
import { stepCityWalls } from './urban';
import { greatWallCommand, stepGreatWalls } from './greatWall';
import { borderPlan, borderWall, fortify, layoutsFor, lookAt, offerFor, offerProblem, upgradeOfferImpl, upgradeWalls, walledProblem } from './place';
import { PLAN_SLICE_MS, planFor, planStep, planStepsFor, readyPlan, stepPlans } from './plan';
import { chainOfImpl, stepSignals } from './signal';
import { fortsOf } from './state';
import { placeTrap, rearmOfferImpl, rearmTrap, stepTraps, trapProblemImpl } from './traps';
import { stepUpgrades, upgradePiece } from './upgrades';
import { wallMs } from './work';

export { cityInside, insideAt, terrainChanged, type Inside } from './inside';
export { ditchFlooded, ditchOffer, hasDitch, moatLevel, moatOffer, planDitch, type DitchDraft, type DitchPlan } from './ditch';
export type { FortEstimate } from './estimate';
export { PLANNING, PLANNING_SLOW } from './place';
export { hasUpgrades, upgradeCost, upgradeName, upgradeOffers, upgradeProblem, upgradesFor, upgradeView, type PieceUpgradeOffer } from './upgrades';
export { ironBound, mountOf, pieceUpgrades } from './upgradeState';

/** Wall-clock ms the forts tick may spend making plans asked for in wall time (the Fortify menu, planFortifyStep; TECH 31). */
const TICK_PLAN_MS = 1.5;
/** Wall-clock ms fortifyOffers spends on the plans it asks for (the forts tick goes on with them). */
const OFFER_PLAN_MS = 1.5;
/**
 * The same for a menu fetched again with no sim tick since its last fetch: the game is paused, so the
 * forts tick makes no plans and the menu's own slices are all the planning there is.
 */
const PAUSED_OFFER_PLAN_MS = 6;

/** One piece of a planned ring (TECH 23.3): becomes a 'wall', 'gate' or 'tower' site on confirm. */
export interface PlannedPiece {
  type: 'wall' | 'gate' | 'tower';
  /** Centre, facing and footprint size (m). A wall's w runs along the wall, d is its thickness. */
  x: number;
  z: number;
  rot: number;
  w: number;
  d: number;
  /** Wall or tower height (m), for the ghost. */
  height: number;
  /** Towers only. The preview and the built piece have the same armament. */
  weapon?: TowerWeapon;
}

/** A Fortify plan for one city and layout: what the ghost shows and what confirming places. */
export interface FortPlan {
  earthwork?: Foundation;
  /** Japan's capital conversion. A walled city keeps its existing pieces. */
  palace?: boolean;
  city: number;
  owner: number;
  layout: FortLayout;
  /** Art era of the style it uses. */
  era: number;
  pieces: PlannedPiece[];
  /** Total price and total worker-seconds. */
  cost: Cost;
  buildTime: number;
  /** Meters of new wall (cliffs and deep water left open as free wall are not counted). */
  wallLength: number;
  towers: number;
  gates: number;
}

/** A Fortify menu button (GDD 8.2): offered, or greyed with the reason. */
export interface FortifyOffer {
  layout: FortLayout;
  /**
   * Null when the player can place it now, else short UI text ("Needs a cliff or river edge"). While
   * the plan is still being made and nothing else blocks it: PLANNING ("Planning the walls").
   */
  problem: string | null;
  /** The plan (for the ghost and exact price), or null: no ring fits, or it is still being made (`pending`). */
  plan: FortPlan | null;
  /** Price and size (the plan's own once it is made, an estimate before), or null when no ring fits. */
  estimate?: FortEstimate | null;
  /** True while the plan is being made in slices (the forts tick goes on with it); fetch the offers again. */
  pending?: boolean;
}

/**
 * One sim tick of forts (after capture): pieces on the nav grid (gates close as they finish, razed
 * pieces open, lost hosts drop their traps), traps, castle upgrades, the signal chain and upkeep.
 */
export function stepForts(world: World, dt: number): void {
  if (!(dt > 0)) return;
  stepGreatWalls(world, dt);
  stepCityWalls(world);
  stepPieces(world);
  stepEarthworks(world);
  stepDitches(world);
  stepDrawbridges(world, dt);
  stepTraps(world, dt);
  stepUpgrades(world, dt);
  stepSignals(world);
  stepUpkeep(world, dt);
  stepPlans(world, TICK_PLAN_MS);
}

/** Apply a fort command: fortify, upgradeWalls, borderWall, placeTrap, rearmTrap, digDitch, floodMoat, setDrawbridge, upgradePiece. */
export function applyFortCommand(world: World, cmd: Command): void {
  if (!('player' in cmd) || !validPlayer(world, cmd.player)) return;
  switch (cmd.kind) {
    case 'fortify':
      fortify(world, cmd);
      break;
    case 'upgradeWalls':
      upgradeWalls(world, cmd);
      break;
    case 'borderWall':
      borderWall(world, cmd);
      break;
    case 'greatWall':
    case 'greatWallPolicy':
      greatWallCommand(world, cmd);
      break;
    case 'placeTrap':
      placeTrap(world, cmd);
      break;
    case 'rearmTrap':
      rearmTrap(world, cmd);
      break;
    case 'digDitch':
      digDitch(world, cmd);
      break;
    case 'floodMoat':
      floodMoat(world, cmd);
      break;
    case 'setDrawbridge':
      setDrawbridge(world, cmd);
      break;
    case 'upgradePiece':
      upgradePiece(world, cmd);
      break;
    default:
      refuse(world, cmd.player, 'Unknown order');
  }
}

/**
 * Plan a ring for a city and layout without placing anything (UI ghost and price), all at once (a few
 * to some tens of ms uncached; slices already run are finished). Null when it cannot fit or the terrain
 * test of a special fails. Plans are cached until the city, the nav grid or the owner's era changes; treat them
 * as read-only. planFortifyStep makes the same plan in time slices.
 */
export function planFortify(world: World, city: number, layout: FortLayout): FortPlan | null {
  return planFor(world, city, layout);
}

/**
 * Make a Fortify plan in a time slice of at most `budgetMs` of wall time (TECH 31; 2 ms by default):
 * the plan (null when no ring fits) once it is finished, undefined while it is still being made. Call
 * again (each frame or think) to go on; asking also keeps it wanted, so the forts tick goes on making it
 * between calls. The plan is the same as planFortify's. A budget of 0 only asks for it.
 */
export function planFortifyStep(world: World, city: number, layout: FortLayout, budgetMs = PLAN_SLICE_MS): FortPlan | null | undefined {
  return planStep(world, city, layout, budgetMs);
}

/**
 * Make a Fortify plan at most `steps` small steps at a time (TECH 31): the plan (null when no ring fits)
 * once finished, undefined while it is still being made. It counts steps, not wall time, and the forts
 * tick never advances it, so it goes the same way in every run of a game: the AI's way to plan a ring
 * over several thinks (then the fortify order finds it made). A plan not asked for in 70 s of sim time
 * is dropped. The plan is the same as planFortify's.
 */
export function planFortifySteps(world: World, city: number, layout: FortLayout, steps: number): FortPlan | null | undefined {
  return planStepsFor(world, city, layout, steps);
}

/** A finished Fortify plan without any planning: the plan (null when no ring fits), or undefined when it is not made yet. */
export function readyFortify(world: World, city: number, layout: FortLayout): FortPlan | null | undefined {
  return readyPlan(world, city, layout)?.plan;
}

/**
 * A Fortify price and size estimate for a city and layout, cheap enough to call every AI think (TECH 31):
 * cost, wall length, towers and gates (a finished plan's exact numbers when there is one), and what
 * blocks it ('Already fortified', the era, 'Wall limit reached', the stock). Within about 10 percent of
 * the plan; a fraction of a ms uncached, cached until the city changes. Null when no ring stands there
 * (no city, a city in ruins, a special whose terrain test fails, a plan or the estimate that found no
 * room).
 */
export function fortifyEstimate(
  world: World,
  city: number,
  layout: FortLayout,
): { cost: Cost; wallLength: number; towers: number; gates: number; problem: string | null } | null {
  const c = world.getCity(city);
  if (c === undefined || world.playerStates[c.owner] === undefined) return null;
  const est = estimateFor(world, c, layout);
  if (est === null) return null;
  const problem = walledProblem(world, c, layout) ?? offerProblem(world, c, layout, est.wallLength, est.cost);
  return { cost: est.cost, wallLength: est.wallLength, towers: est.towers, gates: est.gates, problem };
}

/**
 * The Fortify menu for a city: Tight, Roomy and the owner's nation specials (TECH 31). Cheap: offers
 * whose plan is not made yet carry the estimate and `pending`, and their plans are asked for (a short
 * slice now, then the forts tick; a longer slice while the game is paused); fetch the offers again to
 * pick up the plans.
 */
export function fortifyOffers(world: World, city: number): FortifyOffer[] {
  const c = world.getCity(city);
  if (c === undefined || world.playerStates[c.owner] === undefined) return [];
  const st = fortsOf(world);
  const budget = st.offerTick === world.tick && st.offerCity === city ? PAUSED_OFFER_PLAN_MS : OFFER_PLAN_MS;
  st.offerTick = world.tick;
  st.offerCity = city;
  const look = lookAt(world, c);
  const offers = layoutsFor(world, c.owner).map((layout) => offerFor(world, c, layout, look));
  const t0 = wallMs();
  for (let i = 0; i < offers.length; i++) {
    if (offers[i]!.pending !== true) continue;
    const left = budget - (wallMs() - t0);
    if (left <= 0) break;
    if (planStep(world, c.id, offers[i]!.layout, left, look.sig) !== undefined) offers[i] = offerFor(world, c, offers[i]!.layout, look);
  }
  return offers;
}

/**
 * Make every plan a city's Fortify menu shows (play-test round 16): asks for each layout the city may
 * still add and spends at most `budgetMs` of wall time on them now (Infinity: finishes them; 0 only asks,
 * and the forts tick goes on with them). The UI calls it while the city's Town Hall is selected, so the
 * menu opens with every price made, and with Infinity when it opens. True when every plan is made.
 */
export function warmFortify(world: World, city: number, budgetMs: number): boolean {
  const c = world.getCity(city);
  if (c === undefined || c.ruined || world.playerStates[c.owner] === undefined) return true;
  const look = lookAt(world, c);
  const t0 = budgetMs === Infinity ? 0 : wallMs();
  let all = true;
  for (const layout of layoutsFor(world, c.owner)) {
    if (walledProblem(world, c, layout, look.walled) !== null) continue;
    if (readyPlan(world, c.id, layout, look.sig) !== undefined) continue;
    const left = budgetMs === Infinity ? Infinity : Math.max(0, budgetMs - (wallMs() - t0));
    if (planStep(world, c.id, layout, left, look.sig) === undefined) all = false;
  }
  return all;
}

export interface WallUpgradeOffer {
  cost: Cost;
  problem: string | null;
  /** Equip towers without changing the fabric of the walls. */
  armOnly?: boolean;
  /** Weapon this order equips, with gun crews between spaced cannon batteries. */
  towerWeapon?: TowerWeapon;
}

/** The Upgrade walls button for a city: its price and what blocks it (null when allowed). Null when it has no walls. */
export function upgradeOffer(world: World, city: number): WallUpgradeOffer | null {
  return upgradeOfferImpl(world, city);
}

/** Why a trap cannot go here (short UI text), or null when it can. `host` is the gate or tower (-1 for step traps). */
export function trapProblem(world: World, player: number, trap: string, x: number, z: number, host: number): string | null {
  return trapProblemImpl(world, player, trap, x, z, host);
}

/** The re-arm button of a trap: its price and what blocks it (null when allowed); null when it is not the player's. */
export function rearmOffer(world: World, player: number, trap: number): { cost: Cost; problem: string | null } | null {
  return rearmOfferImpl(world, player, trap);
}

/** The border wall between two forts: its price and what blocks it (null when allowed). */
export function borderWallOffer(world: World, player: number, from: number, to: number): { cost: Cost; problem: string | null } {
  const p = borderPlan(world, player, from, to);
  return { cost: p.cost, problem: p.problem };
}

/**
 * Signal chain of a watch fort or tower (its lowest member's building id), or -1 when it is in none.
 * A `signal` event names the chain; render lights up every member whose chain matches.
 */
export function chainOf(world: World, building: number): number {
  return chainOfImpl(world, building);
}
