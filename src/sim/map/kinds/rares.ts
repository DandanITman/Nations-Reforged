// The rare site plan of a version 1 map (docs/TECH.md section 31): its start frames and woodcutter
// clearings, the ground rare sites keep off (fords, the island crossings, the passes, the planned city
// sites' Town Hall ground) and its heart,
// where contested sites go first: the island (Nile Valley), the high valley (Mountain Passes), the
// basin floor (Golden Basin), the band between the rivers (Twin Rivers) or the open middle round the
// gold mine (Open Plains, Rolling Hills, Lakelands).

import { RARE_RADIUS } from '../../../data/rares';
import type { RareCircle, RareHeart, RarePlan } from '../rares';
import type { Gen } from './gen';

/** Rare sites keep their disc this far from a river ford's middle and an island crossing's (m). */
const FORD_GAP = 24;
const ISLAND_FORD_GAP = 14;
/** And this far past a pass's reach (m). */
const PASS_GAP = 10;
/** And off a planned city site's Town Hall ground (m from its middle). */
const CITY_GAP = 24;
/** Margins inside the heart (m): off the island's bank, the valley's cliffs, the basin's rim, the rivers' banks. */
const ISLAND_MARGIN = 4;
const HUB_MARGIN = 3;
const BASIN_MARGIN = 8;
const BAND_MARGIN = 12;

/** A disc of radius `lim` round (x, z) as a heart. */
const disc = (x: number, z: number, lim: number): RareHeart => ({ x, z, reach: lim, test: (px, pz) => Math.hypot(px - x, pz - z) <= lim });

function heartOf(g: Gen): RareHeart | null {
  if (g.island !== null) return disc(g.island.x, g.island.z, g.island.radius - RARE_RADIUS - ISLAND_MARGIN);
  if (g.hub !== null) return disc(g.hub.x, g.hub.z, g.hub.radius - RARE_RADIUS - HUB_MARGIN);
  if (g.basin !== null) return disc(g.basin.x, g.basin.z, g.basin.radius - RARE_RADIUS - BASIN_MARGIN);
  if (g.heart !== null) return disc(g.heart.x, g.heart.z, g.heart.r - RARE_RADIUS);
  const b = g.band;
  if (b === null || g.rivers.length === 0) return null;
  // Between the rivers: closer to the band's centre line than either river's nearest bank comes.
  let bank = Infinity;
  for (const r of g.rivers) {
    const info = r.info;
    for (let i = 0; i < info.xs.length; i++) {
      const across = Math.abs((info.xs[i]! - b.ox) * b.nx + (info.zs[i]! - b.oz) * b.nz) - info.halfWidth[i]!;
      if (across < bank) bank = across;
    }
  }
  const lim = bank - RARE_RADIUS - BAND_MARGIN;
  return {
    x: b.ox,
    z: b.oz,
    reach: Math.max(g.width, g.depth),
    test: (x, z) => Math.abs((x - b.ox) * b.nx + (z - b.oz) * b.nz) <= lim,
  };
}

/** The rare plan of a finished attempt. */
export function rarePlanOf(g: Gen, salt: number): RarePlan {
  const avoid: RareCircle[] = [];
  for (const r of g.rivers) for (const f of r.fords) avoid.push({ x: f.x, z: f.z, r: FORD_GAP });
  if (g.island !== null) for (const f of g.island.fords) avoid.push({ x: f.x, z: f.z, r: ISLAND_FORD_GAP });
  for (const p of g.passes) avoid.push({ x: p.x, z: p.z, r: p.reach + PASS_GAP });
  for (const c of g.cities) avoid.push({ x: c.x, z: c.z, r: CITY_GAP });
  return { frames: g.frames, woods: g.starts.map((s) => s.wood), avoid, heart: heartOf(g), salt };
}
