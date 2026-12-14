// Gathering income, gather caps and rates (docs/TECH.md section 22.2, GDD 6.5). Workers add raw
// amounts to the player's pending totals during the tick; flushIncome applies the caps once per
// player and resource. A cap is an allowance that refills at cap / 60 per second and holds
// CAP_BUCKET_S seconds of it, so income above the cap is lost and lumpy trade income still fits.

import { RESOURCES } from '../../data/resources';
import type { World } from '../World';
import { NRES, RATE_WINDOW, type EconState, type PlayerEcon } from './state';
import { CAP_BUCKET_S, CAPPED_HOLD } from './tuning';

/** Clear rate buckets for the seconds that passed since the newest one. */
function rollBuckets(pe: PlayerEcon, time: number): void {
  const sec = Math.floor(time);
  if (sec <= pe.bucketSec) return;
  const buckets = pe.buckets;
  const sum = pe.rateSum;
  if (sec - pe.bucketSec >= RATE_WINDOW) {
    buckets.fill(0);
    sum.fill(0);
  } else {
    for (let s = pe.bucketSec + 1; s <= sec; s++) {
      const base = (s % RATE_WINDOW) * NRES;
      for (let r = 0; r < NRES; r++) {
        sum[r] = sum[r]! - buckets[base + r]!;
        buckets[base + r] = 0;
      }
    }
  }
  pe.bucketSec = sec;
}

/**
 * Credit `amount` of resource index `ri` to a player through the gather cap. Returns what was
 * kept. Counts toward rates and the post-match totals.
 */
export function creditIndex(world: World, st: EconState, player: number, ri: number, amount: number): number {
  const pe = st.players[player];
  if (pe === undefined || !(amount > 0)) return 0;
  const ps = world.player(player);
  const time = world.time;
  rollBuckets(pe, time);
  let allow = pe.allowance[ri]!;
  if (allow !== allow) allow = (ps.caps[RESOURCES[ri]!] * CAP_BUCKET_S) / 60;
  const got = amount < allow ? amount : allow > 0 ? allow : 0;
  if (got < amount - 1e-9) pe.cappedUntil[ri] = time + CAPPED_HOLD;
  pe.allowance[ri] = allow - got;
  if (got <= 0) return 0;
  const r = RESOURCES[ri]!;
  ps.resources[r] += got;
  ps.stats.gathered[r] += got;
  pe.buckets[(pe.bucketSec % RATE_WINDOW) * NRES + ri] += got;
  pe.rateSum[ri] = pe.rateSum[ri]! + got;
  return got;
}

/**
 * End of the gather step: refill cap allowances, credit each player's pending income through the
 * caps, and refresh the rates (per minute over the last minute) and capped flags.
 */
export function flushIncome(world: World, st: EconState, dt: number): void {
  const time = world.time;
  const window = Math.min(RATE_WINDOW, Math.max(1, time - st.startTime));
  const perMinute = 60 / window;
  for (let p = 0; p < st.players.length; p++) {
    const pe = st.players[p]!;
    const ps = world.playerStates[p]!;
    const pending = pe.pending;
    for (let ri = 0; ri < NRES; ri++) {
      const r = RESOURCES[ri]!;
      const cap = ps.caps[r];
      const size = (cap * CAP_BUCKET_S) / 60;
      const a = pe.allowance[ri]!;
      pe.allowance[ri] = a !== a ? size : Math.min(size, a + (cap / 60) * dt);
      const raw = pending[ri]!;
      if (raw > 0) {
        pending[ri] = 0;
        creditIndex(world, st, p, ri, raw);
      }
    }
    rollBuckets(pe, time);
    for (let ri = 0; ri < NRES; ri++) {
      const r = RESOURCES[ri]!;
      const sum = pe.rateSum[ri]!;
      ps.rates[r] = sum > 1e-9 ? sum * perMinute : 0;
      ps.capped[r] = time < pe.cappedUntil[ri]!;
    }
  }
}
