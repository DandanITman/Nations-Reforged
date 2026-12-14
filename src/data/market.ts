// Market trading (play-test round 1): a finished Market buys and sells goods for wealth in lots of
// 100. Each player has their own prices. Selling a lot lowers that good's price level for a while
// (it drifts back to 1); buying does not raise it (play-test round 10). Every round trip loses wealth.

import type { Resource } from './resources';

export type TradeGood = Extract<Resource, 'food' | 'timber' | 'stone' | 'metal'>;

export const TRADE_GOODS: readonly TradeGood[] = ['food', 'timber', 'stone', 'metal'];

export const MARKET = {
  /** Units of the good in one lot. */
  lot: 100,
  /** Wealth per lot at price level 1, before the spread. */
  base: { food: 80, timber: 80, stone: 100, metal: 100 } as Record<TradeGood, number>,
  /** Buy price = base x level x (1 + spread); sell price = base x level x (1 - spread). Rounded, at least 1. */
  spread: 0.25,
  /** Each lot sold lowers the level by this much (buying leaves it). */
  step: 0.05,
  /** Price level limits. */
  min: 0.3,
  max: 3,
  /** Level per second back toward 1 (0.15 a minute). */
  drift: 0.0025,
  /** Most lots in one order. */
  maxLots: 10,
};
