// The AI at the Market (docs/TECH.md section 32): every difficulty can sell to fund the first age-up.
// Normal and up also sell large surpluses and buy slow-to-gather goods. One lot per look,
// and the price is checked first so the sim never refuses the order.

import { MARKET, TRADE_GOODS, type TradeGood } from '../../../data/market';
import { marketPrice } from '../../economy';
import type { Building } from '../../types';
import { waitFor } from './builds';
import type { EconCtx } from './ctx';
import {
  TRADE_BUY_LEVEL,
  TRADE_BUY_SPARE,
  TRADE_BUY_WAIT,
  TRADE_LOOK,
  TRADE_SELL_CAPPED,
  TRADE_SELL_LEVEL,
  TRADE_SELL_SURPLUS,
} from './tuning';

export class Trading {
  private next = 0;
  /** Lots traded since the start (tests and debugging). */
  lots = 0;

  run(ctx: EconCtx): void {
    const opening = ctx.needsOpeningWealth;
    const easy = ctx.difficulty.id === 'easy';
    if ((!opening && easy) || !ctx.canIssue || ctx.time < this.next) return;
    this.next = ctx.time + TRADE_LOOK * (easy ? 2 : 1);
    const market = firstMarket(ctx.view.markets);
    if (market === null) return;
    const ps = ctx.ps;
    const bank = ctx.bank;
    const res = bank.res;
    // Sell: wealth savings and wishes are more than the stock, and some good has plenty to spare.
    if (opening || (!ctx.bare && bank.keep.wealth + bank.wish.wealth > res.wealth)) {
      let best: TradeGood | null = null;
      let bestFree = 0;
      for (const g of TRADE_GOODS) {
        const free = res[g] - bank.keep[g] - bank.wish[g];
        // In the opening any spare lot will do. Keep the price of planned purchases and research.
        const over = opening ? free >= MARKET.lot : free > TRADE_SELL_SURPLUS || (ps.capped[g] && free > TRADE_SELL_CAPPED);
        if (!over || res[g] < MARKET.lot || ps.resources[g] < MARKET.lot || ps.market[g] < TRADE_SELL_LEVEL) continue;
        if (free > bestFree) {
          best = g;
          bestFree = free;
        }
      }
      if (best !== null) {
        const price = marketPrice(ps, best, true);
        if (this.trade(ctx, market, best, true)) {
          res[best] -= MARKET.lot;
          res.wealth += price;
        }
      }
      return;
    }
    // Buy: plenty of free wealth, and a good short for savings or wishes that is slow to come in.
    const freeWealth = Math.min(res.wealth, ps.resources.wealth) - (ctx.bare ? 0 : bank.keep.wealth);
    let best: TradeGood | null = null;
    let bestWait = TRADE_BUY_WAIT;
    for (const g of TRADE_GOODS) {
      const need = bank.wish[g];
      if (need <= 0 || bank.keep[g] + need <= res[g]) continue;
      if (ps.market[g] > TRADE_BUY_LEVEL || freeWealth < marketPrice(ps, g, false) + TRADE_BUY_SPARE) continue;
      const wait = waitFor(ctx, { [g]: need });
      if (wait > bestWait) {
        best = g;
        bestWait = wait;
      }
    }
    if (best === null) return;
    const price = marketPrice(ps, best, false);
    if (this.trade(ctx, market, best, false)) {
      res.wealth = Math.max(0, res.wealth - price);
      res[best] += MARKET.lot;
    }
  }

  private trade(ctx: EconCtx, market: Building, good: TradeGood, sell: boolean): boolean {
    const ok = ctx.issue({ kind: 'marketTrade', player: ctx.player, building: market.id, resource: good, sell, lots: 1 });
    if (ok) this.lots++;
    return ok;
  }
}

/** The finished Market with the lowest id, or null. */
function firstMarket(list: readonly Building[]): Building | null {
  let best: Building | null = null;
  for (const b of list) if (b.state === 'done' && (best === null || b.id < best.id)) best = b;
  return best;
}
