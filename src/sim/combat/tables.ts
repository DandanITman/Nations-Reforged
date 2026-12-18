// Hit tables (docs/TECH.md section 15.3). Pure functions over plain numbers, so the UI label, the
// real rolls and the tests all use the same formulas. Play-test round 13 (Rise of Nations style): a
// shot or a blow is ONE percentage roll to hit; a hit takes weapon damage x counter x armour (x shield,
// x flank or rear) off the target squad's HP pool (damage.ts). Shield and armour no longer roll to stop
// a hit: they take their share of its damage, and only pick what the renderer shows.

import { angleDiff, clamp } from '../../core/math';
import type { Rng } from '../../core/rng';
import { GENERAL_AURA } from '../../data/armies';
import { counter, unitClass, type UnitClass } from '../../data/counters';
import { shieldOf } from '../abilities/hooks';
import { TESTUDO, ROMAN_GUARD, ROMAN_GUARD_KIND, romanFoot } from '../../data/rome';
import type { UnitTypeDef } from '../../data/units';
import {
  ARMOR_DEFLECT,
  ARMOR_RANGED,
  SHIELD_BLOCK,
  SHIELD_KIND,
  SHIELD_PIERCE,
  SHIELD_RANGED,
  type ArmorClass,
  type MeleeWeaponDef,
  type ProjectileKind,
  type RangedWeaponDef,
  type ShieldSize,
} from '../../data/weapons';
import type { Gait, MeleeResult, RangedResult, Soldier, Squad } from '../types';
import { FALLOFF, MELEE_DEFENCE, MOUNTED_SIZE, ROOF_BLOCK, SHIELD_ARC, SHIELD_FLANK_ARC } from './constants';
import { armorBonus } from './gear';
import { isDown, isStanding, squadCombatOf } from './state';

// ---- Melee ----

/** Skill after modifiers: led by its general (aura or Inspire) +GENERAL_AURA.skill (round 13: no wound cut). */
export function effectiveSkill(skill: number, led: boolean): number {
  return skill + (led ? GENERAL_AURA.skill : 0);
}

/** Chance that A's swing lands on B: the one melee hit roll (skill, fatigue, rear, veterancy). */
export function meleeLandChance(skillA: number, skillB: number, fatigueA: number, behind: boolean, rankA: number): number {
  return clamp(0.55 + 0.3 * (skillA - skillB) - 0.2 * fatigueA + (behind ? 0.25 : 0) + 0.03 * rankA, 0.1, 0.9);
}

export interface MeleeRoll {
  /** Land chance from meleeLandChance. */
  land: number;
  /** B's effective skill: how often an unlanded blow is a parry rather than a miss. */
  skillB: number;
  /** B can parry (faces the blow and is on its feet). */
  canParry: boolean;
  /** B's shield covers the blow (it has one and A is inside its front arc). */
  shieldFront: boolean;
  shield: ShieldSize;
  /** B's squad stands in a Roman testudo (testudo.ts): its large shield takes TESTUDO.meleeBlock from the front. */
  testudo?: boolean;
  armor: ArmorClass;
  weapon: MeleeWeaponDef;
  /** Counter multiplier of A's class on B's (data/counters.ts). */
  counter?: number;
  /** Flank or rear multiplier (FLANK_BONUS, REAR_BONUS), 1 from the front. */
  side?: number;
  /** Forge gear (play-test round 10b, gear.ts): A's damage multiplier and B's added armour share. */
  killMul?: number;
  armorAdd?: number;
}

/** Share of a landed blow's damage B's shield takes (front arc only; a testudo's large shield more). */
export function meleeShieldShare(r: MeleeRoll): number {
  if (!r.shieldFront) return 0;
  const block = r.testudo === true && r.shield === 'large' ? TESTUDO.meleeBlock : SHIELD_BLOCK[r.shield];
  return clamp(MELEE_DEFENCE * block * (1 - 0.5 * r.weapon.pierce), 0, 1);
}

