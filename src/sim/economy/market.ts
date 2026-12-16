// Market trading (docs/TECH.md section 32): a finished Market buys and sells goods for wealth in lots
// of MARKET.lot. Each player has their own price levels (PlayerState.market). Trades go straight to
// the stock: they skip the gather caps and do not count as gathered.

import { MARKET, TRADE_GOODS, type TradeGood } from '../../data/market';
import type { PlayerState } from '../types';
import type { World } from '../World';
import { isNeutral, notEnough } from './players';

/** True for a good the Market trades (a save is untrusted JSON). */
export const isTradeGood = (r: unknown): r is TradeGood => typeof r === 'string' && (TRADE_GOODS as readonly string[]).includes(r);

/** Wealth for one lot at the player's current level: what a buy costs, or what a sell earns. */
export function marketPrice(ps: PlayerState, good: TradeGood, sell: boolean): number {
  const level = ps.market[good];
  const k = sell ? 1 - MARKET.spread : 1 + MARKET.spread;
  return Math.max(1, Math.round(MARKET.base[good] * level * k));
}

const clampLevel = (v: number): number => Math.min(MARKET.max, Math.max(MARKET.min, v));

/**
 * Trade lot by lot at the current price. A buy needs the wealth, a sell needs a full lot of the good.
 * Each lot sold lowers the level (it drifts back up); buying leaves it (play-test round 10). Pushes `marketTraded` when at least one lot went through, then `refused`
 * if the order stopped short.
 */
export function tradeLots(world: World, player: number, building: number, good: TradeGood, sell: boolean, lots: number): void {
  const { done, wealth } = exchangeLots(world.player(player), good, sell, lots);
  if (done > 0) world.events.push({ kind: 'marketTraded', owner: player, building, resource: good, sell, lots: done, wealth }, world.tick);
  if (done < lots) world.events.push({ kind: 'refused', owner: player, reason: notEnough(sell ? good : 'wealth') }, world.tick);
}

/** Settle on the supplied balance, including price changes between lots, without emitting events. */
export function exchangeLots(ps: PlayerState, good: TradeGood, sell: boolean, lots: number): { done: number; wealth: number } {
  const res = ps.resources;
  let done = 0;
  let wealth = 0;
  for (let i = 0; i < lots; i++) {
    const price = marketPrice(ps, good, sell);
    if (sell) {
      if (res[good] + 1e-9 < MARKET.lot) break;
      res[good] = Math.max(0, res[good] - MARKET.lot);
      res.wealth += price;
      ps.market[good] = clampLevel(ps.market[good] - MARKET.step);
    } else {
      if (res.wealth + 1e-9 < price) break;
      res.wealth = Math.max(0, res.wealth - price);
      res[good] += MARKET.lot;
    }
    done++;
    wealth += price;
  }
  return { done, wealth };
}

/** Every price level drifts back toward 1 by MARKET.drift per second, never past it (only sells move it now). */
export function stepMarket(world: World, dt: number): void {
  const step = MARKET.drift * dt;
  const states = world.playerStates;
  for (let p = 0; p < states.length; p++) {
    const ps = states[p]!;
    if (isNeutral(world, ps.id)) continue;
    const m = ps.market;
    for (let i = 0; i < TRADE_GOODS.length; i++) {
      const g = TRADE_GOODS[i]!;
      const v = m[g];
      if (v === 1) continue;
      m[g] = v > 1 ? Math.max(1, v - step) : Math.min(1, v + step);
    }
  }
}
