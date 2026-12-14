// Rome (play-test round 8): the nation's strength and weakness in numbers. The strength is the
// testudo, a locked shield block (the tortoise of the legions, the shield wall of the Byzantine
// skoutatoi; play-test round 9 renamed it from phalanx, a name kept for a Greek nation) that Roman heavy foot form by themselves in a fight, and a drilled, well-shielded foot
// that takes fewer losses from missiles even out of it. The weakness is the horse: Rome has one
// cavalry type only (Equites), lighter and weaker than any other nation's (data/units.ts).
// sim/combat/testudo.ts sets Squad.testudo; combat/tables.ts, charge.ts, melee.ts and units/movement.ts
// read it. Times are real seconds, distances map meters.

import type { ProjectileKind } from './weapons';
import type { UnitTypeDef } from './units';

export const TESTUDO = {
  /** File and rank gaps of a testudo (m, times the unit's spacing); tight order is 1.1 and 1.3. */
  file: 0.85,
  rank: 1.05,
  /** A formed testudo moves at this share of its run speed (1.5 m/s for foot). */
  pace: 0.5,
  /**
   * Chance a man's large shield stops a missile that would hit him, by the side it comes from
   * (combat/tables.ts shieldFace). The rear ranks hold their shields over and behind them, so some
   * shots from the back are stopped too. Times TESTUDO.kind and (1 - TESTUDO.pierce x pierce).
   * Round 10b (B6): front 0.97 (was 0.99) and flank 0.75 (was 0.85), so bows can wear it down; Rome stays the infantry nation.
   */
  front: 0.97,
  flank: 0.75,
  back: 0.4,
  /** Share of the testudo block that holds by missile: bullets and round shot go through. */
  kind: { arrow: 1, sling: 1, bolt: 0.8, bullet: 0.15, roundshot: 0, firepot: 0, stone: 0 } as Readonly<Record<ProjectileKind, number>>,
  /** Pierce takes this share of itself off the testudo block (the normal shield takes 0.3). */
  pierce: 0.1,
  /** Melee: block chance of a large shield in the testudo against a blow from the front (normal 0.55). */
  meleeBlock: 0.7,
  /** Cavalry that charges a testudo's front meets it as braced spears of this strength (0 to 1). */
  brace: 0.7,
  /** The testudo forms for this long after a missile was shot at the squad (s). */
  fireHold: 6,
  /** It forms when an enemy squad is this near (gap between the blocks, m) while the squad has a target. */
  near: 12,
  /** Once formed it holds this long after the last reason ends (s), so it does not flicker. */
  linger: 2,
};

/**
 * Files of a formed testudo (play-test round 9, the legion march): the block closes into a near
 * square, as deep as it is wide, so it has a shield front, shield sides and a roof of shields over the
 * inner ranks. Never wider than the squad stands now, never under 3 files.
 */
export function testudoFiles(files: number, count: number): number {
  const f = Math.max(1, Math.floor(files));
  return Math.min(f, Math.max(3, Math.ceil(Math.sqrt(Math.max(1, count)))));
}

/**
 * The testudo forms only near the army's general (inside GENERAL_AURA.radius, 35 m). So in a fight a
 * general whose men include testudo foot keeps closer than the usual 20 m (sim/generals/cover.ts):
 * `behind` meters behind the centre of the heavy foot blocks, on the side away from the enemy, and
 * when that spot is more than `reach` meters from a block, behind the blocks in melee (else the block
 * nearest the enemy). Battle lines with testudo foot (armies/layout.ts) close the front gaps to `gap`
 * and stand the general at `behind` behind the front centre.
 */
export const TESTUDO_COVER = {
  behind: 10,
  reach: 25,
  gap: 1.5,
};

/**
 * Roman foot in general (missile units included) turn aside this share of the missiles that got past
 * their shield and would hit them: drill, helmets and the habit of the shield. Times MISSILE_KIND.
 * Not on top of the testudo block (round 10b, B6): a man formed in it with his large shield takes only that.
 */
export const ROMAN_GUARD = 0.2;
export const ROMAN_GUARD_KIND: Readonly<Record<ProjectileKind, number>> = { arrow: 1, sling: 1, bolt: 0.5, bullet: 0, roundshot: 0, firepot: 0, stone: 0 };

/** Roman foot: a Roman military squad of men on foot (no horse, cart or engine). */
export const romanFoot = (t: UnitTypeDef): boolean =>
  t.nation === 'rome' && t.role === 'military' && t.mount === 'none' && t.gun === null;

/** Units that form the testudo: Roman heavy foot of the spear and shock lines (the Praetorians too) with large shields. */
export const formsTestudo = (t: UnitTypeDef): boolean =>
  romanFoot(t) && t.shield === 'large' && t.special === null && t.ranged === null && (t.line === 'spear' || t.line === 'shock');
