// Market panel text (docs/TECH.md section 32): tooltips and why a buy or sell is greyed.

import { describe, expect, it } from 'vitest';
import { createPlayerState } from '../../src/sim/economy';
import { MARKET_SHIFT_LOTS, marketReason, marketTitle } from '../../src/ui/marketText';

const ps = () => createPlayerState({ id: 0, name: 'A', nation: 'japan', color: 0x2f6fdb, isHuman: true });

describe('market text', () => {
  it('names the lot, the good and the price', () => {
    expect(marketTitle('food', false, 100)).toBe(`Buy 100 Food for 100 Wealth. The price stays the same. Shift buys ${MARKET_SHIFT_LOTS}.`);
    expect(marketTitle('stone', true, 75)).toBe(`Sell 100 Stone for 75 Wealth. Each sale lowers the price. Shift sells ${MARKET_SHIFT_LOTS}.`);
  });

  it('greys a buy without the wealth and a sell without a full lot', () => {
    const p = ps();
    p.resources.wealth = 90;
    p.resources.metal = 40;
    expect(marketReason(p, 'food', false, 100)).toBe('Need 10 more Wealth');
    expect(marketReason(p, 'food', false, 90)).toBe('');
    expect(marketReason(p, 'metal', true, 75)).toBe('Need 60 more Metal');
    expect(marketReason(p, 'food', true, 60)).toBe('');
  });

  it('starts every price level at base', () => {
    expect(ps().market).toEqual({ food: 1, timber: 1, stone: 1, metal: 1 });
    expect(ps().citiesFounded).toBe(0);
  });
});
