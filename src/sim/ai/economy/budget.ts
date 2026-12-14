// What the AI economy may spend (docs/TECH.md sections 25.2 and 25.4): its share of the command cap as
// a token bucket, a working copy of the bank with savings held back for the top goals, and the
// military's share of recent spending.

import { RESOURCES, type Cost, type Resource } from '../../../data/resources';
import type { PlayerState } from '../../types';
import { COMMAND_BURST_MIN, COMMAND_BURST_S, SCARCE_VALUE, SPEND_SEED, SPEND_TAU } from './tuning';

const SCARCE: readonly Resource[] = ['wealth', 'knowledge'];

const zero = (): Record<Resource, number> => ({ food: 0, timber: 0, stone: 0, metal: 0, wealth: 0, knowledge: 0, oil: 0 });

/** The economy's share of difficulty.commandsPerMinute (TECH 25.2), as a bucket that refills each think. */
export class CommandBudget {
  private tokens: number;

  constructor(private readonly perMinute: number) {
    // A full bucket at the start: the opening has the most to do.
    this.tokens = Math.max(COMMAND_BURST_MIN, ((perMinute * 0.5) / 60) * COMMAND_BURST_S);
  }

  /** Add `dt` seconds of allowance at `share` of the cap. */
  refill(dt: number, share: number): void {
    const rate = (this.perMinute * share) / 60;
    const cap = Math.max(COMMAND_BURST_MIN, rate * COMMAND_BURST_S);
    this.tokens = Math.min(cap, this.tokens + rate * dt);
  }

  get ready(): boolean {
    return this.tokens >= 1;
  }

  spend(): void {
    this.tokens -= 1;
  }
}

/**
 * A working copy of the player's resources for one think: what this think's commands already took
 * comes off, and `keep` holds savings (an age-up, the top building) that lesser spending leaves alone.
 */
export class Bank {
  readonly res = zero();
  readonly keep = zero();
  /** Prices of the top wants this think that cannot be paid yet (held or not): what gatherers should bring in. */
  readonly wish = zero();
  /** Wants holding savings this think. */
  holds = 0;

  load(ps: PlayerState): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      this.res[r] = ps.resources[r];
      this.keep[r] = 0;
      this.wish[r] = 0;
    }
    this.holds = 0;
  }

  /** The stock covers `cost` (savings aside). */
  has(cost: Cost, mul = 1): boolean {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0 && this.res[r] + 1e-6 < c * mul) return false;
    }
    return true;
  }

  /**
   * The stock covers `mul` x `cost` of every resource with an income, and `cost` of the scarce ones
   * (wealth and knowledge may have no income at all, so a margin on them could never be met).
   */
  hasOver(cost: Cost, mul: number): boolean {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c === undefined || c <= 0) continue;
      const m = r === 'wealth' || r === 'knowledge' ? 1 : mul;
      if (this.res[r] + 1e-6 < c * m) return false;
    }
    return true;
  }

  /** The stock covers `cost` and still holds the savings of every resource it uses. */
  fits(cost: Cost): boolean {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0 && this.res[r] - c + 1e-6 < this.keep[r]) return false;
    }
    return true;
  }

  /** Spend `cost` from the working copy (the sim takes the real price when the command applies). */
  take(cost: Cost): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.res[r] = Math.max(0, this.res[r] - c);
    }
  }

  /** Note a wanted price the stock does not cover yet (gatherers should bring it in). */
  wishFor(cost: Cost): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.wish[r] += c;
    }
  }

  /** Hold `cost` back as savings. */
  hold(cost: Cost): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.keep[r] += c;
    }
    this.holds++;
  }

  /** Give back a hold made this think (its want was paid). */
  release(cost: Cost): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.keep[r] = Math.max(0, this.keep[r] - c);
    }
    if (this.holds > 0) this.holds--;
  }

  /**
   * Hold back the scarce part of `cost` already in stock (wealth and knowledge, which may have no income):
   * used when the rest of the price is far off, so the scarce part is not spent elsewhere meanwhile.
   */
  holdScarce(cost: Cost): void {
    for (let i = 0; i < SCARCE.length; i++) {
      const r = SCARCE[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.keep[r] += Math.min(c, Math.max(0, this.res[r] - this.keep[r]));
    }
    this.holds++;
  }

  /**
   * Keep back the scarce part of `cost` already in stock (not one of the wants' holds): the next age's
   * wealth and knowledge, which come in slowly, so lesser spending leaves them alone while it is far off.
   */
  keepScarce(cost: Cost): void {
    for (let i = 0; i < SCARCE.length; i++) {
      const r = SCARCE[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.keep[r] += Math.min(c, Math.max(0, this.res[r] - this.keep[r]));
    }
  }

  /** Keep `times` x `cost` back (the military's reserve; not one of the wants' holds). */
  keepBack(cost: Cost, times: number): void {
    for (let i = 0; i < RESOURCES.length; i++) {
      const r = RESOURCES[i]!;
      const c = cost[r];
      if (c !== undefined && c > 0) this.keep[r] += c * times;
    }
  }

  /** True while anything is held back. */
  get saving(): boolean {
    return this.holds > 0;
  }

  /** Sum of the stock (scarce resources weighted), for "the bank overflows" tests. */
  get total(): number {
    return costValue(this.res);
  }
}

/** One number for a price: every resource at 1, wealth and knowledge at SCARCE_VALUE. */
export function costValue(c: Cost): number {
  let v = 0;
  for (let i = 0; i < RESOURCES.length; i++) {
    const r = RESOURCES[i]!;
    const x = c[r];
    if (x !== undefined && x > 0) v += r === 'wealth' || r === 'knowledge' ? x * SCARCE_VALUE : x;
  }
  return v;
}

/** Recent spending of the economy and the military (fading sums), for the military's share. */
export class SpendTracker {
  econ = SPEND_SEED;
  mil = 0;

  fade(dt: number): void {
    const k = Math.exp(-dt / SPEND_TAU);
    this.econ *= k;
    this.mil *= k;
  }

  /** The military's share of recent spending (0 to 1). */
  get share(): number {
    return this.mil / Math.max(1, this.econ + this.mil);
  }
}
