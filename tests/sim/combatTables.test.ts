// Hit tables (TECH 15.3): formulas and roll statistics over many seeded rolls. Play-test round 13: one
// roll to hit, then damage off the squad's HP pool (no kill, wound or deflect rolls).

import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { ARMOR_DEFLECT, ARMOR_RANGED, MELEE, RANGED, SHIELD_BLOCK, SHIELD_KIND, SHIELD_PIERCE, SHIELD_RANGED } from '../../src/data/weapons';
import {
  canisterChance,
  chanceLabel,
  effectiveSkill,
  falloff,
  meleeLandChance,
  rangedHitChance,
  hitLook,
  meleeArmorShare,
  meleeDamage,
  meleeShieldShare,
  rollMelee,
  shieldBlock,
  shieldFace,
  swingInterval,
  type MeleeRoll,
  type ShotFactors,
} from '../../src/sim/combat/tables';
import { DEG, FALLOFF, MELEE_DEFENCE, MOUNTED_SIZE, REAR_BONUS } from '../../src/sim/combat/constants';
import type { MeleeResult } from '../../src/sim/types';

const N = 200_000;

function tally<T extends string>(n: number, roll: () => T): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const r = roll();
    out[r] = (out[r] ?? 0) + 1;
  }
  for (const k of Object.keys(out)) out[k]! /= n;
  return out;
}

/** Within 4 standard errors of p for n samples (plus a hair). */
function near(actual: number | undefined, p: number, n = N): void {
  const se = Math.sqrt((p * (1 - p)) / n);
  expect(Math.abs((actual ?? 0) - p)).toBeLessThan(4 * se + 1e-4);
}

describe('melee hit table', () => {
  it('land chance follows the formula and clamps to 0.1 to 0.9', () => {
    expect(meleeLandChance(0.5, 0.5, 0, false, 0)).toBeCloseTo(0.55);
    expect(meleeLandChance(0.6, 0.4, 0.5, false, 2)).toBeCloseTo(0.55 + 0.06 - 0.1 + 0.06);
    expect(meleeLandChance(0.5, 0.5, 0, true, 0)).toBeCloseTo(0.8);
    expect(meleeLandChance(1, 0, 0, true, 3)).toBe(0.9);
    expect(meleeLandChance(0, 1, 1, false, 0)).toBe(0.1);
    // Led (general's aura or Inspire) +0.05. Round 13: no wound cut (wounds are the squad's HP pool).
    expect(effectiveSkill(0.6, true)).toBeCloseTo(0.65);
    expect(effectiveSkill(0.6, false)).toBeCloseTo(0.6);
  });

  it('one roll to land: a landed blow always does damage, its look drawn by the shield and armour shares', () => {
    const w = MELEE.sword;
    const r: MeleeRoll = {
      land: 0.55,
      skillB: 0.6,
      canParry: true,
      shieldFront: true,
      shield: 'large',
      armor: 'medium',
      weapon: w,
    };
    const rng = new Rng(11);
    let dmg = 0;
    const got = tally<MeleeResult>(N, () => {
      const o = rollMelee(rng, r);
      dmg += o.damage;
      return o.result;
    });
    const sb = MELEE_DEFENCE * SHIELD_BLOCK.large * (1 - 0.5 * w.pierce);
    const ad = MELEE_DEFENCE * ARMOR_DEFLECT.medium * (1 - w.pierce);
    expect(meleeShieldShare(r)).toBeCloseTo(sb);
    expect(meleeArmorShare(r)).toBeCloseTo(ad);
    expect(meleeDamage(r)).toBeCloseTo(w.damage * (1 - sb) * (1 - ad));
    near(got.parry, 0.45 * 0.6);
    near(got.miss, 0.45 * 0.4);
    near(got.shield, 0.55 * sb);
    near(got.armor, 0.55 * (1 - sb) * ad);
    near(got.wound, 0.55 * (1 - sb) * (1 - ad));
    expect(got.kill).toBeUndefined();
    expect(dmg / N).toBeCloseTo(0.55 * meleeDamage(r), 0);
  });

  it('counters, flank and rear bonus and Forge edges multiply the damage; no shield from behind', () => {
    const w = MELEE.katana;
    const base: MeleeRoll = { land: 1, skillB: 0.5, canParry: false, shieldFront: false, shield: 'large', armor: 'none', weapon: w };
    expect(meleeDamage(base)).toBeCloseTo(w.damage);
    expect(meleeDamage({ ...base, side: REAR_BONUS })).toBeCloseTo(w.damage * REAR_BONUS);
    expect(meleeDamage({ ...base, counter: 2 })).toBeCloseTo(w.damage * 2);
    expect(meleeDamage({ ...base, killMul: 1.15 })).toBeCloseTo(w.damage * 1.15);
    const rng = new Rng(3);
    const calm = tally<MeleeResult>(20000, () => rollMelee(rng, base).result);
    expect(calm.parry).toBeUndefined();
    expect(calm.shield).toBeUndefined();
    expect(calm.wound).toBe(1);
    // The look of a hit by uniform draw.
    expect(hitLook(0.1, 0.2, 0.5)).toBe('shield');
    expect(hitLook(0.5, 0.2, 0.5)).toBe('armor');
    expect(hitLook(0.7, 0.2, 0.5)).toBe('wound');
  });

  it('swings slow down with fatigue (round 13: not with wounds)', () => {
    const rng = new Rng(9);
    const w = MELEE.spear;
    for (let i = 0; i < 1000; i++) {
      const fresh = swingInterval(rng, w, 0);
      expect(fresh).toBeGreaterThanOrEqual(w.swingMin);
      expect(fresh).toBeLessThanOrEqual(w.swingMax);
      const tired = swingInterval(rng, w, 1);
      expect(tired).toBeGreaterThanOrEqual(w.swingMin * 1.6 - 1e-9);
      expect(tired).toBeLessThanOrEqual(w.swingMax * 1.6 + 1e-9);
    }
  });
});

