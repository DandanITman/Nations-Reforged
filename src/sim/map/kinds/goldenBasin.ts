// Golden Basin (GDD 16, docs/TECH.md section 26.5): a sunken basin in the middle of the map, rimmed by
// cliffs but for a gentle entrance toward each player, holds the main gold deposit and its gold mine
// site, ringed by ruins. Out on the plateau: a sacred grove in a clearing of old trees, 2 mercenary
// camps, relics. Starts sit on long low ridges (the Renkaku fort's ground).

import { smoothstep } from '../../../core/math';
import { planCities } from './cities';
import { WATER_LEVEL } from '../constants';
import type { MapData } from '../types';
import { centreDist, midBand, placeCount, placeNear, placeRelics } from './common';
import { placeFair } from './sites';
import { NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, insideMap, startDist, type Gen, type Pt } from './gen';
import { addGoldMine } from './gold';
import { featureClearance } from './kit';
import { angleFromCentre, angleGap, variedCorners, ringLayout } from './layout';
import type { KindDef } from './pipeline';
import { forDisc, meanHeight } from './shape';
import { addSite } from './sites';

const DEG = Math.PI / 180;
/** Basin depth below its rim (m), and the half width of each entrance along the rim (m). */
const BASIN_DEPTH = 9;
const ENTRANCE_HALF = 19;
/** Sacred grove clearing radius (m): old trees ring it from there out. */
const GROVE_CLEAR = 20;

function plan(g: Gen): string {
  const side = Math.min(g.width, g.depth);
  g.baseLevel = 13;
  g.baseAmp = 10;
  g.treeScale = 0.95;
  g.profile = 'ridge';
  if (g.players === 3) g.frames = ringLayout(g.width, g.depth, 0, side * 0.34 * g.landscape.radius);
  else g.frames = variedCorners(g, g.players === 4 ? 4 : 2, side * 0.2);

  // The basin: as large as the starts allow, with an entrance toward each player (two on 2 player maps).
  const d = centreDist(g);
  const radius = Math.max(70, Math.min(side * (g.geography?.range(0.15, 0.225) ?? 0.21), d - 104));
  const toward = g.frames.map((f) => angleFromCentre(f.x, f.z, g.cx, g.cz));
  // Rotate all approaches by the same amount so each player has the same detour.
  const turn = (g.players === 2 ? g.geography?.range(28, 58) ?? 40 : g.geography?.range(-22, 22) ?? 0) * DEG;
  const entrances = g.players === 2 ? toward.flatMap((a) => [a - turn, a + turn]) : toward.map((a) => a + turn);
  const entranceHalf = g.geography?.range(18, 26) ?? ENTRANCE_HALF;
  g.basin = { x: g.cx, z: g.cz, radius, floor: 0, entrances, depth: BASIN_DEPTH, entranceHalf };

  // The main gold mine at the centre, ruins ringed around it on the basin floor.
  addGoldMine(g, g.cx, g.cz);
  const count = g.players === 2 ? (g.rng.chance(0.5) ? 4 : 6) : g.players === 3 ? (g.rng.chance(0.5) ? 3 : 6) : 4;
  const ringR = Math.max(40, radius * 0.6);
  const a0 = toward[0]!;
  const step = (Math.PI * 2) / count;
  // 2 players: symmetric across the line between them; 3 and 4: toward the players.
  const offset = g.players === 2 ? (count === 4 ? 45 * DEG : 30 * DEG) : 0;
  for (let k = 0; k < count; k++) {
    const a = a0 + offset + k * step;
    addSite(g, 'ruins', g.cx + Math.sin(a) * ringR, g.cz + Math.cos(a) * ringR, a + Math.PI);
  }
  reserveCircle(g, g.cx, g.cz, radius + 10, NO_SITES);
  // The entrances stay open: no trees or rocks in the way down (play-test round 16, an army's width).
  for (const a of entrances) {
    for (const d of [radius - 12, radius + 6, radius + 24]) {
      reserveCircle(g, g.cx + Math.sin(a) * d, g.cz + Math.cos(a) * d, entranceHalf + 8, NO_TREES | NO_ROCKS);
    }
  }

  // The sacred grove out on the plateau where neighbouring starts are as far from it; with 3 and 4
  // players the 2 mercenary camps go on the lines either side of it (opposite each other on 4).
  const lines = sharedSpots(g, radius);
  const n = lines.length;
  const first = g.rng.int(0, n - 1);
  let groveAt: Pt | null = null;
  for (let k = 0; k < n && groveAt === null; k++) {
    const at = lines[(first + k) % n]!;
    if (at === null) continue;
    groveAt = at;
    if (g.players > 2) campSpots.set(g, [lines[(first + k + 1) % n], lines[(first + k + n - 1) % n]].filter((p): p is Pt => p !== null));
  }
  if (groveAt === null) return 'no room for the grove';
  addSite(g, 'sacredGrove', groveAt.x, groveAt.z, angleFromCentre(groveAt.x, groveAt.z, g.cx, g.cz) + Math.PI);
  g.groves.push({ x: groveAt.x, z: groveAt.z, r: GROVE_CLEAR });
  reserveCircle(g, groveAt.x, groveAt.z, GROVE_CLEAR + 24, NO_TREES | NO_ROCKS);
  reserveCircle(g, groveAt.x, groveAt.z, GROVE_CLEAR + 30, NO_SITES);
  // The city sites keep off the grove (and the mercenary camps' lines).
  planCities(g, campSpots.get(g) ?? []);

  g.regionSeeds.push({ x: g.cx, z: g.cz }, groveAt);
  return '';
}

