import { describe, expect, it } from 'vitest';
import { getTech } from '../../src/data/techs';
import type { PlayerState } from '../../src/sim/types';
import { createPlayerState } from '../../src/sim/economy';
import {
  ageUpBlockReason,
  ageUpCost,
  bonusText,
  canAfford,
  costEntries,
  costText,
  formatAmount,
  formatDuration,
  formatRate,
  needsAgeText,
  nextTech,
  popWarning,
  researchTimeFor,
  scaleCost,
  shortfallText,
  techBlockReason,
  trainTimeFor,
  upgradeCost,
} from '../../src/ui/econText';

function player(): PlayerState {
  return createPlayerState({ id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true });
}

describe('amounts and times', () => {
  it('formats amounts, rates and durations', () => {
    expect(formatAmount(1234.9)).toBe('1234');
    expect(formatAmount(-5)).toBe('0');
    expect(formatAmount(12345)).toBe('12.3k');
    expect(formatAmount(2_345_678)).toBe('2.34M');
    expect(formatRate(23.6)).toBe('+24/m');
    expect(formatRate(0)).toBe('0/m');
    expect(formatDuration(40)).toBe('40 s');
    expect(formatDuration(39.2)).toBe('40 s');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(130)).toBe('2:10');
  });
});

describe('costs', () => {
  it('lists parts in resource order and names them', () => {
    const cost = { wealth: 100, timber: 250, stone: 150 };
    expect(costEntries(cost)).toEqual([
      ['timber', 250],
      ['stone', 150],
      ['wealth', 100],
    ]);
    expect(costText(cost)).toBe('250 Timber, 150 Stone, 100 Wealth');
    expect(costText({})).toBe('Free');
    expect(bonusText({ food: 100, timber: 100 })).toBe('+100 Food, +100 Timber');
  });

  it('says what is short, first resource first', () => {
    const ps = player();
    ps.resources.food = 30;
    ps.resources.timber = 10;
    expect(canAfford({ food: 30 }, ps.resources)).toBe(true);
    expect(canAfford({ food: 31 }, ps.resources)).toBe(false);
    expect(shortfallText({ food: 50, timber: 60 }, ps.resources)).toBe('Need 20 more Food');
    expect(shortfallText({ timber: 60 }, ps.resources)).toBe('Need 50 more Timber');
    expect(shortfallText({ food: 30 }, ps.resources)).toBe('');
  });

  it('scales costs and prices line upgrades at 3 x half', () => {
    expect(scaleCost({ food: 60, timber: 30 }, 0.9)).toEqual({ food: 54, timber: 27 });
    expect(upgradeCost({ food: 60, timber: 30 })).toEqual({ food: 90, timber: 45 });
  });
});

describe('research rules', () => {
  it('shortens times and age prices with Science', () => {
    const ps = player();
    expect(researchTimeFor(ps, 100)).toBe(100);
    ps.techs.push('science_1');
    expect(researchTimeFor(ps, 100)).toBeCloseTo(85);
    ps.techs.push('science_3');
    expect(researchTimeFor(ps, 100)).toBeCloseTo(70);
    // Age 2 costs food 250 and wealth 100; Printing takes 10 percent off.
    expect(ageUpCost(ps)).toEqual({ food: 225, wealth: 90 });
    expect(trainTimeFor(ps, 20)).toBe(20);
    ps.techs.push('military_2');
    expect(trainTimeFor(ps, 20)).toBeCloseTo(17);
  });

  it('offers the next level of each track', () => {
    const ps = player();
    expect(nextTech(ps, 'civic', 'japan')!.id).toBe('civic_1');
    ps.techs.push('civic_1');
    expect(nextTech(ps, 'civic', 'japan')!.id).toBe('civic_2');
    ps.techs.push('civic_2', 'civic_3');
    expect(nextTech(ps, 'civic', 'japan')).toBeNull();
    expect(nextTech(ps, 'civic', 'chinese')!.id).toBe('civic_4');
    expect(nextTech(ps, 'civic', 'rome', id => id === 'civic_4')).toBeNull();
    ps.techs.push('civic_4');
    expect(nextTech(ps, 'civic', 'rome')).toBeNull();
  });

  it('greys techs and the age-up with a reason', () => {
    const ps = player();
    ps.resources.food = 1000;
    ps.resources.wealth = 1000;
    ps.resources.timber = 1000;
    const drill = getTech('military_1')!;
    const army = getTech('military_2')!;
    expect(techBlockReason(ps, drill, false)).toBe('');
    expect(techBlockReason(ps, drill, true)).toBe('Library is busy');
    expect(techBlockReason(ps, drill, false, true)).toBe('Being researched at another Library');
    // Round 10b (B3): Standing Army comes in the Classical age.
    expect(techBlockReason(ps, army, false)).toBe(needsAgeText(2));
    ps.age = 3;
    expect(techBlockReason(ps, army, false)).toBe('Needs Drill first');
    ps.resources.food = 0;
    expect(techBlockReason(ps, drill, false)).toBe('Need 120 more Food');

    ps.age = 1;
    ps.resources.food = 300;
    ps.resources.wealth = 100;
    expect(ageUpBlockReason(ps, false)).toBe('');
    expect(ageUpBlockReason(ps, true)).toBe('Town Hall is busy');
    expect(ageUpBlockReason(ps, false, true)).toBe('Another Town Hall is researching it');
    ps.age = 8;
    expect(ageUpBlockReason(ps, false)).toBe('Highest age reached');
    expect(needsAgeText(2)).toBe('Needs the Classical Age');
  });

  it('warns about the population cap without blocking', () => {
    const ps = player();
    ps.pop = 28;
    ps.popCap = 30;
    expect(popWarning(ps, 1)).toBe('');
    expect(popWarning(ps, 4)).not.toBe('');
  });
});
