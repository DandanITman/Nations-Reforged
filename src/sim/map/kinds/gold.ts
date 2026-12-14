// The main gold mine (GDD 12.2: the big gold site on each map; docs/TECH.md sections 26.2 and 30): a
// large gold deposit with its goldMine site at a fair place on every map kind. Golden Basin holds it
// on the floor of its basin, Nile Valley in the middle of its island, Mountain Passes in the middle of
// its high valley and Twin Rivers between the rivers, away from the city-states. The kinds plan the
// site; the pipeline puts the gold deposit on it after the nav grid (deposits.ts).

import { NO_ROCKS, NO_TREES, reserveCircle, type Gen, type Pt, type SitePlan } from './gen';
import { facingTo } from './layout';
import { addSite } from './sites';

/** Main gold deposit radius (m). */
export const GOLD_RADIUS = 9;
/** No trees or rocks this far around the gold mine (m). */
const GOLD_CLEAR = 30;

/** Plan the main gold mine at (x, z) and keep its ground clear of trees and rocks. */
export function addGoldMine(g: Gen, x: number, z: number): void {
  addSite(g, 'goldMine', x, z, 0);
  reserveCircle(g, x, z, GOLD_CLEAR, NO_TREES | NO_ROCKS);
}

/** How unfair a spot is: the farthest start's distance less the nearest start's (m); 0 when all are as far. */
export function startSpread(g: Gen, x: number, z: number): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (const f of g.frames) {
    const d = Math.hypot(f.x - x, f.z - z);
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return hi - lo;
}

/** The spot `dist` m from the map centre toward angle `ang` (direction (sin ang, cos ang)). */
export const fromCentre = (g: Gen, ang: number, dist: number): Pt => ({ x: g.cx + Math.sin(ang) * dist, z: g.cz + Math.cos(ang) * dist });

/**
 * A site beside a gold mine in the map centre: `dist` m out toward angle `ang` (along a river or range
 * arm, so the starts on either side of that arm stay as far from it), facing the gold.
 */
export function addBesideGold(g: Gen, kind: 'landmark' | 'relicSite', ang: number, dist: number): SitePlan {
  const p = fromCentre(g, ang, dist);
  return addSite(g, kind, p.x, p.z, facingTo(p.x, p.z, g.cx, g.cz));
}
