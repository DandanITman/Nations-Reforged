// Stance rules and the Attack Move order shared by the hotkeys and the HUD buttons (docs/TECH.md
// sections 13, 15.9 and 32), and the Man the walls right click (section 33.x, play-test round 3). Plain functions over squads, no DOM, so they are easy to test.

import { attackAreaRadius } from '../data/armies';
import { orderProblem, takesAttackArea } from '../sim/armies';
import { wallRefusal, wallShooter } from '../sim/combat/wallMen';
import type { Army, Building, Command, Squad, Stance } from '../sim/types';
import type { World } from '../sim/World';
import type { UiState } from './UiState';

/** V cycles these stances in order. Hold Fire has its own key (G) and is not in the cycle. */
export const STANCE_CYCLE: readonly Stance[] = ['aggressive', 'defensive', 'standGround', 'skirmish'];

/** The stance after `current` in the V cycle. Hold Fire (not in the cycle) goes to Aggressive. */
export function nextStance(current: Stance): Stance {
  const i = STANCE_CYCLE.indexOf(current);
  return STANCE_CYCLE[(i + 1) % STANCE_CYCLE.length]!;
}

/**
 * The stance the buttons show for a squad: the one the player chose, else the one it has. An army's
 * brain changes `stance` for its tasks and gives the chosen one back (play-test round 16b).
 */
export const shownStance = (sq: Squad): Stance => sq.stanceWish ?? sq.stance;

/** G and the Hold Fire button: every squad on Hold Fire goes Aggressive, otherwise all go to Hold Fire. */
export function holdFireToggle(squads: readonly Squad[]): Stance {
  if (squads.length === 0) return 'holdFire';
  for (let i = 0; i < squads.length; i++) if (shownStance(squads[i]!) !== 'holdFire') return 'holdFire';
  return 'aggressive';
}

/** The stance a click on `stance` sets: Hold Fire toggles back to Aggressive when all already hold fire. */
export function stanceForClick(squads: readonly Squad[], stance: Stance): Stance {
  return stance === 'holdFire' ? holdFireToggle(squads) : stance;
}

/** First squad with a ranged weapon, in the given order, or null. */
export function firstRanged(squads: readonly Squad[]): Squad | null {
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.type.ranged !== null) return sq;
  }
  return null;
}

/** Squads an attack move orders: military ones (citizens, scouts, merchants and priests get a plain move). */
export const attackMoves = (sq: Squad): boolean => sq.type.role === 'military';

/** The attack move command for the military squads of `squads` to (x, z), or null when there are none. */
export function attackMoveCommand(squads: readonly Squad[], x: number, z: number): Extract<Command, { kind: 'attackMove' }> | null {
  const ids: number[] = [];
  for (let i = 0; i < squads.length; i++) if (attackMoves(squads[i]!)) ids.push(squads[i]!.id);
  if (ids.length === 0) return null;
  return { kind: 'attackMove', squadIds: ids, target: { x, z }, facing: null, frontage: null };
}

/** The refusal shown when no selected squad can attack move. */
export const ATTACK_MOVE_REFUSAL = 'Select military squads first';

/**
 * R and the Attack Move button: put the tool away when it is out, else put it out for the own selected
 * squads. Without a military squad it shows a toast and returns false.
 */
export function toggleAttackMove(ui: UiState, own: readonly Squad[]): boolean {
  if (ui.tool?.kind === 'attackMove') {
    ui.setTool(null);
    return true;
  }
  if (!own.some(attackMoves)) {
    ui.toast(ATTACK_MOVE_REFUSAL);
    return false;
  }
  ui.setTool({ kind: 'attackMove' });
  return true;
}

/** What Attack Area on the squad bar (play-test round 11) orders: own military squads outside armies, and the armies of the others. */
export interface AreaParty {
  free: Squad[];
  armies: Army[];
}

/** Split the own selected squads for Attack Area: military squads outside armies, and the own armies named. */
export function areaParty(world: World, player: number, squads: readonly Squad[]): AreaParty {
  const out: AreaParty = { free: [], armies: [] };
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || sq.owner !== player) continue;
    if (sq.army >= 0) {
      const a = world.getArmy(sq.army);
      if (a !== undefined && a.owner === player && !out.armies.includes(a)) out.armies.push(a);
    } else if (takesAttackArea(sq, player)) out.free.push(sq);
  }
  return out;
}

