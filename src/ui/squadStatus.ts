// What a squad card shows about a squad's fight: state label, wounded, rank and stance names.
// Plain functions over sim data, no DOM (docs/TECH.md section 15.9).

import { GENERAL_SCREEN_RADIUS } from '../data/armies';
import { LADDER_RAISE } from '../sim/combat/constants';
import { siegeOf } from '../sim/combat/siegeState';
import { isHurt, squadHealth } from '../sim/combat/health';
import { screened } from '../sim/combat/screen';
import { testudoNeedsGeneral } from '../sim/combat/testudo';
import { onWall } from '../sim/combat/wallMen';
import { isAllyRoute, routeById } from '../sim/economy/trade';
import type { Squad, Stance } from '../sim/types';
import type { World } from '../sim/World';
import { unitRoleText } from './unitRoleText';

export type SquadState = 'Retreating' | 'Charging' | 'Engaged' | 'On the wall' | 'Out of supply' | 'Guarded' | 'Ready';

/** Rank names for squad.rank 0 to 3 (GDD 18: "3rd Ashigaru, 14 kills, Elite"). */
export const RANK_NAMES: readonly string[] = ['Regular', 'Seasoned', 'Veteran', 'Elite'];

export const STANCE_LABEL: Record<Stance, string> = {
  aggressive: 'Aggressive',
  defensive: 'Defensive',
  standGround: 'Stand Ground',
  holdFire: 'Hold Fire',
  skirmish: 'Skirmish',
};

/** One line on what each stance does (button tooltips). */
export const STANCE_HINT: Record<Stance, string> = {
  aggressive: 'Engage any enemy in sight and chase a little.',
  defensive: 'Fight back when attacked or when enemies come close, then return.',
  standGround: 'Hold their place and fight what reaches them. Men step out a few meters to a lone enemy, then go back.',
  holdFire: 'Do not shoot. Melee only when attacked.',
  skirmish: 'Ranged squads keep their distance from melee enemies.',
};

/**
 * The card's state label. A retreat beats everything, then a charge, then a fight, then a post on a wall,
 * then being out of supply (Squad.supplyCut, round 10b), then a general screened by his guard (round 10b).
 */
export function squadState(sq: Squad): SquadState {
  if (sq.retreating) return 'Retreating';
  if (sq.charging) return 'Charging';
  if (sq.engaged) return 'Engaged';
  if (onWall(sq)) return 'On the wall';
  if (sq.supplyCut > 0) return 'Out of supply';
  if (screened(sq)) return 'Guarded';
  return 'Ready';
}

export function aliveCount(sq: Squad): number {
  let n = 0;
  const list = sq.soldiers;
  for (let i = 0; i < list.length; i++) if (list[i]!.alive) n++;
  return n;
}

/** Read the crew's actual contact progress. Moving away resets it immediately. */
export function ladderStatus(sq: Squad): { label: string; hint: string; progress: number } {
  const state = siegeOf(sq);
  if (state.ladder) return { label: 'Landed', hint: 'Right-click this wall with infantry.', progress: 1 };
  if (state.raise > 0) {
    const progress = Math.min(1, state.raise / LADDER_RAISE);
    return { label: Math.floor(100 * progress) + '%', hint: 'Raising the ladder', progress };
  }
  if (sq.targetBuilding >= 0) return { label: 'Moving', hint: 'Approaching the wall', progress: 0 };
  return { label: 'Ready', hint: 'Right-click an enemy wall.', progress: 0 };
}

/** Progress of the slowest living gun in the rank, including the actual modified reload time. */
export function gunRank(sq: Squad, rear: boolean): { label: string; progress: number } {
  let wait = -1;
  let progress = 1;
  let firing = false;
  let aiming = false;
  for (const s of sq.soldiers) {
    if (!s.alive || (s.slot >= sq.files) !== rear) continue;
    firing ||= s.action === 'fire';
    aiming ||= s.action === 'aim';
    wait = Math.max(wait, s.reload);
    if (s.reload > 0) {
      const fraction = s.action === 'reload' && s.actionDur > 0 ? 1 - s.reload / s.actionDur : 0;
      progress = Math.min(progress, Math.max(0, fraction));
    }
  }
  if (wait < 0) return { label: 'Empty', progress: 0 };
  if (sq.retreating) return { label: 'Retreat', progress: 0 };
  if (sq.engaged) return { label: 'Bayonets', progress: 0 };
  if (firing) return { label: 'Fire!', progress: 1 };
  if (aiming) return { label: 'Aiming', progress: 1 };
  return { label: wait > 0 ? 'Reload ' + Math.ceil(wait) + 's' : 'Loaded', progress };
}

