// One colour per army (docs/TECH.md section 24.7) for its dotted planned path, readable on grass, sand,
// water and the strategic map, and clear of the attack red. The armies bar can use the same colours.

import type { Army } from '../../sim/types';

/** Light, saturated colours in army order (ARMY.maxArmies is 9). */
export const ARMY_COLORS: readonly number[] = [
  0xffd23f, // gold
  0x56c8ff, // sky
  0xff7ac8, // pink
  0x9cff5a, // lime
  0xffa347, // orange
  0xc79bff, // lilac
  0x4dffd2, // teal
  0xf2f2e6, // white
  0xffef8a, // pale yellow
];

/**
 * Colour of an army, stable for its whole life. It comes from the number in its name ("3rd Army" is the
 * third colour): the sim gives each army of a player the lowest free number, so a player's live armies
 * never share a colour (army ids are shared by every player, so they would). Ids are the fallback.
 */
export function armyColor(army: Pick<Army, 'id' | 'name'>): number {
  const n = ARMY_COLORS.length;
  const k = parseInt(army.name, 10);
  const i = Number.isFinite(k) && k > 0 ? k - 1 : army.id - 1;
  return ARMY_COLORS[((i % n) + n) % n]!;
}
