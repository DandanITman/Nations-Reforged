// Mountain Passes (GDD 16, docs/TECH.md sections 26.5 and 30): ranges of cliffs and high ground cross
// the map between the players (one range for 2, three arms for 3, a cross of two for 4). Where they
// meet lies a high valley, reached by a broad ramp from each player's side: the main gold mine in its
// middle, the landmark beside it against the range between two ramps. Every arm is cut by a pass 34 to
// 40 m wide (play-test round 8: wide enough for a marching army, two squads abreast, and no long way
// round on a cross) with a neutral fort in a niche beside its middle. Signal towers stand on peaks;
// ruins and relics are scattered. Starts back onto a cliff (the Teikaku fort's edge).

import { smoothstep } from '../../../core/math';
import { planCities } from './cities';
import { riverPointAt } from '../river';
import type { MapData } from '../types';
import { buildArm, centreDist, inMapLength, midBand, PEAK_ANGLES, perPlayerPeaks, placeCount, placeRelics } from './common';
import { NO_ROCKS, NO_SITES, NO_TREES, reserveCircle, reserveSegment, type Gen, type PassCut } from './gen';
import { addBesideGold, addGoldMine } from './gold';
import { angleGap, cornerLayout, variedCorners, ringLayout } from './layout';
import type { KindDef } from './pipeline';
import { forDisc, meanHeight } from './shape';
import { addSite } from './sites';

const DEG = Math.PI / 180;
/** Width of the massif ring around the high valley (m), ramp half width (m) and valley height (m). */
const HUB_RING = 24;
const RAMP_HALF = 19;
const HUB_LIFT = 6.5;
/** Pass half width (m): the corridor between the cliff feet. */
const PASS_HALF_MIN = 17;
const PASS_HALF_MAX = 20;
/** Extra cut (m) on each side of a pass so its walkable width stays 2 x halfWidth past the cliff foot. */
const CLIFF_FOOT = 5;
/** Radius of the neutral fort's niche beside a pass (m): room for the 12 m fort and a path round it. */
const NICHE_R = 12;
/** The landmark stands up to this far from the gold mine in the valley's middle (m), its ground clear of the cliffs. */
const LANDMARK_OFF = 25;