/** The next rank to fire, or the time until the first complete rank is loaded. */
export function volleyStatus(sq: Squad): string {
  if (sq.type.line !== 'gunpowder' || sq.retreating) return '';
  if (sq.engaged) return 'Bayonets';
  let front = -1;
  let rear = -1;
  let frontAim = false;
  let rearAim = false;
  let fired = false;
  for (const s of sq.soldiers) {
    if (!s.alive) continue;
    if (s.slot < sq.files) {
      front = Math.max(front, s.reload);
      frontAim ||= s.action === 'aim';
    } else {
      rear = Math.max(rear, s.reload);
      rearAim ||= s.action === 'aim';
    }
    fired ||= s.action === 'fire';
  }
  if (fired) return 'Volley';
  if (frontAim && rearAim) return 'Both ranks aiming';
  if (frontAim) return 'Front rank aiming';
  if (rearAim) return 'Rear rank aiming';
  if (front < 0 && rear < 0) return '';
  const next = front < 0 ? rear : rear < 0 ? front : Math.min(front, rear);
  if (next > 0) return `Reloading ${Math.ceil(next)}s`;
  if (front > 0) return 'Rear rank ready';
  if (rear > 0) return 'Front rank ready';
  return 'Loaded';
}

/**
 * Wounded men (play-test round 13, the squad HP pool in sim/combat/health.ts): the hurt lies on one man
 * at a time, so 1 while the squad is hurt (healing would help), else 0.
 */
export function woundedCount(sq: Squad): number {
  return isHurt(sq) ? 1 : 0;
}

/** Share of the squad's full pool its hurt man has lost (0 to 1 / squadSize): the card's wounded stripe. */
export function hurtShare(sq: Squad): number {
  if (!isHurt(sq)) return 0;
  const h = squadHealth(sq);
  return Math.min(1, Math.max(0, sq.hurt / h.max));
}

/** Rank clamped to 0..3. */
export function rankOf(sq: Squad): number {
  const r = Math.floor(sq.rank);
  return r < 0 ? 0 : r > 3 ? 3 : r;
}

/** What the old work elephant is doing (nations/workElephant.ts). */
function haulStatus(world: World, sq: Squad): string {
  const h = sq.haul;
  if (h === undefined) return 'Hauling logs';
  switch (h.phase) {
    case 'told': return sq.moving ? 'Moving' : 'Waiting, back to work soon';
    case 'fled': return 'Staying clear of enemies';
    case 'seek': return h.grain ? 'Looking at its field' : 'Looking for a tree';
    case 'lift': return h.grain ? 'Picking up grain' : 'Picking up a log';
    case 'toDrop': return `Carrying ${h.load} ${h.grain ? 'food' : 'timber'} to the ${world.getBuilding(h.drop)?.type === 'woodcutter' ? 'woodcutters' : 'Town Hall'}`;
    case 'lay': return h.grain ? 'Laying down grain' : 'Laying down a log';
    default: return h.grain ? 'Going for grain' : 'Going for a log';
  }
}

/** What a civil unit is doing, for its card: Idle, Moving, Farming, Woodcutting, Mining, Studying, Building... */
export function jobLabel(world: World, sq: Squad): string {
  if (sq.migrationCity !== undefined) {
    const j = world.getCity(sq.migrationCity)?.migration;
    if (!j) return 'Moving camp';
    if (j.start?.waits) return 'Pick a place · ' + Math.ceil(j.deadline - world.time) + ' s';
    const distance = Math.ceil(Math.hypot(sq.anchor.x-j.arrival.x, sq.anchor.z-j.arrival.z));
    return j.unpack < 6 ? 'Unpacking · ' + Math.ceil(j.unpack) + ' s' : 'Moving camp · ' + distance + ' m';
  }
  if (sq.autoScout) return 'Scouting';
  const job = sq.job;
  if (sq.hauls) return haulStatus(world, sq);
  if (job === null) return sq.moving ? 'Moving' : 'Idle';
  if (job.kind === 'trade') {
    // An allied city's route (Trade Routes, play-test round 12).
    const route = routeById(world, job.route);
    if (route) {
      const city = world.getCity(route.to);
      if (city?.freeCity) return 'Trading · ' + city.name;
    }
    return route !== undefined && isAllyRoute(world, route) ? 'Trading with ally' : 'Trading';
  }
  if (job.kind === 'rare') return 'Trading rare goods';
  const b = world.getBuilding(job.building);
  if (job.kind === 'build') return b && b.state === 'done' ? 'Repairing' : 'Building';
  if (!b) return 'Working';
  switch (b.type) {
    case 'farm':
      return sq.type.nation === 'mongols' ? 'Herding' : 'Farming';
    case 'woodcutter':
      return 'Woodcutting';
    case 'mine':
      return 'Mining';
    case 'university':
      return 'Studying';
    default:
      return 'Working';
  }
}

