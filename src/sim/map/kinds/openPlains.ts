// Open Plains (play-test round 8, an open map without hard chokepoints): wide rolling grassland with no
// river and no ranges, so an army can march almost anywhere. The main gold mine stands in the open
// middle; a sacred grove in a clearing of old trees lies on a line between two neighbouring starts,
// 2 mercenary camps (one per player on 2 player maps, else on the lines either side of the grove);
// small ponds at the same places beside every start; forest groves scattered by the noise; ruins and
// relics. Starts are low hills with a pond beside them (the Cataract fort's water).

import type { MapData } from '../types';
import { planCities } from './cities';
import { centreDist, midBand, placeCount, placeNear, placeRelics } from './common';
import { insideMap, NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, startDist, type Gen, type Pt } from './gen';
import { featureClearance } from './kit';
import { angleFromCentre } from './layout';
import { alongLine, centreGold, easeShores, localGrid, openStarts, perPlayer, splitAngles } from './open';
import type { KindDef } from './pipeline';
import { START_EDGE } from './shape';
import { addSite, placeFair } from './sites';

/** Sacred grove clearing radius (m): old trees ring it from there out. */
const GROVE_CLEAR = 20;
/** Small ponds: radius range (m), and how many sets (one pond per player in each) are tried. */
const POND_MIN = 10;
const POND_MAX = 14;
const POND_SETS = 2;
/** The ground round the ponds eases down over this far (m). */
const SHORE = 36;

/** Mercenary camp spots chosen with the grove (3 and 4 players). */
const campSpots = new WeakMap<Gen, Pt[]>();

function plan(g: Gen): string {
  g.baseLevel = 10;
  g.baseAmp = 7;
  g.treeScale = 0.9;
  g.profile = 'dome';
  openStarts(g, 0.32);
  centreGold(g);
  const d = centreDist(g);

  // The sacred grove on a line between neighbouring starts, as far from both; with 3 and 4 players
  // the 2 mercenary camps go on the lines either side of it.
  const lines = splitAngles(g);
  const n = lines.length;
  const fits = (p: Pt): boolean =>
    insideMap(g, p.x, p.z, GROVE_CLEAR + 40) && startDist(g, p.x, p.z) >= 140 && featureClearance(g, p.x, p.z) >= GROVE_CLEAR + 30;
  const first = g.rng.int(0, n - 1);
  let grove: Pt | null = null;
  for (let k = 0; k < n && grove === null; k++) {
    grove = alongLine(g, lines[(first + k) % n]!, d * 0.4, d * 0.72, 4, fits);
    if (grove !== null && g.players > 2) {
      const camps: Pt[] = [];
      for (const j of [(first + k + 1) % n, (first + k + n - 1) % n]) {
        const at = alongLine(g, lines[j]!, d * 0.4, d * 0.65, 4, (p) => insideMap(g, p.x, p.z, 40) && startDist(g, p.x, p.z) >= 130);
        if (at !== null) camps.push(at);
      }
      campSpots.set(g, camps);
    }
  }
  if (grove === null) return 'no room for the grove';
  addSite(g, 'sacredGrove', grove.x, grove.z, angleFromCentre(grove.x, grove.z, g.cx, g.cz) + Math.PI);
  g.groves.push({ x: grove.x, z: grove.z, r: GROVE_CLEAR });
  reserveCircle(g, grove.x, grove.z, GROVE_CLEAR + 24, NO_TREES | NO_ROCKS);
  reserveCircle(g, grove.x, grove.z, GROVE_CLEAR + 30, NO_SITES);
  g.regionSeeds.push(grove);

  // Small ponds at the same places beside every start, out on the plain.
  const spots = localGrid(g, [50, 70, 35, 90, 110, 20], [0.55, 0.7, 0.45, 0.82].map((k) => Math.max(130, d * k)));
  for (let set = 0; set < POND_SETS; set++) {
    const r = g.rng.range(POND_MIN, POND_MAX);
    const pondFits = (p: Pt): boolean =>
      insideMap(g, p.x, p.z, r + 30) && startDist(g, p.x, p.z) >= START_EDGE + 8 + r && featureClearance(g, p.x, p.z) >= r + 30;
    const ponds = perPlayer(g, spots, pondFits, r * 2 + 40);
    if (ponds === null) {
      if (set === 0) return 'no room for the ponds';
      break;
    }
    for (const p of ponds) {
      g.ponds.push({ x: p.x, z: p.z, r });
      reserveCircle(g, p.x, p.z, r + 10, NO_SITES);
    }
  }
  // The city sites keep off the grove, the ponds and the mercenary camps' spots.
  planCities(g, campSpots.get(g) ?? []);
  return '';
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const d = centreDist(g);
  // 2 mercenary camps: one per player on 2 player maps, else on the lines either side of the grove.
  if (n === 2) {
    if (placeFair(g, map, slope, 'mercenaryCamp', 1, midBand(g, 55, 100, 0.5, 0.85)) < 1) return 'camps';
  } else {
    let placed = 0;
    for (const s of campSpots.get(g) ?? []) if (placeNear(g, map, slope, 'mercenaryCamp', [s], 24)) placed++;
    if (placed < 2 && !placeCount(g, map, slope, 'mercenaryCamp', 2 - placed, midBand(g, 40, 110), d * 0.5, d * 0.9)) return 'camps';
  }
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 20, 120, 0.45, 0.9), d * 0.35, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, d * 0.35, d * 0.85) ? '' : 'relics';
}

export const openPlains: KindDef = {
  plan,
  relief: (g) => easeShores(g, SHORE),
  sites,
  dirt: 0.38,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