function plan(g: Gen): string {
  const side = Math.min(g.width, g.depth);
  g.baseLevel = 12.5;
  g.baseAmp = 12;
  g.treeScale = 1.1;
  g.profile = 'wall';

  const crowded = g.geography !== null && g.players === 4 && g.size === 'small';
  let arms: number[];
  if (g.players === 3) {
    g.frames = ringLayout(g.width, g.depth, 0, side * 0.32 * g.landscape.radius);
    arms = [60 * DEG, Math.PI, 300 * DEG];
  } else if (g.players === 4) {
    // The cross splits a small board into four tight valleys. Leave each player a strip
    // between their home and the ridges for a second city.
    g.frames = crowded
      ? cornerLayout(g.width, g.depth, 4, side * 0.16 + g.landscape.insetX / 3, side * 0.16 + g.landscape.insetZ / 3)
      : variedCorners(g, 4, side * 0.2);
    arms = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
  } else {
    g.frames = variedCorners(g, 2, side * 0.2);
    const a = g.frames[0]!;
    const b = g.frames[1]!;
    const split = Math.atan2(-(b.z - a.z), b.x - a.x);
    arms = [split, split + Math.PI];
  }

  // The high valley at the centre, with a ramp toward every player's side (midway between arms); room
  // for the gold mine and the landmark on its floor.
  const radius = g.geography?.range(39, side < 600 ? 42 : 51) ?? Math.max(39, Math.min(44, side * 0.065));
  const sorted = arms.slice().sort((p, q) => p - q);
  const rampAngles: number[] = [];
  for (let k = 0; k < sorted.length; k++) {
    const a = sorted[k]!;
    const b = k + 1 < sorted.length ? sorted[k + 1]! : sorted[0]! + Math.PI * 2;
    rampAngles.push((a + b) / 2);
  }
  const foot = radius + HUB_RING + 8;
  g.hub = {
    x: g.cx,
    z: g.cz,
    radius,
    floor: 0,
    ramps: rampAngles.map((a) => ({ x: g.cx + Math.sin(a) * foot, z: g.cz + Math.cos(a) * foot, ax: Math.sin(a), az: Math.cos(a) })),
    ring: HUB_RING,
    rampAngles,
    rampHalf: RAMP_HALF,
  };

  // Range arms: massif bands out from the valley ring, wobbling a little.
  const halfW = crowded ? g.rng.range(24, 29) : g.rng.range(29, 34);
  const bend = side * (g.geography?.range(0.012, crowded ? 0.022 : 0.036) ?? 0.02);
  g.arms = arms.map((a, k) => ({
    info: buildArm(g, a, {
      r0: radius,
      amp: bend,
      taper: 70,
      half: (u) => halfW + 2.5 * g.shapeN.noise(u * 7, k * 4.3),
      row: k * 3.9 + 1.1,
    }),
    field: null,
    height: g.rng.range(15, 19),
  }));

  // Passes: every arm (on a cross too, so neighbours never walk round through the valley).
  // A shared fraction keeps each pass at a similar distance from the high valley.
  const fraction = g.geography?.range(0.43, 0.74) ?? 0.55;
  // Arc length starts at the valley rim. Counting the radius again crowds passes against
  // the map edge and can leave the short arms on small boards without a crossing.
  const minArc = g.geography === null ? radius + HUB_RING + 70 : HUB_RING + 70;
  for (let k = 0; k < g.arms.length; k++) {
    const arm = g.arms[k]!;
    const len = inMapLength(g, arm.info, 40);
    const at = Math.max(minArc, Math.min(len - 70, len * fraction));
    if (at > len - 50) return 'arm too short for a pass';
    const p = riverPointAt(arm.info, at);
    const ax = -p.tz;
    const az = p.tx;
    const halfWidth = g.rng.range(PASS_HALF_MIN, PASS_HALF_MAX);
    // The fort's niche opens off one wall, so the fort watches the corridor without blocking it.
    const side = g.rng.chance(0.5) ? 1 : -1;
    const off = halfWidth + NICHE_R - 4;
    const fortX = p.x - az * off * side;
    const fortZ = p.z + ax * off * side;
    const pass: PassCut = { x: p.x, z: p.z, ax, az, halfWidth, halfLength: p.half, fortX, fortZ, niche: NICHE_R, reach: p.half + 14 };
    g.passes.push(pass);
    addSite(g, 'neutralFort', fortX, fortZ, Math.atan2(ax, az));
    reserveSegment(g, p.x - ax * pass.reach, p.z - az * pass.reach, p.x + ax * pass.reach, p.z + az * pass.reach, halfWidth + CLIFF_FOOT + 5, NO_TREES | NO_ROCKS);
    reserveCircle(g, fortX, fortZ, NICHE_R + CLIFF_FOOT + 4, NO_TREES | NO_ROCKS);
    reserveCircle(g, p.x, p.z, pass.reach + 16, NO_SITES);
    g.regionSeeds.push({ x: p.x, z: p.z });
  }

  // The high valley: the main gold mine in its middle, every ramp leading straight to it; the landmark
  // beside it toward a range arm (between two ramps, the starts either side of that arm as far from
  // it); the floor and the ramps clear of trees and rocks.
  addGoldMine(g, g.cx, g.cz);
  addBesideGold(g, 'landmark', arms[g.rng.int(0, arms.length - 1)]!, Math.min(LANDMARK_OFF, radius - 16));
  reserveCircle(g, g.cx, g.cz, radius + 2, NO_TREES | NO_ROCKS);
  reserveCircle(g, g.cx, g.cz, radius + HUB_RING + 20, NO_SITES);
  for (const r of g.hub.ramps) reserveSegment(g, g.cx, g.cz, r.x + r.ax * 10, r.z + r.az * 10, RAMP_HALF + 5, NO_TREES | NO_ROCKS);
  g.regionSeeds.unshift({ x: g.cx, z: g.cz });

  // Signal towers on peaks, one per player, between the start and the mountains.
  const d = centreDist(g);
  if (!perPlayerPeaks(g, PEAK_ANGLES, [0.6, 0.7, 0.5, 0.8, 0.42, 0.9].map((k) => Math.max(100, d * k)))) return 'peaks';
  // Second and third city sites in each player's own lowland, clear of the ranges, the passes (the passes
  // are for forts) and the peaks.
  planCities(g);
  return '';
}