/** Share of a landed blow's damage B's armour takes: MELEE_DEFENCE x (ARMOR_DEFLECT + Forge armour) x (1 - pierce). */
export const meleeArmorShare = (r: MeleeRoll): number =>
  clamp(MELEE_DEFENCE * (ARMOR_DEFLECT[r.armor] + (r.armorAdd ?? 0)) * (1 - r.weapon.pierce), 0, 1);

/** HP a landed blow takes off B's squad: damage x counter x (1 - shield) x (1 - armour) x side x gear. */
export function meleeDamage(r: MeleeRoll): number {
  return r.weapon.damage * (r.counter ?? 1) * (1 - meleeShieldShare(r)) * (1 - meleeArmorShare(r)) * (r.side ?? 1) * (r.killMul ?? 1);
}

export interface MeleeOutcome {
  /** 'miss' or 'parry' when it did not land; a landed blow reads 'shield', 'armor' or 'wound' (the caller makes it 'kill'). */
  result: MeleeResult;
  /** HP it takes off B's squad (0 when it did not land). */
  damage: number;
}

/**
 * Roll one melee swing: one roll to land (else a parry or a miss). A landed blow always does
 * meleeDamage; what it looks like (shield, armour, wound) is drawn by the shares its shield and armour took.
 */
export function rollMelee(rng: Rng, r: MeleeRoll, out: MeleeOutcome = { result: 'miss', damage: 0 }): MeleeOutcome {
  if (!rng.chance(r.land)) {
    out.result = r.canParry && rng.chance(clamp(r.skillB, 0, 1)) ? 'parry' : 'miss';
    out.damage = 0;
    return out;
  }
  out.damage = meleeDamage(r);
  out.result = hitLook(rng.next(), meleeShieldShare(r), meleeArmorShare(r));
  return out;
}

/** What a hit that kills no one looks like, from one uniform draw `u`: its shield, its armour or a wound, by their shares. */
export function hitLook(u: number, shield: number, armor: number): 'shield' | 'armor' | 'wound' {
  if (u < shield) return 'shield';
  return u < shield + (1 - shield) * armor ? 'armor' : 'wound';
}

/** Seconds until the next swing: random in [swingMin, swingMax], slower when tired (round 13: hurt men swing as fast). */
export function swingInterval(rng: Rng, w: MeleeWeaponDef, fatigue: number): number {
  return rng.range(w.swingMin, w.swingMax) * (1 + 0.6 * fatigue);
}

// ---- Ranged ----

export interface ShotFactors {
  weapon: RangedWeaponDef;
  dist: number;
  /** Target is mounted (bigger). */
  cavalry: boolean;
  /** Target stands in forest. */
  forest: boolean;
  /** Shooter height minus target height in meters. */
  dh: number;
  /** Shooter's own movement. */
  gait: Gait;
  /** Shooter squad's suppression 0 to 1. */
  suppression: number;
  /** Shooter squad's veterancy rank 0 to 3. */
  rank: number;
  /** Shooter squad is led (aura or Inspire): accuracy x GENERAL_AURA.accuracy. */
  led: boolean;
}

/**
 * Range falloff: 1 at point blank down to 1 - `lost` at full range (FALLOFF: 0.54 left; play-test round
 * 16b: a weapon's own `falloff`, hand guns 0.60, so 0.40 left).
 */
export const falloff = (dist: number, range: number, lost: number = FALLOFF): number => 1 - lost * Math.pow(clamp(dist / range, 0, 1), 1.5);

/**
 * Chance one shot hits (TECH 15.3, round 13: the one roll): accuracy x falloff x size x forest x height x
 * moving x (1 - 0.5 x suppression) x rank x led. A bow (0.65) hits about 65 percent up close and 35 at
 * full range; a musket (0.93, falloff 0.60) about 86 percent at 10 m, 73 at 20 m and
 * 37 at full range. Cover (field works, walls) is taken off by the caller.
 */
