// Squad HP and counters (play-test round 13, Rise of Nations style). Every squad fights from one HP
// pool of alive men x hpPerMan (sim/combat/health.ts); a hit takes weapon damage x the counter below x
// armour (x shield, x rear or flank) off it. Counters go by unit class, so each unit line has a job:
// spears stop horse, horse rides down archers, guns and siege crews, archers thin light foot, guns
// punch through armour and horse, cannons and siege engines smash big blocks, and foot that reaches
// missile men cuts them down.

import { GENERAL_TOUGHNESS } from './armies';
import type { UnitTypeDef } from './units';

/** Counter class of a unit type. */
export type UnitClass =
  /** Spear and pike foot. */
  | 'spear'
  /** Other melee foot (shock infantry, engineers). */
  | 'foot'
  /** Bows, slings, javelins and fire pots on foot. */
  | 'archer'
  /** Gunpowder foot. */
  | 'gun'
  /** Horse and chariots (horse archers too). */
  | 'cav'
  /** Field guns, bombards and siege engine crews. */
  | 'siege'
  /** Citizens, scholars, priests, merchants, carts and scouts. */
  | 'civil'
  /** Guard animals. */
  | 'beast';

const horse = (t: UnitTypeDef): boolean => t.mount === 'horse' || t.mount === 'chariot';

/** The counter class of unit type `t`. */
export function unitClass(t: UnitTypeDef): UnitClass {
  if (t.role === 'guard') return 'beast';
  if (t.role !== 'military') return 'civil';
  if (t.gun !== null) return 'siege';
  if (horse(t)) return 'cav';
  if (t.line === 'gunpowder') return 'gun';
  if (t.ranged !== null) return 'archer';
  if (t.line === 'spear') return 'spear';
  return 'foot';
}

/** HP per man by class (a unit's own `hp` wins). Heavy horse gets HEAVY_HORSE, chariots CHARIOT_HP. */
export const HP_PER_MAN: Readonly<Record<UnitClass, number>> = {
  spear: 100,
  foot: 100,
  archer: 100,
  gun: 100,
  cav: 150,
  siege: 100,
  civil: 100,
  beast: 120,
};

/** HP of one heavy cavalry man (line heavyCav on a horse): a knight is worth two men on foot. */
export const HEAVY_HORSE = 200;
/** HP of one chariot (fighter, driver and two horses): a squad has only 4. */
export const CHARIOT_HP = 300;
/** Three lions hold a gate against roughly two Classical infantry squads. */
export const BIG_BEAST_HP = 630;

/**
 * HP of one man of type `t` in its squad pool: its own `hp`, else the class default. A general (special
 * 'general', not a hero) has GENERAL_TOUGHNESS times that (play-test round 10b toughness as HP).
 */
export function hpPerMan(t: UnitTypeDef): number {
  return baseHp(t) * (t.special === 'general' ? GENERAL_TOUGHNESS : 1);
}

/** HP of one man of type `t` without a general's toughness: what one "kill" of an old style hit is worth. */
export function baseHp(t: UnitTypeDef): number {
  if (t.hp !== undefined) return t.hp;
  const c = unitClass(t);
  if (c === 'cav') return t.mount === 'chariot' ? CHARIOT_HP : t.line === 'heavyCav' || t.special !== null ? HEAVY_HORSE : HP_PER_MAN.cav;
  if (c === 'beast') return t.mass >= 120 ? BIG_BEAST_HP : HP_PER_MAN.beast;
  return HP_PER_MAN[c];
}

type Row = Partial<Readonly<Record<UnitClass, number>>>;

/**
 * Melee damage multipliers, attacker class to defender class (1 when not listed). Spears and pikes
 * meet horse point first; horse rides down missile men and crews; any foot that reaches missile men
 * or crews in melee cuts them down.
 */
export const MELEE_COUNTER: Readonly<Record<UnitClass, Row>> = {
  spear: { cav: 1.1, archer: 1.3, gun: 1.3, siege: 1.5, civil: 1.5 },
  foot: { archer: 1.5, gun: 1.5, siege: 1.5, civil: 1.5, spear: 1.15 },
  archer: { cav: 0.7 },
  // Bayonets buy time in a melee. Riders that get through still beat unsupported gun lines.
  gun: { cav: 0.6 },
  cav: { archer: 1.3, gun: 1.45, siege: 2, civil: 0.8, foot: 1.1, spear: 1.15 },
  siege: { cav: 0.7 },
  civil: { cav: 0.5 },
  beast: { archer: 1.5, gun: 1.5, siege: 1.5, civil: 1.5 },
};

/**
 * Missile damage multipliers, shooter class to target class (1 when not listed). Archers thin light
 * foot (armour takes its share separately), cannon and siege crews smash big blocks of foot (round shot,
 * canister, stones) and do less to spread out horse.
 * Packed infantry take the brunt of a double volley. Riders can still close the distance
 * during the long reload, and the more dispersed bow line can trade shots at range.
 */
export const RANGED_COUNTER: Readonly<Record<UnitClass, Row>> = {
  spear: {},
  foot: {},
  archer: { spear: 1.25, foot: 1.25, gun: 0.95, civil: 1.25, cav: 0.85 },
  // Keep shots on archers at 119.6 base HP to preserve the equal-price bow duel.
  gun: { cav: 0.35, foot: 1.15, spear: 1.2, archer: 1.04 },
  cav: { spear: 1.15, foot: 1.15, civil: 1.25 },
  siege: { spear: 1.5, foot: 1.5, archer: 1.5, gun: 1.5, cav: 0.75, siege: 1.25 },
  civil: {},
  beast: {},
};

/** Damage multiplier of a hit by an attacker of class `atk` on a man of type `def`. */
export function counter(atk: UnitClass, def: UnitTypeDef, melee: boolean): number {
  // A wall of spearpoints can bring down elephants even after their initial charge.
  if (melee && atk === 'spear' && def.melee === 'tusks') return 1.5;
  return (melee ? MELEE_COUNTER : RANGED_COUNTER)[atk][unitClass(def)] ?? 1;
}