/**
 * The state icon of a squad tile: retreating beats charging beats engaged beats out of supply (round 10b:
 * it fights worse until a wagon, fort, depot or own land supplies it); '' when ready.
 */
export type TileState = 'retreating' | 'charging' | 'engaged' | 'noSupply' | '';

export function tileState(sq: Squad): TileState {
  if (sq.retreating) return 'retreating';
  if (sq.charging) return 'charging';
  if (sq.engaged) return 'engaged';
  if (sq.supplyCut > 0) return 'noSupply';
  return '';
}

/**
 * The formation word of a squad card: 'testudo' while a Roman squad stands in its shield block
 * (Squad.testudo, play-test round 8), else 'tight' or 'loose'.
 */
export function formationLabel(sq: Squad): string {
  if (sq.testudo) return 'testudo';
  return sq.formation === 'tight' ? 'tight' : 'loose';
}

/** Colour band of a tile's soldiers bar. */
export type HealthTone = 'ok' | 'mid' | 'low';

export function healthTone(alive: number, size: number): HealthTone {
  const f = size > 0 ? alive / size : 0;
  return f > 0.6 ? 'ok' : f > 0.3 ? 'mid' : 'low';
}

/** Tooltip line of a squad out of supply (round 10b). */
export const OUT_OF_SUPPLY_TIP = 'Out of supply: fights worse. Bring a supply wagon or go back to own land.';

/** Tooltip line of a general his guard screens (round 10b, sim/combat/screen.ts). */
export const GUARDED_TIP = `Guarded: no enemy can target him while his troops stand within ${GENERAL_SCREEN_RADIUS} m. Kill his guard first.`;

/**
 * Tooltip of a squad tile: "Name: Nation (enemy)", then soldiers, wounded, kills and rank, then the state,
 * the formation or job and the stance, then the click help (own squads only).
 */
export function tileTip(sq: Squad, nationName: string, enemy: boolean, job: string | null, showClickHelp = true): string {
  const alive = aliveCount(sq);
  const wounded = woundedCount(sq);
  const kills = Math.max(0, Math.floor(sq.kills));
  const rank = rankOf(sq);
  const head = `${sq.name}${sq.type.unique ? ' (unique)' : ''}: ${sq.type.name}, ${nationName}${enemy ? ', enemy' : ''}`;
  const camp = sq.migrationCity !== undefined;
  const stats = [camp ? `${alive} / ${sq.soldiers.length} wagons` : `${alive} / ${sq.type.squadSize} soldiers`];
  if (wounded > 0) stats.push(`${wounded} wounded`);
  if (sq.type.role === 'military') {
    stats.push(`${kills} ${kills === 1 ? 'kill' : 'kills'}`);
    stats.push(RANK_NAMES[rank]!);
  }
  const lines = [head, stats.join(', '), camp ? 'Escort these wagons to the rally flag. The camp unpacks automatically.'
    : sq.hauls ? 'It carries logs by itself, 30 timber a trip, to the nearest Woodcutter Camp or the Town Hall. Right-click a camp or a wood to send it there, or a farm and it carries grain, 30 food a trip.' : unitRoleText(sq.type)];
  if (job !== null) lines.push(job);
  else lines.push(`${squadState(sq)}, ${formationLabel(sq)} formation${testudoNeedsGeneral(sq) ? ' (testudo needs a general)' : ''}, ${STANCE_LABEL[sq.stance]}`);
  if (job === null && sq.supplyCut > 0) lines.push(OUT_OF_SUPPLY_TIP);
  if (job === null && screened(sq)) lines.push(GUARDED_TIP);
  if (!enemy && sq.type.line === 'gunpowder') {
    lines.push('The front rank kneels after firing. The rear fires over it, then both reload.');
    lines.push('Bayonets defend the line in melee. Plug Bayonets adds bracing against charges.');
  }
  if (!enemy && showClickHelp) lines.push('Click: select only this squad. Shift+click: remove it.');
  return lines.join('\n');
}