export function rangedHitChance(f: ShotFactors): number {
  const size = f.cavalry ? MOUNTED_SIZE : 1;
  const cover = f.forest ? 0.75 : 1;
  const height = f.dh > 3 ? 1.15 : f.dh < -3 ? 0.9 : 1;
  const moving = f.gait === 'run' ? 0.75 : f.gait === 'walk' ? 0.85 : 1;
  const p =
    f.weapon.accuracy *
    (f.led ? GENERAL_AURA.accuracy : 1) *
    falloff(f.dist, f.weapon.range, f.weapon.falloff) *
    size *
    cover *
    height *
    moving *
    (1 - 0.5 * clamp(f.suppression, 0, 1)) *
    (1 + 0.05 * f.rank);
  return clamp(p, 0, 0.95);
}

/**
 * Marks a launched missile that rolled a hit (Flight.result): its damage and look are worked out when
 * it arrives (projectiles.ts). 'miss' marks a miss.
 */
export const HIT: RangedResult = 'kill';

/** Roll the one hit roll of a shot with chance `p`, cover taking its share (the shot strikes the work or the wall). */
export const rollHit = (rng: Rng, p: number, cover: number): boolean => rng.chance(clamp(p, 0, 0.95) * (1 - clamp(cover, 0, 1)));

/** Where a missile comes from, seen by the man it hits: inside his shield arc, at his shield side, or behind. */
export type ShieldFace = 'front' | 'flank' | 'back';

/** The face a missile from bearing `from` (radians, atan2 of x, z) strikes on a man facing `facing`. */
export function shieldFace(facing: number, from: number): ShieldFace {
  const off = Math.abs(angleDiff(facing, from));
  return off <= SHIELD_ARC ? 'front' : off <= SHIELD_FLANK_ARC ? 'flank' : 'back';
}

/**
 * Share of a missile of `kind` a shield takes (play-test round 8; round 13: of its damage): SHIELD_RANGED
 * by face (shield wall or not) x SHIELD_KIND x (1 - SHIELD_PIERCE x pierce). No shield, no block.
 */
export function shieldBlock(kind: ProjectileKind, w: RangedWeaponDef, shield: ShieldSize, face: ShieldFace, wall: boolean): number {
  if (shield === 'none' || face === 'back') return 0;
  const table = wall ? (face === 'front' ? SHIELD_RANGED.wall : SHIELD_RANGED.wallFlank) : face === 'front' ? SHIELD_RANGED.front : SHIELD_RANGED.flank;
  return clamp(table[shield] * SHIELD_KIND[kind] * (1 - SHIELD_PIERCE * w.pierce), 0, 1);
}

/**
 * A large shield in a Roman testudo (play-test round 8, data/rome.ts): TESTUDO front, flank or back by
 * the face hit, x TESTUDO.kind for the missile, x (1 - TESTUDO.pierce x pierce). Arrows do next to
 * nothing from the front; bullets and round shot go through as they do any shield.
 */
export function testudoBlock(kind: ProjectileKind, w: RangedWeaponDef, face: ShieldFace): number {
  return clamp(TESTUDO[face] * TESTUDO.kind[kind] * (1 - TESTUDO.pierce * w.pierce), 0, 1);
}

/** Share of a missile's damage armour takes: (ARMOR_RANGED + Forge armour `add`) x (1 - pierce). */
export const armorDeflect = (w: RangedWeaponDef, armor: ArmorClass, add = 0): number => clamp((ARMOR_RANGED[armor] + add) * (1 - w.pierce), 0, 1);

/**
 * A shield wall (play-test round 8): a squad with large shields, standing formed in tight order, not
 * in a melee; the man himself is in his place (not running, duelling or knocked down).
 */
export function inShieldWall(tsq: Squad, so: Soldier, time: number): boolean {
  if (tsq.type.shield !== 'large' || tsq.formation !== 'tight' || tsq.engaged || tsq.moving) return false;
  if (so.foe !== -1 || so.gait === 'run' || isDown(so, time)) return false;
  return isStanding(tsq, squadCombatOf(tsq));
}

/** Mounted targets (horses and chariots) are bigger to hit and stand taller. */
export const mounted = (t: UnitTypeDef): boolean => t.mount === 'horse' || t.mount === 'chariot';

