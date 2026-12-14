// Weapon lookups for event consumers (effects and audio). Plain TypeScript.

import { RANGED, type ProjectileKind, type RangedWeaponDef } from '../../data/weapons';

const BY_ID = RANGED as Readonly<Record<string, RangedWeaponDef | undefined>>;

/** What a ranged weapon id (a 'shot' event's `weapon`) fires, or null for an unknown id. */
export function projectileOf(weapon: string): ProjectileKind | null {
  return BY_ID[weapon]?.projectile ?? null;
}

/** Siege stone radius (m) when the shooter's weapon is not known (a trebuchet's). */
export const STONE_RADIUS = 0.3;

/**
 * Radius (m) of the stone a siege weapon throws: traction throwers sling small stones, counterweight
 * trebuchets big ones and the Warwolf a huge one. Scales the boulder, its dust and its shake.
 */
export function stoneRadiusOf(weapon: string): number {
  switch (weapon) {
    case 'stone_thrower':
      return 0.2;
    case 'trebuchet':
      return STONE_RADIUS;
    case 'warwolf':
      return 0.45;
    default:
      return STONE_RADIUS;
  }
}