/** Mercenary camp spots chosen with the grove (3 and 4 players). */
const campSpots = new WeakMap<Gen, Pt[]>();

/**
 * Spots on the plateau as far from neighbouring starts: one per line from the centre between two
 * neighbouring starts (the line square to them on 2 player maps), or null where the line has no room.
 */
function sharedSpots(g: Gen, radius: number): (Pt | null)[] {
  const toward = g.frames.map((f) => angleFromCentre(f.x, f.z, g.cx, g.cz)).sort((p, q) => p - q);
  const out: (Pt | null)[] = [];
  for (let k = 0; k < toward.length; k++) {
    const a = toward[k]!;
    const b = k + 1 < toward.length ? toward[k + 1]! : toward[0]! + Math.PI * 2;
    const mid = (a + b) / 2;
    const ux = Math.sin(mid);
    const uz = Math.cos(mid);
    let spot: Pt | null = null;
    for (let d = radius + 74; d >= radius + 52 && spot === null; d -= 4) {
      const x = g.cx + ux * d;
      const z = g.cz + uz * d;
      if (insideMap(g, x, z, GROVE_CLEAR + 40) && startDist(g, x, z) >= 140 && featureClearance(g, x, z) >= GROVE_CLEAR + 30) spot = { x, z };
    }
    out.push(spot);
  }
  return out;
}

/** The basin: a flat floor BASIN_DEPTH below an even rim, steep cliffs between the entrances. */
function relief(g: Gen): void {
  const b = g.basin!;
  const { heights } = g;
  // An even rim: the plateau eases toward its mean height near the basin.
  let sum = 0;
  let n = 0;
  forDisc(g, b.x, b.z, b.radius + 20, (i, d) => {
    if (d < b.radius) return;
    sum += heights[i]!;
    n++;
  });
  const rim = n > 0 ? sum / n : meanHeight(g, b.x, b.z, b.radius);
  b.floor = Math.max(WATER_LEVEL + 3, rim - b.depth);
  const reach = b.radius + 46;
  const mid = b.radius;
  forDisc(g, b.x, b.z, reach, (i, d, vx, vz) => {
    let h = heights[i]!;
    h = h + (rim - h) * (1 - smoothstep(b.radius, reach, d)) * 0.8;
    if (d < b.radius + 1) {
      const a = Math.atan2(vx - b.x, vz - b.z);
      let e = 0;
      for (const ea of b.entrances) e = Math.max(e, 1 - smoothstep(b.entranceHalf, b.entranceHalf + 10, angleGap(a, ea) * mid));
      const steep = smoothstep(b.radius - 5, b.radius, d);
      const gentle = smoothstep(b.radius * 0.42, b.radius + 1, d);
      const prof = steep + (gentle - steep) * e;
      const floor = b.floor + 0.6 * g.detailN.fbm(vx / 30, vz / 30, 2);
      h = floor + (h - floor) * prof;
    }
    heights[i] = h;
  });
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const b = g.basin!;
  const d = centreDist(g);
  // 2 mercenary camps: one per player on 2 player maps, else on the lines between neighbouring starts.
  if (g.players === 2) {
    if (placeFair(g, map, slope, 'mercenaryCamp', 1, midBand(g, 55, 100, 0.5, 0.85)) < 1) return 'camps';
  } else {
    let placed = 0;
    for (const s of campSpots.get(g) ?? []) if (placeNear(g, map, slope, 'mercenaryCamp', [s], 24)) placed++;
    if (placed < 2 && !placeCount(g, map, slope, 'mercenaryCamp', 2 - placed, midBand(g, 40, 110), d * 0.5, d * 0.9)) return 'camps';
  }
  return placeRelics(g, map, slope, b.radius + 40, Math.max(b.radius + 60, d * 0.85)) ? '' : 'relics';
}

export const goldenBasin: KindDef = {
  plan,
  relief,
  sites,
  dirt: 0.3,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
