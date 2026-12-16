// Text and state for the armies bar, the army order menu and the general skill buttons (docs/TECH.md
// sections 24.2, 24.3 and 24.7, GDD 10): the order entries with their help and why each is greyed, which
// army or general the selection stands for, skill cooldowns and auto-cast switches, why the squad bar's
// Retreat is greyed (TECH 32), and why Make Army is greyed. Plain functions over sim data, no DOM.

import { ARMY, ARMY_ORDERS, DOCTRINES, GENERAL_SKILLS, RETREATING, type ArmyOrderKind, type GeneralSkill } from '../data/armies';
import { armiesOf, armyOrderProblem, hasGeneral, sendAllProblem } from '../input/armyCommand';
import { cityKnown, makeOrder, TARGET_MODE, type TargetMode } from '../input/armyTargets';
import { leadsArmies } from '../data/units';
import { supportsSite } from '../data/militarySites';
import { canRetreat, conquerPlanText } from '../sim/armies';
import { defendNote } from '../sim/armies/orders/defend';
import { hostile } from '../sim/cities';
import { campOf } from '../sim/camps';
import { skillCooldown, skillProblem } from '../sim/generals';
import { nationFx } from '../sim/nations';
import type { Army, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { formatDuration } from './econText';

/** One button of the order menu (Front Line has a hold and a push button). */
export interface OrderEntry {
  kind: ArmyOrderKind;
  push: boolean;
  name: string;
  help: string;
  needsGeneral: boolean;
  mode: TargetMode;
}

/** The order menu in ARMY_ORDERS order, Front Line split into Hold and Push. */
export const ORDER_ENTRIES: readonly OrderEntry[] = (() => {
  const out: OrderEntry[] = [];
  for (const def of Object.values(ARMY_ORDERS)) {
    const base = { kind: def.kind, help: def.help, needsGeneral: def.needsGeneral, mode: TARGET_MODE[def.kind] };
    if (def.kind === 'frontLine') {
      out.push({ ...base, push: false, name: 'Front Line: Hold', help: `${def.help} Hold mode keeps the line.` });
      out.push({ ...base, push: true, name: 'Front Line: Push', help: `${def.help} Keep advancing and engage enemies in the way, even when outnumbered. Order Retreat to break off.` });
    } else {
      out.push({ ...base, push: false, name: def.name });
    }
  }
  return out;
})();

/** True when the player knows of a hostile city that is not in ruins. */
function knownEnemyCity(world: World, player: number): boolean {
  for (const c of world.cities) if (!c.ruined && hostile(world, player, c.owner) && cityKnown(world, player, c)) return true;
  return false;
}

/** True when the player has a city that is not in ruins. */
export function ownCity(world: World, player: number): boolean {
  for (const c of world.cities) if (c.owner === player && !c.ruined) return true;
  return false;
}

/** Why an order of this kind cannot be given now, before its target is picked ('' when it can). Map-wide checks. */
function mapReason(world: World, player: number, e: OrderEntry): string {
  switch (e.mode) {
    case 'region':
      return world.map.regions.length === 0 ? 'This map has no regions' : '';
    case 'city':
      if (e.kind === 'defendCity') return ownCity(world, player) ? '' : 'You have no city to defend';
      return knownEnemyCity(world, player) ? '' : 'No enemy city found yet';
    case 'cities':
      return knownEnemyCity(world, player) ? '' : 'No enemy city found yet';
    case 'point':
      return world.objectives.length === 0 ? 'No objectives on this map' : '';
    default:
      return '';
  }
}

/**
 * Why an entry is greyed for `army` ('' when it can be clicked): no squads, a smart order without a general,
 * nothing to aim it at, nothing to escort, then (for orders without a target) the sim's orderProblem. Orders
 * with a target ask the sim once the target is picked.
 */
export function orderEntryReason(world: World, army: Army, e: OrderEntry): string {
  if (army.squads.length === 0) return 'The army has no squads';
  if (army.order.kind === 'retreat') return e.kind === 'retreat' ? 'Already retreating' : RETREATING;
  if (e.needsGeneral && !hasGeneral(world, army)) return 'Needs a general';
  const map = mapReason(world, army.owner, e);
  if (map !== '') return map;
  if (e.mode === 'squad') {
    let any = false;
    for (const sq of world.squads) if (sq.owner === army.owner && sq.army !== army.id && !sq.destroyed) any = true;
    if (!any) return 'Nothing to escort';
  }
  if (e.mode === 'none') {
    const order = makeOrder(e.kind, e.push, { mode: 'none' });
    if (order) return armyOrderProblem(world, army, order);
  }
  return '';
}

/** Why an entry of the Send All menu is greyed ('' when at least one army can take it). */
export function sendAllEntryReason(world: World, player: number, e: OrderEntry): string {
  const armies = armiesOf(world, player);
  if (armies.length === 0) return 'You have no armies';
  if (e.mode === 'none') {
    const order = makeOrder(e.kind, e.push, { mode: 'none' });
    if (order) return sendAllProblem(world, player, order);
  }
  let first = '';
  for (const a of armies) {
    const why = orderEntryReason(world, a, e);
    if (why === '') return '';
    if (first === '') first = why;
  }
  return first;
}

/** True when `army` is following `e` now (the lit button). */
export function entryActive(army: Army, e: OrderEntry): boolean {
  const o = army.order;
  if (o.kind !== e.kind) return false;
  return o.kind !== 'frontLine' || o.push === e.push;
}

/**
 * The army the selection stands for: every selected own squad belongs to it (a subset is fine). Null for
 * an empty selection, squads outside armies, or squads of several armies.
 */
export function selectedArmy(world: World, selected: Iterable<number>, player: number): Army | null {
  let army = -1;
  for (const id of selected) {
    const sq = world.getSquad(id);
    if (!sq || sq.owner !== player) continue;
    if (sq.army < 0 || (army >= 0 && sq.army !== army)) return null;
    army = sq.army;
  }
  if (army < 0) return null;
  const a = world.getArmy(army);
  return a && a.owner === player ? a : null;
}

/** True for a squad that leads an army: a general, or a hero (play-test round 10). */
export const isGeneral = (sq: Squad): boolean => leadsArmies(sq.type);

/** The general the skill buttons are for: the first selected own general, else the selected army's general. */
export function selectedGeneral(world: World, selected: Iterable<number>, player: number): Squad | null {
  let first: Squad | null = null;
  for (const id of selected) {
    const sq = world.getSquad(id);
    if (sq && sq.owner === player && isGeneral(sq) && !sq.destroyed && (first === null || sq.id < first.id)) first = sq;
  }
  if (first) return first;
  const a = selectedArmy(world, selected, player);
  if (!a || !hasGeneral(world, a)) return null;
  return world.getSquad(a.general) ?? null;
}

/** The skills in button order. */
export const SKILL_ORDER: readonly GeneralSkill[] = ['rally', 'inspire', 'forcedMarch', 'siegeCamp', 'nagashino'];

/** Strike Camp: the Siege Camp button while the general has a camp (play-test round 5). */
export const STRIKE_CAMP = { name: 'Strike Camp', help: 'Take the camp down now. Pitch a new one when the skill is ready.' };

export interface SkillView {
  skill: GeneralSkill;
  name: string;
  help: string;
  /** Seconds until ready (0 ready). */
  left: number;
  /** Why the button is greyed ('' when it can be cast). */
  reason: string;
  /** Auto-cast switch of the general's army, or null when the general is in no army (or the skill has none). */
  auto: boolean | null;
  /** Siege Camp: the general has a camp, so the button strikes it. */
  strike: boolean;
  /** The general has this skill at all (play-test round 10b: Nagashino Volley only once Japan researched it). */
  shown: boolean;
}

/**
 * The skill buttons of a general: cooldown, why greyed (the cooldown, the general's state, then the sim's
 * own rule, such as Forced March needing an army), and its army's auto-cast switch.
 */
export function skillViews(world: World, general: Squad): SkillView[] {
  const army = general.army >= 0 ? world.getArmy(general.army) : undefined;
  return SKILL_ORDER.map((skill) => {
    const def = GENERAL_SKILLS[skill];
    const cd = skillCooldown(world, general.id, skill);
    const strike = skill === 'siegeCamp' && campOf(world, general.id) !== undefined;
    let reason = '';
    if (cd < 0) reason = 'Not a general';
    else if (strike) reason = '';
    else if (cd > 0) reason = `Ready in ${formatDuration(cd)}`;
    else if (general.retreating) reason = 'The general is retreating';
    else if (general.garrison >= 0) reason = 'The general is in shelter';
    else reason = skillProblem(world, general, skill) ?? '';
    return {
      skill,
      name: strike ? STRIKE_CAMP.name : def.name,
      help: strike ? STRIKE_CAMP.help : def.help,
      left: Math.max(0, cd),
      reason,
      auto: army && skill !== 'siegeCamp' && skill !== 'nagashino' ? army.autoSkills[skill] : null,
      strike,
      shown: skill === 'siegeCamp' ? strike || supportsSite(general.type.nation, 'siege_camp')
        : skill !== 'nagashino' || nationFx(world, general.owner).nagashino,
    };
  });
}

/**
 * Why the squad bar's Retreat is greyed for these squads ('' when it can be pressed): no military squad,
 * every one already retreating, or no own city to run to.
 */
export function retreatReason(world: World, player: number, squads: readonly Squad[]): string {
  let any = false;
  let can = false;
  for (const sq of squads) {
    if (sq.owner !== player || sq.destroyed || sq.garrison >= 0) continue;
    if (sq.type.role !== 'military' && sq.type.role !== 'supply') continue;
    any = true;
    if (canRetreat(sq)) can = true;
  }
  if (!any) return 'Select military squads first';
  if (!can) return 'Already retreating';
  return ownCity(world, player) ? '' : 'No city to fall back to';
}

/**
 * Own squads of the selection that can go into an army, in id order: military squads, supply wagons and priests (play-test
 * round 10: they march with the army and heal it). Not other civil units, not sheltered, alive.
 */
export function armyCandidates(world: World, selected: Iterable<number>, player: number): number[] {
  const out: number[] = [];
  for (const id of selected) {
    const sq = world.getSquad(id);
    if (!sq || sq.owner !== player || (sq.type.role !== 'military' && sq.type.role !== 'supply' && sq.type.role !== 'priest') || sq.destroyed || sq.garrison >= 0) continue;
    out.push(sq.id);
  }
  return out.sort((a, b) => a - b);
}

/** Why Make Army is greyed ('' when it can be pressed). */
export function makeArmyReason(world: World, selected: Iterable<number>, player: number): string {
  const ids = armyCandidates(world, selected, player);
  // Priests go with an army; they do not make one on their own.
  if (!ids.some((id) => world.getSquad(id)?.type.role === 'military')) return 'Select military squads first';
  // Moving every squad of one army into a new one only renames it.
  const a = selectedArmy(world, ids, player);
  if (a && a.squads.every((id) => ids.includes(id))) return 'They are an army already';
  if (armiesOf(world, player).length >= ARMY.maxArmies) return `At most ${ARMY.maxArmies} armies`;
  return '';
}

/** Living soldiers of an army's squads. */
export function armySoldiers(world: World, army: Army): number {
  let n = 0;
  for (const id of army.squads) {
    const sq = world.getSquad(id);
    if (!sq) continue;
    for (const so of sq.soldiers) if (so.alive) n++;
  }
  return n;
}

/** The army's squads that still exist (its general included), for selecting it. */
export function armySquadIds(world: World, army: Army): number[] {
  const out: number[] = [];
  for (const id of army.squads) if (world.getSquad(id)) out.push(id);
  if (army.general >= 0 && !out.includes(army.general) && world.getSquad(army.general)) out.push(army.general);
  return out;
}

/** Short state text for an army chip: its label, else its order's name. */
export function armyStateText(army: Army): string {
  if (army.label !== '') return army.label;
  return army.order.kind === 'none' ? 'Idle' : ARMY_ORDERS[army.order.kind].name;
}

/** Tooltip of an army chip. */
export function armyTitle(world: World, army: Army): string {
  const lines = [
    `${army.name}: ${army.squads.length} squads, ${armySoldiers(world, army)} soldiers`,
    hasGeneral(world, army) ? 'Led by a general' : 'No general (smart orders need one)',
    `${DOCTRINES[army.doctrine].name}. ${armyStateText(army)}`,
  ];
  // Conquer City and Siege: the step of the plan the army is on (play-test round 8).
  const plan = conquerPlanText(world, army);
  if (plan !== '') lines.push(plan);
  // Defend City: why it sallies or holds the walls (play-test round 8).
  const why = defendNote(world, army.id);
  if (why !== '') lines.push(why);
  lines.push('Click to select, double click to jump there. Right click adds the selected squads.');
  return lines.join('\n');
}
