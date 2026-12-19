// The train and research tiles of the building panel (play-test round 8, Age of Empires 4 style): a tight
// grid of square tiles. Each tile shows its icon, age pips top left, the hotkey bottom right, a queue count
// top right and the repeat mark bottom left. The building dock highlights generals and line upgrades
// separately from ordinary units and research. Cost, time and population live in the tooltip. Plain data first (the tests
// read it), then the small DOM pieces BuildingPanel adds to a tile.

import { isSimpleRoster, unitForAge } from '../data/roster';
import type { TechDef } from '../data/techs';
import type { UnitTypeDef } from '../data/units';
import { trainProblem, unitCost } from '../sim/economy';
import type { ProductionQueues } from '../sim/economy/production';
import { unitRoleText } from './unitRoleText';
import type { World } from '../sim/World';
import type { Building, PlayerState } from '../sim/types';
import { el } from './dom';
import { ageName, costText, formatDuration, MAX_AGE, needsAgeText, shortfallText, trainTimeFor } from './econText';
import { svgSpan } from './panelKit';
import type { TrainEntry } from './trainList';

/** Unit tiles (warm bronze) or upgrade and research tiles (teal). */
export type TileKind = 'unit' | 'research';

/** What a tile shows besides its icon and name. */
export interface TileSpec {
  kind: TileKind;
  /** The age the unit or tech belongs to (its pips). */
  age: number;
  /** Unique unit: a gold rim. */
  unique: boolean;
  /** Its age is not reached yet: a lock and a dim tile. */
  locked: boolean;
  /** Hotkey code, or '' for none (shown bottom right). */
  key: string;
}

/** Colour class of each kind. */
export const TILE_CLASS: Readonly<Record<TileKind, string>> = { unit: 'bp-unit', research: 'bp-tech' };

/** Ages up to this show as dots; later ages show their Roman numeral (dots would not fit). */
export const PIP_DOTS_MAX = 5;

/** The class list of a tile: base, colour, gold rim, lock. */
export function tileClass(spec: Pick<TileSpec, 'kind' | 'unique' | 'locked'>): string {
  let c = `bp-tile ${TILE_CLASS[spec.kind]}`;
  if (spec.unique) c += ' bp-unique';
  if (spec.locked) c += ' bp-locked';
  return c;
}

/** 1 to 8 as I to VIII. */
export function romanNumeral(n: number): string {
  const v = Math.max(1, Math.min(MAX_AGE, Math.round(n)));
  return ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][v - 1]!;
}

/** The pips of an age: `dots` filled dots, or (past PIP_DOTS_MAX) no dots and the numeral. */
export function agePips(age: number): { dots: number; numeral: string } {
  const a = Math.max(1, Math.min(MAX_AGE, Math.round(age)));
  return a <= PIP_DOTS_MAX ? { dots: a, numeral: '' } : { dots: 0, numeral: romanNumeral(a) };
}

/** A train tile: its unit's age (or the age that unlocks it, when later), unique rim, lock. */
export function unitTileSpec(entry: TrainEntry, key: string): TileSpec {
  return {
    kind: 'unit',
    age: Math.max(1, entry.type.age, entry.unlock),
    unique: entry.type.unique,
    locked: entry.unlock > 0,
    key: entry.unlock > 0 ? '' : key,
  };
}

/** A line upgrade tile: research colour, the new unit's age. */
export function lineUpgradeSpec(type: UnitTypeDef, key: string): TileSpec {
  return { kind: 'research', age: Math.max(1, type.age), unique: type.unique, locked: false, key };
}

/** A research tile: its tech's first age, locked while the player is younger. */
export function techTileSpec(tech: TechDef, ps: PlayerState, key: string): TileSpec {
  return { kind: 'research', age: Math.max(1, tech.minAge), unique: false, locked: ps.age < tech.minAge, key };
}

/** The age-up tile: the next age's pips. */
export function ageTileSpec(next: number, key: string): TileSpec {
  return { kind: 'research', age: next, unique: false, locked: false, key };
}

/** How many of `typeId` wait in `b`'s queue (the tile's count badge). */
export function queuedCount(b: Building, typeId: string): number {
  let n = 0;
  for (const q of b.queue) if (q.typeId === typeId) n++;
  return n;
}

/**
 * Why a train tile is greyed ('' when it can train): a later age, the queue, the sim's own rule (limits,
 * the building), then the price. The population cap is only a warning: the queue takes the unit and waits.
 */
export function trainBlockReason(world: World, b: Building, type: UnitTypeDef, unlock: number, queueMax: number, queues: ProductionQueues = world): string {
  if (unlock > 0) return needsAgeText(unlock);
  const cur = queues.getBuilding(b.id);
  if (!cur || cur.state !== 'done') return 'Not built yet';
  if (cur.queue.length >= queueMax) return 'Queue is full';
  const problem = trainProblem(world, cur, type.id, queues.buildings);
  if (problem !== '') return problem;
  return shortfallText(unitCost(world, cur.owner, type, cur), queues.player(cur.owner).resources);
}

/**
 * A train tile's tooltip: name and role, then price, time, population and age, and
 * what clicks do. HudTip shows the name bold and the rest as lines; the greyed reason is added below.
 * `seconds` is the sim's real time at this building when known (round 10b: the Castra trains faster).
 */
export function trainTip(type: UnitTypeDef, ps: PlayerState, age: number, shiftCount: number, seconds?: number, cost = type.cost): string {
  const auto = isSimpleRoster(type.nation) && type.role === 'military' && !type.special &&
    unitForAge(type.nation, type.line, MAX_AGE) !== type.id;
  const unique = type.unique ? ' (unique)' : '';
  const time = formatDuration(seconds ?? trainTimeFor(ps, type.trainTime));
  return (
    `${type.name}${unique}: ${unitRoleText(type)}\n` +
    `${costText(cost)} · ${time}\n${type.pop} population. ${ageName(age)}.\n` +
    (auto ? 'Upgrades automatically as you advance.\n' : '') +
    `Click to train (Shift: ${shiftCount}). Right click to repeat.`
  );
}

/** A small padlock (16 by 16 view box). */
export const LOCK_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
  '<path d="M5 7V5.2a3 3 0 0 1 6 0V7" fill="none" stroke="currentColor" stroke-width="1.7"/>' +
  '<rect x="3" y="7" width="10" height="7.4" rx="1.4" fill="currentColor"/></svg>';

/**
 * Add the corner marks of `spec` to a tile: the age pips (top left), the padlock when locked (bottom left)
 * and a hidden count badge (top right). The hotkey cap the tile already has moves to the bottom right in CSS.
 */
export function dressTile(root: HTMLElement, spec: TileSpec): { count: HTMLSpanElement } {
  const pips = el('span', 'bp-pips');
  const p = agePips(spec.age);
  if (p.numeral !== '') pips.append(el('span', 'bp-pip-num', p.numeral));
  for (let i = 0; i < p.dots; i++) pips.append(el('span', 'bp-pip'));
  root.append(pips);
  if (spec.locked) root.append(svgSpan('bp-lock', LOCK_ICON));
  const count = el('span', 'bp-count');
  count.hidden = true;
  root.append(count);
  return { count };
}