/** The ranges: massif presence from the arms and the valley ring, cut by the passes and ramps. */
function relief(g: Gen): void {
  const hub = g.hub!;
  const { heights, hw, res } = g;
  const ringOut = hub.radius + hub.ring;
  const rampEnd = ringOut + 8;
  // The plains around the valley ease toward one level, so every ramp climbs about as much.
  const around = meanHeight(g, hub.x, hub.z, rampEnd + 40);
  forDisc(g, hub.x, hub.z, rampEnd + 70, (i, d) => {
    heights[i] = heights[i]! + (around - heights[i]!) * (1 - smoothstep(rampEnd + 10, rampEnd + 70, d));
  });
  // Valley floor: above the plains at every ramp foot.
  let feet = 0;
  let highest = -Infinity;
  const footH: number[] = [];
  for (const r of hub.ramps) {
    const h = meanHeight(g, r.x, r.z, 10);
    footH.push(h);
    feet += h;
    highest = Math.max(highest, h);
  }
  hub.floor = Math.max(feet / hub.ramps.length + HUB_LIFT, highest + 4);
  // Each pass floor is an even slope between the ground at its two mouths.
  const mouths = g.passes.map((p) => ({
    a: meanHeight(g, p.x - p.ax * p.reach, p.z - p.az * p.reach, 10),
    b: meanHeight(g, p.x + p.ax * p.reach, p.z + p.az * p.reach, 10),
  }));
  for (let i = 0; i < heights.length; i++) {
    const x = (i % hw) * res;
    const z = Math.floor(i / hw) * res;
    let m = 0;
    let top = 0;
    for (const a of g.arms) {
      const f = a.field!;
      const d = f.dist[i]!;
      const p = 1 - smoothstep(f.half[i]! - 3, f.half[i]!, d);
      if (p > m) {
        m = p;
        top = a.height;
      }
    }
    const r = Math.hypot(x - hub.x, z - hub.z);
    const ringP = 1 - smoothstep(ringOut - 3, ringOut, r);
    if (ringP > m) {
      m = ringP;
      top = Math.max(top, 16);
    }
    let ground = heights[i]!;
    let cut = 0;
    // Pass corridors and the forts' niches: cut through the massif, floored with an even slope.
    for (let k = 0; k < g.passes.length; k++) {
      const p = g.passes[k]!;
      const dx = x - p.x;
      const dz = z - p.z;
      if (Math.abs(dx) > p.reach + 40 || Math.abs(dz) > p.reach + 40) continue;
      const along = dx * p.ax + dz * p.az;
      const lat = Math.abs(-dx * p.az + dz * p.ax);
      const dn = Math.hypot(x - p.fortX, z - p.fortZ);
      // The cut is a little wider than the pass: the cliff foot takes a few meters each side.
      const corridor = (1 - smoothstep(p.halfWidth + CLIFF_FOOT, p.halfWidth + CLIFF_FOOT + 3, lat)) * (1 - smoothstep(p.reach - 3, p.reach, Math.abs(along)));
      const niche = 1 - smoothstep(p.niche + CLIFF_FOOT, p.niche + CLIFF_FOOT + 3, dn);
      cut = Math.max(cut, corridor, niche);
      const flat = Math.max(
        (1 - smoothstep(p.reach - 3, p.reach + 14, Math.abs(along))) * (1 - smoothstep(p.halfWidth + CLIFF_FOOT, p.halfWidth + CLIFF_FOOT + 18, lat)),
        1 - smoothstep(p.niche + CLIFF_FOOT, p.niche + CLIFF_FOOT + 12, dn),
      );
      if (flat > 0) {
        const t = Math.min(1, Math.max(0, (along + p.reach) / (2 * p.reach)));
        const plane = mouths[k]!.a + (mouths[k]!.b - mouths[k]!.a) * t;
        ground = ground + (plane - ground) * flat;
      }
    }
    if (m <= 0 && r > rampEnd + 3) {
      heights[i] = ground;
      continue;
    }
    // Ramps down from the valley floor (level across), and the floor itself.
    const a = Math.atan2(x - hub.x, z - hub.z);
    for (let k = 0; k < hub.rampAngles.length; k++) {
      const gap = angleGap(a, hub.rampAngles[k]!);
      if (gap > Math.PI / 2) continue;
      const along = r * Math.cos(gap);
      const lat = r * Math.sin(gap);
      if (along > rampEnd + 3) continue;
      const w = (1 - smoothstep(RAMP_HALF, RAMP_HALF + 3, lat)) * (1 - smoothstep(rampEnd, rampEnd + 3, along));
      if (w <= 0) continue;
      const rampH = hub.floor + (footH[k]! - hub.floor) * Math.min(1, Math.max(0, (along - hub.radius) / (rampEnd - hub.radius)));
      ground = ground + (rampH - ground) * w;
      cut = Math.max(cut, w);
    }
    const floorP = 1 - smoothstep(hub.radius, hub.radius + 3, r);
    ground = ground + (hub.floor - ground) * floorP;
    const me = m * (1 - cut) * (1 - floorP);
    const rough = 1 + 0.14 * g.shapeN.fbm(x / 34, z / 34, 3);
    // Near the valley the massif stands well above its floor, whatever the plains do.
    const peak = Math.max(heights[i]! + top * rough, r < rampEnd + 40 ? hub.floor + 9 : -Infinity);
    heights[i] = ground + (peak - ground) * me;
    g.massif[i] = me;
  }
}

function sites(g: Gen, map: MapData, slope: Float32Array): string {
  const n = g.frames.length;
  const ruins = n === 2 ? 2 * g.rng.int(1, 2) : n;
  const d = centreDist(g);
  if (!placeCount(g, map, slope, 'ruins', ruins, midBand(g, 15, 110, 0.45, 0.9), d * 0.4, d * 0.8)) return 'ruins';
  return placeRelics(g, map, slope, d * 0.4, d * 0.85) ? '' : 'relics';
}

export const mountainPasses: KindDef = {
  plan,
  relief,
  sites,
  dirt: 0.32,
  depositOrbits: (g) => (g.players === 2 ? g.rng.int(3, 4) : 2),
};