/**
 * Shield share a missile of `kind` coming from (fromX, fromZ) meets on soldier `tgt` of `tsq` at sim
 * time `time` (0 for a man knocked down or without a shield). The hit and the UI label share it.
 * Rome (play-test round 8): a man in a testudo (Squad.testudo) blocks by testudoBlock, and Roman foot
 * turn aside ROMAN_GUARD of the rest (by ROMAN_GUARD_KIND), shield or not, except a man formed in the
 * testudo with his large shield (round 10b, B6: no stacking).
 */
export function shieldBlockOn(kind: ProjectileKind, w: RangedWeaponDef, fromX: number, fromZ: number, tgt: Soldier, tsq: Squad, time: number): number {
  const t = tsq.type;
  // A pilum stuck in his shield (Rome's Pila, abilities/hooks.ts, round 10b): no shield, no testudo for him.
  const shield = shieldOf(tsq, tgt, time);
  const formed = tsq.testudo && shield === 'large';
  const guard = !formed && t.nation === 'rome' && romanFoot(t) ? ROMAN_GUARD * ROMAN_GUARD_KIND[kind] : 0;
  if (guard <= 0 && (shield === 'none' || SHIELD_KIND[kind] === 0)) return 0;
  if (isDown(tgt, time)) return 0;
  let block = 0;
  if (shield !== 'none') {
    const face = shieldFace(tgt.facing, Math.atan2(fromX - tgt.pos.x, fromZ - tgt.pos.z));
    if (formed) block = testudoBlock(kind, w, face);
    else if (SHIELD_KIND[kind] !== 0) block = shieldBlock(kind, w, shield, face, face !== 'back' && inShieldWall(tsq, tgt, time));
  }
  return guard > 0 ? 1 - (1 - block) * (1 - guard) : block;
}

/** The counter class a missile is shot with: its squad's, else (a structure) by the missile. */
export function shooterClass(sq: Squad | null, kind: ProjectileKind): UnitClass {
  if (sq !== null) return unitClass(sq.type);
  return kind === 'arrow' || kind === 'sling' ? 'archer' : kind === 'bullet' ? 'gun' : 'siege';
}

/** What a missile hit comes to: HP off the squad, and the shares its shield and armour took (for the look). */
export interface ShotHit {
  damage: number;
  shield: number;
  armor: number;
}

/**
 * Damage of a missile hit of `kind` from (fromX, fromZ) on soldier `tgt` of `tsq`, shot by class `atk`
 * (round 13): damage x counter x (1 - shield) x (1 - armour). The roof of a ram (arrows, sling stones and,
 * round 13b, bullets mostly glance off it, TECH 23.2) counts as shield.
 */
export function shotOn(time: number, kind: ProjectileKind, w: RangedWeaponDef, atk: UnitClass, fromX: number, fromZ: number, tgt: Soldier, tsq: Squad, out: ShotHit): ShotHit {
  const t = tsq.type;
  let shield = shieldBlockOn(kind, w, fromX, fromZ, tgt, tsq, time);
  // Round 13b (siegetune): the roof stops ROOF_BLOCK of arrows, sling stones and bullets whatever their pierce.
  if (t.gun === 'ram' && (kind === 'arrow' || kind === 'sling' || kind === 'bullet')) shield = 1 - (1 - shield) * (1 - ROOF_BLOCK);
  const armor = armorDeflect(w, t.armor, armorBonus(squadCombatOf(tsq).gear, t));
  out.shield = shield;
  out.armor = armor;
  // Towers still fire the original 130 damage ball, so they retain its archer modifier.
  const scale = w.id === 'tower_gun' && unitClass(t) === 'archer' ? 0.92 : counter(atk, t, false);
  out.damage = w.damage * scale * (1 - shield) * (1 - armor);
  return out;
}

/** Canister: hit chance label per soldier in the cone at distance d (the UI tooltip). */
export const canisterChance = (d: number, canisterRange: number, base: number): number =>
  base * clamp(1 - d / canisterRange, 0, 1);

/** Standard normal sample (Box-Muller) from the sim rng. */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-12, rng.next());
  const v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Hit chance label for the UI (GDD 9.11). Round 13: a bow hits 65% up close and 35% at full range. */
export const chanceLabel = (p: number): 'Low' | 'Medium' | 'High' => (p < 0.4 ? 'Low' : p < 0.6 ? 'Medium' : 'High');
