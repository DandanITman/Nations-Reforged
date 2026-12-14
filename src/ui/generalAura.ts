// The general's aura as the player sees it (play-test round 12: "general range should be visible in
// army"). Which general's aura the selection stands for, how many squads of his army stand in it, the
// army panel's aura line, and the general skill button the pointer is over (its radius replaces the
// aura ring on the ground while it shows). Plain functions over sim data and a small hover note per
// selection: no DOM, no three.js.
// The count follows the sim's own rule (sim/generals aura): a squad's anchor within GENERAL_AURA.radius
// of the general's first living man; squads in shelter are left out, and a sheltered general has none.

import { GENERAL_AURA, GENERAL_SKILLS, type GeneralSkill } from '../data/armies';
import { hasGeneral } from '../input/armyCommand';
import type { Army, Soldier, Squad } from '../sim/types';
import type { World } from '../sim/World';
import { selectedGeneral } from './armyText';

/** The aura of one army's general, as the ring and the army panel show it. */
export interface AuraView {
  army: Army;
  general: Squad;
  /** The general's first living man: the aura's centre in the sim. */
  lead: Soldier;
  /** Aura radius (m), from GENERAL_AURA. */
  radius: number;
  /** The army's squads on the field, the general left out, and how many of them stand in the aura. */
  total: number;
  inRange: number;
  /** The general is in shelter: no aura until he comes out. */
  sheltered: boolean;
}

/** First living soldier, or undefined. */
function leadOf(sq: Squad): Soldier | undefined {
  const s = sq.soldiers;
  for (let i = 0; i < s.length; i++) if (s[i]!.alive) return s[i];
  return undefined;
}

/** The aura of `army`'s general, or null when it has no living general. */
export function auraView(world: World, army: Army): AuraView | null {
  if (!hasGeneral(world, army)) return null;
  const general = world.getSquad(army.general)!;
  const lead = leadOf(general);
  if (lead === undefined) return null;
  const radius = GENERAL_AURA.radius;
  const sheltered = general.garrison >= 0;
  const r2 = radius * radius;
  const gx = lead.pos.x;
  const gz = lead.pos.z;
  let total = 0;
  let inRange = 0;
  const ids = army.squads;
  for (let i = 0; i < ids.length; i++) {
    const s = world.getSquad(ids[i]!);
    if (s === undefined || s.destroyed || s === general || s.garrison >= 0) continue;
    total++;
    if (sheltered) continue;
    const dx = s.anchor.x - gx;
    const dz = s.anchor.z - gz;
    if (dx * dx + dz * dz <= r2) inRange++;
  }
  return { army, general, lead, radius, total, inRange, sheltered };
}

/**
 * The aura the selection stands for: the selected own general's (else the general of the army the
 * selected squads belong to), when he leads an army. Null otherwise: a general in no army has no aura.
 */
export function selectedAura(world: World, selected: Iterable<number>, player: number): AuraView | null {
  const g = selectedGeneral(world, selected, player);
  if (g === null || g.army < 0) return null;
  const a = world.getArmy(g.army);
  if (a === undefined || a.general !== g.id || a.owner !== player) return null;
  return auraView(world, a);
}

/** Squads of the army outside the aura (0 while the general is in shelter: the panel says so instead). */
export function auraOutside(v: AuraView): number {
  return v.sheltered ? 0 : v.total - v.inRange;
}

/** The army panel's short aura line, for example "Aura 35 m: 6/9 in range". */
export function auraLine(v: AuraView): string {
  if (v.sheltered) return `Aura ${v.radius} m: off, in shelter`;
  if (v.total === 0) return `Aura ${v.radius} m`;
  return `Aura ${v.radius} m: ${v.inRange}/${v.total} in range`;
}

/** The aura line's tooltip: what the aura does and who is outside it. */
export function auraTitle(v: AuraView): string {
  const does = `General's aura: squads of ${v.army.name} within ${v.radius} m of the general fight better (melee skill +${Math.round(GENERAL_AURA.skill * 100)} percent, aim +${Math.round((GENERAL_AURA.accuracy - 1) * 100)} percent).`;
  if (v.sheltered) return `${does}\nThe general is in shelter, so no squad has it now.`;
  if (v.total === 0) return `${does}\nThe army has no other squads on the field.`;
  const out = auraOutside(v);
  const where = `${v.inRange} of ${v.total} squads in range.`;
  return out > 0 ? `${does}\n${where} ${out} outside: bring them closer to the general.` : `${does}\n${where}`;
}

/** The general skill button the pointer is over, per selection (the ring shows its radius). */
const hovers = new WeakMap<object, GeneralSkill>();

/** Note (or clear with null) the skill button under the pointer. `owner` is the game's Selection. */
export function setAuraHover(owner: object, skill: GeneralSkill | null): void {
  if (skill === null) hovers.delete(owner);
  else hovers.set(owner, skill);
}

/** The skill button under the pointer, or null. */
export function auraHover(owner: object): GeneralSkill | null {
  return hovers.get(owner) ?? null;
}

/**
 * Radius (m) of the hovered skill's ring, or 0 when the aura ring stays: no skill hovered, a skill
 * with no radius (Forced March), or one whose radius is the aura's own.
 */
export function hoverRadius(v: AuraView, skill: GeneralSkill | null): number {
  if (skill === null) return 0;
  const r = GENERAL_SKILLS[skill].radius;
  return r > 0 && r !== v.radius ? r : 0;
}
