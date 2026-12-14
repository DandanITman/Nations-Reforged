// Market panel text (docs/TECH.md section 32): button tooltips and why a buy or sell is greyed. Pure.

import { MARKET, type TradeGood } from '../data/market';
import { RESOURCE_NAMES } from '../data/resources';
import type { PlayerState } from '../sim/types';
import { shortfallText } from './econText';

/** Shift + click trades this many lots. */
export const MARKET_SHIFT_LOTS = 5;

/** Tooltip head of a Buy or Sell button at `price` wealth per lot. */
export function marketTitle(good: TradeGood, sell: boolean, price: number): string {
  const name = RESOURCE_NAMES[good];
  return sell
    ? `Sell ${MARKET.lot} ${name} for ${price} Wealth. Each sale lowers the price. Shift sells ${MARKET_SHIFT_LOTS}.`
    : `Buy ${MARKET.lot} ${name} for ${price} Wealth. The price stays the same. Shift buys ${MARKET_SHIFT_LOTS}.`;
}

/** Why one lot cannot be traded now ('' when it can). */
export function marketReason(ps: PlayerState, good: TradeGood, sell: boolean, price: number): string {
  return sell ? shortfallText({ [good]: MARKET.lot }, ps.resources) : shortfallText({ wealth: price }, ps.resources);
}
