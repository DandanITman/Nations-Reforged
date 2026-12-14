// Line upgrades (docs/TECH.md section 22.2, GDD 4): when the player's age allows a newer unit in a
// line, the upgrade costs 3 x half the new unit's cost. Every squad of the line swaps to the new
// type in place (same soldiers alive, new spacing and weapons) and new training uses it.
// Play-test round 12: the upgrade is researched like a tech (research item 'line:<line>') at a
// building that trains the line; the swap happens when that research finishes (research.ts).

import { copy } from '../../core/math';
import type { Cost } from '../../data/resources';
import type { NationId } from '../../data/nations';
import { EXTRA_UNITS, keptOf, ROSTER, unitForAge } from '../../data/roster';
import { getUnitType, type UnitLine } from '../../data/units';
import { RANGED } from '../../data/weapons';
import { motionOf, syncLayout } from '../units/motion';
import { assignSlots } from '../units/slots';
import type { Squad } from '../types';
import type { World } from '../World';
import { effectiveType, nationOf, scaleCost } from './players';
import { econOf } from './state';
import { LINE_UPGRADE_FACTOR, LINE_UPGRADE_TIME } from './tuning';

/** Extras (rams, the Warwolf) share the siege line but are never line-upgraded (TECH 23.1). */
const EXTRAS: ReadonlySet<string> = new Set(EXTRA_UNITS.map((e) => e.id));

/** Research ids of line upgrades start with this ('line:spear'). */
export const LINE_RESEARCH = 'line:';

/** Research id of `line`'s upgrade. */
export const lineResearchId = (line: UnitLine): string => `${LINE_RESEARCH}${line}`;

/** The line a research id upgrades, or null when it is no line upgrade. */
export function lineOfResearch(id: string): UnitLine | null {
  return id.startsWith(LINE_RESEARCH) ? (id.slice(LINE_RESEARCH.length) as UnitLine) : null;
}

export interface LineUpgrade {
  /** The unit the line becomes. */
  typeId: string;
  cost: Cost;
  /** Research time (s) for this player now. */
  time: number;
}

/** The upgrade on offer for a player's line, or null when the line is up to date or has no unit yet. */
export function lineUpgradeFor(world: World, player: number, line: UnitLine): LineUpgrade | null {
  const ps = world.player(player);
  const cur = ps.lineUnit[line];
  if (cur === undefined) return null;
  const next = unitForAge(nationOf(world, player), line, ps.age);
  if (next === null || next === cur) return null;
  const type = getUnitType(next);
  return { typeId: next, cost: scaleCost(type.cost, LINE_UPGRADE_FACTOR), time: lineUpgradeTime(world, player, type.age) };
}

/** Research time (s) of an upgrade to a unit of age `age` (research speed from Science shortens it). */
function lineUpgradeTime(world: World, player: number, age: number): number {
  const i = Math.min(LINE_UPGRADE_TIME.length, Math.max(1, age)) - 1;
  return LINE_UPGRADE_TIME[i]! * (econOf(world).players[player]?.fx.researchMul ?? 1);
}

/** Swap a squad to another unit type in place: living soldiers stay, the layout, gun and name follow. */
export function retype(world: World, sq: Squad, typeId: string): void {
  const type = effectiveType(world, sq.owner, typeId);
  sq.type = type;
  sq.name = world.squadName(sq.owner, type);
  sq.files = Math.max(1, type.files);
  if (type.gun !== null && sq.gun === null) {
    const setupLeft = type.ranged !== null ? RANGED[type.ranged].setup : 0;
    sq.gun = { pos: copy(sq.anchor), prevPos: copy(sq.anchor), facing: sq.facing, prevFacing: sq.facing, deployed: false, setupLeft, firedAt: -1 };
  } else if (type.gun === null) {
    sq.gun = null;
  }
  const m = motionOf(sq);
  m.layoutCount = -1;
  syncLayout(sq, m);
  assignSlots(sq, sq.anchor.x, sq.anchor.z, sq.facing);
  sq.moving = true;
  m.settle = 0;
}

/** True when `typeId` is in the player's nation's roster row for `line` (the units an upgrade replaces). */
function inRow(nation: NationId, line: UnitLine, typeId: string): boolean {
  return ROSTER[nation][line]?.includes(typeId) === true;
}

/**
 * Finish a line upgrade (its research is done; the price was paid when it was queued). Units outside the nation's roster row
 * (a city-state's unique unit, a joined garrison of another nation) keep their type, and so do kept
 * units (KEPT_UNITS: horse archers stay horse archers, round 10b B5).
 */
export function applyLineUpgrade(world: World, player: number, line: UnitLine, typeId: string): void {
  const ps = world.player(player);
  const nation = nationOf(world, player);
  for (const sq of world.squads) {
    if (sq.owner !== player || sq.destroyed || sq.type.role !== 'military' || sq.type.line !== line) continue;
    if (EXTRAS.has(sq.type.id) || keptOf(sq.type.id) !== undefined || !inRow(nation, line, sq.type.id)) continue;
    if (sq.type.id !== typeId) retype(world, sq, typeId);
  }
  ps.lineUnit[line] = typeId;
  // Queued and repeating training of the line comes out as the new unit.
  for (const b of world.buildings) {
    if (b.owner !== player) continue;
    for (const item of b.queue) if (isLine(item.typeId, line, nation)) item.typeId = typeId;
    if (b.repeat !== null && isLine(b.repeat, line, nation)) b.repeat = typeId;
  }
  world.events.push({ kind: 'lineUpgraded', owner: player, line, typeId }, world.tick);
}

function isLine(typeId: string, line: UnitLine, nation: NationId): boolean {
  if (EXTRAS.has(typeId) || keptOf(typeId) !== undefined) return false;
  const t = getUnitType(typeId);
  return t.role === 'military' && t.line === line && inRow(nation, line, typeId);
}