/** The Attack Area radius for a party: sized for all the squads it sends (the free ones and every army's). */
export function areaPartyRadius(p: AreaParty): number {
  let n = p.free.length;
  for (let i = 0; i < p.armies.length; i++) n += p.armies[i]!.squads.length;
  return attackAreaRadius(n);
}

/** The refusal shown when no selected squad can take Attack Area. */
export const ATTACK_AREA_REFUSAL = 'Select military squads first';

/**
 * Attack Area at (x, z) for the own selected squads: one 'attackArea' command for the military squads
 * outside armies, and an 'armyOrder' for each army a selected squad is in (the whole army goes). One
 * circle for all of them. `refusal` is set when nothing can be sent.
 */
export function attackAreaCommands(world: World, player: number, squads: readonly Squad[], x: number, z: number): { cmds: Command[]; refusal: string | null } {
  const p = areaParty(world, player, squads);
  const r = areaPartyRadius(p);
  const cmds: Command[] = [];
  let refusal: string | null = null;
  if (p.free.length > 0) cmds.push({ kind: 'attackArea', player, squadIds: p.free.map((sq) => sq.id), x, z, r });
  for (const a of p.armies) {
    const order = { kind: 'attackRegion', x, z, r } as const;
    const why = orderProblem(world, a, order);
    if (why === null) cmds.push({ kind: 'armyOrder', player, army: a.id, order });
    else refusal ??= why;
  }
  if (cmds.length === 0) refusal ??= ATTACK_AREA_REFUSAL;
  return { cmds, refusal: cmds.length > 0 ? null : refusal };
}

/**
 * U and the squad bar's Attack Area button: put the tool away when it is out, else put it out for the own
 * selected squads. Without a military squad it shows a toast and returns false.
 */
export function toggleAttackArea(ui: UiState, world: World, player: number, own: readonly Squad[]): boolean {
  if (ui.tool?.kind === 'attackArea') {
    ui.setTool(null);
    return true;
  }
  const p = areaParty(world, player, own);
  if (p.free.length === 0 && !p.armies.some((a) => a.squads.length > 0)) {
    ui.toast(ATTACK_AREA_REFUSAL);
    return false;
  }
  ui.setTool({ kind: 'attackArea' });
  return true;
}

/** What a right click on a wall piece of the own side does with the selection (play-test round 3). */
export interface ManWallOrder {
  /** The 'manWall' command for the selected ranged foot squads, or null when none may man the piece. */
  cmd: Extract<Command, { kind: 'manWall' }> | null;
  /** A short reason to show, or null. */
  refusal: string | null;
  /** The squads the command leaves out. */
  rest: Squad[];
}

/**
 * Right click on an own (or allied) wall piece or tower: the selected archers, crossbows and gunners man
 * a wall piece. A refusal says why when the piece cannot be manned (a tower, unfinished) or when only
 * other military squads are selected. Gates are left to moves (squads walk through them).
 */
export function manWallOrder(world: World, squads: readonly Squad[], b: Building): ManWallOrder {
  const out: ManWallOrder = { cmd: null, refusal: null, rest: [] };
  if (b.fort === null || (b.type !== 'wall' && b.type !== 'tower')) {
    out.rest = squads.slice();
    return out;
  }
  const ids: number[] = [];
  let military = false;
  let civil = false;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (wallShooter(sq)) ids.push(sq.id);
    else {
      out.rest.push(sq);
      if (sq.type.role === 'military') military = true;
      else civil = true;
    }
  }
  if (ids.length === 0) {
    if (b.type === 'wall' && military && !civil) out.refusal = wallRefusal(world, squads[0]!, b.id);
    return out;
  }
  const why = wallRefusal(world, world.getSquad(ids[0]!)!, b.id);
  if (why !== null) {
    out.refusal = why;
    out.rest = squads.slice();
    return out;
  }
  out.cmd = { kind: 'manWall', squadIds: ids, building: b.id };
  return out;
}
