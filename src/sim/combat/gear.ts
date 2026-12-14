// Forge gear (play-test round 10b, data/forge.ts, docs/IDEAS_round10.md section 6): what a player's
// Forge tiers change in a fight, as one shared record per tech set. The economy works it out with the
// other research effects (sim/economy/fx.ts) and hands it to every squad of the player (boostSquad sets
// SquadCombat.gear); the hit tables read it from the squads. Records are interned by their values, so
// a player keeps the same record (and its weapon cache) until a tier changes it. A squad without an
// owner's research (tests, map squads) has NO_GEAR. Lookups are allocation free once a weapon is cached.

import { isBowId, isGunId } from '../../data/forge';
import type { UnitTypeDef } from '../../data/units';
import { MELEE, RANGED, type RangedWeaponDef, type RangedWeaponId } from '../../data/weapons';
import type { Squad } from '../types';
import { BRACE_MIN, CHARGE_KILL_LANCE } from './constants';
import { squadCombatOf } from './state';

export interface GearValues {
  /** Kill chance multiplier of melee swings (Bronze Edges, Iron and Steel Weapons). */
  meleeKill: number;
  /** Added to the armour deflect chance (blows and missiles) of foot soldiers (Padded Coats, Mail, Plate). */
  footArmor: number;
  /** ... and of riders and chariots (Barding). */
  horseArmor: number;
  /** Kill chance of a lance charge on each man it knocks down (Couched Lances). */
  lanceKill: number;
  /** Brace of hand gunners against charges, 0 for their own weapon's (Plug Bayonets). */
  gunBrace: number;
  /** Bows: range added (m) and pierce added (Fletching, Bodkin Points). */
  bowRange: number;
  bowPierce: number;
  /** Hand guns: reload time and accuracy multipliers (Paper Cartridges, Flintlocks). */
  gunReload: number;
  gunAccuracy: number;
  /** Fire pots: range added (m) (Egypt's Naft Fire, round 10b, data/egypt.ts). */
  potRange: number;
}

export interface Gear extends Readonly<GearValues> {
  /** The values as text: equal keys, equal gear. */
  readonly key: string;
  /** Ranged weapons with this gear applied, by weapon id (filled on first use). */
  readonly weapons: Map<RangedWeaponId, RangedWeaponDef>;
}

const NEUTRAL: GearValues = {
  meleeKill: 1,
  footArmor: 0,
  horseArmor: 0,
  lanceKill: CHARGE_KILL_LANCE,
  gunBrace: 0,
  bowRange: 0,
  bowPierce: 0,
  gunReload: 1,
  gunAccuracy: 1,
  potRange: 0,
};

const keyOf = (v: GearValues): string =>
  `${v.meleeKill}|${v.footArmor}|${v.horseArmor}|${v.lanceKill}|${v.gunBrace}|${v.bowRange}|${v.bowPierce}|${v.gunReload}|${v.gunAccuracy}|${v.potRange}`;

const interned = new Map<string, Gear>();

/** The shared gear record for these values (the same object for equal values). */
export function gearFor(v: GearValues): Gear {
  const key = keyOf(v);
  let g = interned.get(key);
  if (g === undefined) {
    g = { ...v, key, weapons: new Map() };
    interned.set(key, g);
  }
  return g;
}

/** No Forge tiers: every number neutral. */
export const NO_GEAR: Gear = gearFor(NEUTRAL);

/** Neutral gear values to build on (a fresh object). */
export const neutralGear = (): GearValues => ({ ...NEUTRAL });

/**
 * Ranged weapon `w` as gear `g` makes it: bows reach farther and pierce more, hand guns reload faster
 * and aim better. Crewed engines, slings, javelins and tower weapons are unchanged. The same object
 * for the same gear and weapon; `w` itself when nothing changes.
 */
export function gearWeapon(g: Gear, w: RangedWeaponDef): RangedWeaponDef {
  if (g === NO_GEAR) return w;
  let out = g.weapons.get(w.id);
  if (out === undefined) {
    out = w;
    if (isBowId(w.id) && (g.bowRange !== 0 || g.bowPierce !== 0)) {
      out = { ...w, range: w.range + g.bowRange, pierce: Math.min(1, w.pierce + g.bowPierce) };
    } else if (isGunId(w.id) && (g.gunReload !== 1 || g.gunAccuracy !== 1)) {
      out = { ...w, reloadMin: w.reloadMin * g.gunReload, reloadMax: w.reloadMax * g.gunReload, accuracy: Math.min(0.95, w.accuracy * g.gunAccuracy) };
    } else if (w.id === 'firepot' && g.potRange !== 0) {
      out = { ...w, range: w.range + g.potRange };
    }
    g.weapons.set(w.id, out);
  }
  return out;
}

/** The ranged weapon of squad `sq` with its gear (null when it has none). */
export function rangedOf(sq: Squad): RangedWeaponDef | null {
  const id = sq.type.ranged;
  return id === null ? null : gearWeapon(squadCombatOf(sq).gear, RANGED[id]);
}

/** Armour deflect chance gear `g` adds to a man of type `t`: foot soldiers, or riders and chariots. */
export function armorBonus(g: Gear, t: UnitTypeDef): number {
  if (g === NO_GEAR || t.gun !== null || t.role !== 'military') return 0;
  return t.mount === 'none' ? g.footArmor : g.horseArmor;
}

/** Brace of squad `sq` against charges: its melee weapon's, or Plug Bayonets for hand gunners. */
export function braceOf(sq: Squad): number {
  const own = MELEE[sq.type.melee].brace;
  const ranged = sq.type.ranged;
  if (ranged === null || !isGunId(ranged) || sq.type.mount !== 'none') return own;
  const g = squadCombatOf(sq).gear;
  return g.gunBrace > own ? g.gunBrace : own;
}

/** True when squad `sq` can brace against a charge (its brace is above BRACE_MIN). */
export const canBrace = (sq: Squad): boolean => braceOf(sq) > BRACE_MIN;