describe('ranged hit table', () => {
  const base: ShotFactors = {
    weapon: RANGED.yumi,
    dist: 0,
    cavalry: false,
    forest: false,
    dh: 0,
    gait: 'idle',
    suppression: 0,
    rank: 0,
    led: false,
  };

  it('multiplies every factor of the formula', () => {
    expect(falloff(0, 70)).toBe(1);
    expect(falloff(70, 70)).toBeCloseTo(1 - FALLOFF);
    expect(falloff(140, 70)).toBeCloseTo(1 - FALLOFF);
    // Point blank, standing, in the open: the weapon's accuracy.
    const a = RANGED.yumi.accuracy;
    expect(rangedHitChance(base)).toBeCloseTo(a);
    const d = RANGED.yumi.range / 2;
    const f = 1 - FALLOFF * Math.pow(0.5, 1.5);
    expect(rangedHitChance({ ...base, dist: d })).toBeCloseTo(a * f);
    expect(rangedHitChance({ ...base, dist: d, cavalry: true })).toBeCloseTo(a * f * MOUNTED_SIZE);
    expect(rangedHitChance({ ...base, forest: true })).toBeCloseTo(a * 0.75);
    expect(rangedHitChance({ ...base, dh: 4 })).toBeCloseTo(a * 1.15);
    expect(rangedHitChance({ ...base, dh: -4 })).toBeCloseTo(a * 0.9);
    expect(rangedHitChance({ ...base, dh: 2 })).toBeCloseTo(a);
    expect(rangedHitChance({ ...base, gait: 'walk' })).toBeCloseTo(a * 0.85);
    expect(rangedHitChance({ ...base, gait: 'run' })).toBeCloseTo(a * 0.75);
    expect(rangedHitChance({ ...base, suppression: 0.6 })).toBeCloseTo(a * 0.7);
    expect(rangedHitChance({ ...base, rank: 2 })).toBeCloseTo(a * 1.1);
    expect(rangedHitChance({ ...base, led: true })).toBeCloseTo(a * 1.1);
    expect(rangedHitChance({ ...base, weapon: RANGED.cannon, cavalry: true, dh: 5, rank: 3 })).toBe(0.95);
  });

  it('round 13 targets: a bow hits about 65 percent up close and 35 at full range; a gun (round 16b) 88 up close, about 65 at 20 m and 25 at full range', () => {
    for (const id of ['yumi', 'longbow', 'composite'] as const) {
      const w = RANGED[id];
      expect(rangedHitChance({ ...base, weapon: w })).toBeGreaterThan(0.6);
      expect(rangedHitChance({ ...base, weapon: w })).toBeLessThan(0.7);
      expect(rangedHitChance({ ...base, weapon: w, dist: w.range })).toBeGreaterThan(0.3);
      expect(rangedHitChance({ ...base, weapon: w, dist: w.range })).toBeLessThan(0.4);
    }
    const m = RANGED.musket;
    // Gun lines trade a longer reload for a decisive opening volley.
    expect(rangedHitChance({ ...base, weapon: m })).toBeCloseTo(0.93, 2);
    expect(rangedHitChance({ ...base, weapon: m, dist: 10 })).toBeGreaterThan(0.8);
    expect(rangedHitChance({ ...base, weapon: m, dist: 20 })).toBeCloseTo(0.725, 2);
    expect(rangedHitChance({ ...base, weapon: m, dist: m.range })).toBeCloseTo(0.93 * 0.4, 2);
    expect(rangedHitChance({ ...base, weapon: RANGED.matchlock })).toBeLessThan(rangedHitChance({ ...base, weapon: m }));
    expect(RANGED.longbow.falloff).toBeUndefined();
    expect(RANGED.longbow.range).toBeGreaterThan(m.range);
    expect(m.damage).toBeGreaterThanOrEqual(100);
    expect(m.damage).toBeGreaterThan(1.6 * RANGED.yumi.damage);
    // Shield share: bullets mostly pass shields, arrows do not.
    const w = RANGED.yumi;
    expect(shieldBlock('arrow', w, 'large', 'front', false)).toBeCloseTo(SHIELD_RANGED.front.large * (1 - SHIELD_PIERCE * w.pierce));
    expect(shieldBlock('bullet', m, 'large', 'front', false)).toBeCloseTo(SHIELD_RANGED.front.large * SHIELD_KIND.bullet * (1 - SHIELD_PIERCE * m.pierce));
    expect(shieldBlock('arrow', w, 'large', 'back', false)).toBe(0);
    // Armour turns missiles better than blows.
    expect(ARMOR_RANGED.heavy).toBeGreaterThan(ARMOR_DEFLECT.heavy);
  });

  it('shields block by size and arc (play-test round 8): large most from the front, some from the flank; walls more', () => {
    const w = RANGED.composite;
    const front = (s: 'none' | 'small' | 'large', wall = false): number => shieldBlock('arrow', w, s, 'front', wall);
    const flank = (s: 'none' | 'small' | 'large', wall = false): number => shieldBlock('arrow', w, s, 'flank', wall);
    // No shield, no block, from any side.
    expect(front('none')).toBe(0);
    expect(flank('none')).toBe(0);
    expect(shieldBlock('arrow', w, 'large', 'back', true)).toBe(0);
    // A large shield stops most arrows from the front, a small one some.
    expect(front('large')).toBeGreaterThan(0.7);
    expect(front('small')).toBeGreaterThan(0.3);
    expect(front('small')).toBeLessThan(front('large') * 0.6);
    // From the flank only a large shield helps, and less.
    expect(flank('small')).toBe(0);
    expect(flank('large')).toBeGreaterThan(0.2);
    expect(flank('large')).toBeLessThan(front('large') * 0.5);
    // A shield wall blocks more from both arcs.
    expect(front('large', true)).toBeGreaterThan(front('large'));
    expect(front('large', true)).toBeGreaterThan(0.85);
    expect(flank('large', true)).toBeGreaterThan(flank('large'));
    // Bullets mostly ignore shields, bolts partly.
    expect(shieldBlock('bullet', RANGED.musket, 'large', 'front', true)).toBeLessThan(0.15);
    const bolt = shieldBlock('bolt', RANGED.great_crossbow, 'large', 'front', false);
    expect(bolt).toBeGreaterThan(0.2);
    expect(bolt).toBeLessThan(front('large') * 0.6);
    expect(shieldBlock('roundshot', RANGED.cannon, 'large', 'front', true)).toBe(0);
    // The arcs: within 70 degrees the front, to 115 the flank, then behind.
    expect(shieldFace(0, 60 * DEG)).toBe('front');
    expect(shieldFace(0, -100 * DEG)).toBe('flank');
    expect(shieldFace(0, 150 * DEG)).toBe('back');
    expect(shieldFace(Math.PI, 0)).toBe('back');
  });

  it('canister falls off linearly to zero at canister range', () => {
    expect(canisterChance(0, 60, 0.35)).toBeCloseTo(0.35);
    expect(canisterChance(30, 60, 0.35)).toBeCloseTo(0.175);
    expect(canisterChance(60, 60, 0.35)).toBe(0);
  });

  it('labels hit chances Low under 0.4, Medium under 0.6, else High (round 13 percentages)', () => {
    expect(chanceLabel(0.35)).toBe('Low');
    expect(chanceLabel(0.4)).toBe('Medium');
    expect(chanceLabel(0.59)).toBe('Medium');
    expect(chanceLabel(0.6)).toBe('High');
  });
});
