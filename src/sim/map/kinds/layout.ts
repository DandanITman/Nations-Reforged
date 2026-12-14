// Start layouts for 2 to 4 players (docs/TECH.md section 26.5) and start frames. A start frame is the
// capital's spot, its facing (toward the map centre) and its handedness: the same local offset in
// every frame gives the same place relative to each start, mirrored where the layout mirrors, so a
// start kit or a set of per-player sites laid out once in local terms is fair for everyone.

import type { Gen } from './gen';

export interface Pt {
  x: number;
  z: number;
}

export interface StartFrame {
  x: number;
  z: number;
  /** Facing toward the map centre: forward is (sin rot, cos rot). */
  rot: number;
  /** +1, or -1 where the layout mirrors this start (local +x flips). */
  hand: 1 | -1;
}

/** Facing from (x, z) toward (cx, cz). */
export const facingTo = (x: number, z: number, cx: number, cz: number): number => Math.atan2(cx - x, cz - z);

/** World point of a local offset: lz forward (toward the centre), lx along local +x (mirrored by hand). */
export function toWorld(f: StartFrame, lx: number, lz: number, out: Pt): Pt {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const ax = lx * f.hand;
  out.x = f.x + ax * c + lz * s;
  out.z = f.z - ax * s + lz * c;
  return out;
}

/** Local offset of a world point in a start frame (the inverse of toWorld). */
export function toLocal(f: StartFrame, x: number, z: number, out: Pt): Pt {
  const c = Math.cos(f.rot);
  const s = Math.sin(f.rot);
  const dx = x - f.x;
  const dz = z - f.z;
  out.x = (dx * c - dz * s) * f.hand;
  out.z = dx * s + dz * c;
  return out;
}

/** Local offset at `dist` meters and angle `ang` (0 = forward, +90 degrees = local +x). */
export const polar = (ang: number, dist: number): Pt => ({ x: Math.sin(ang) * dist, z: Math.cos(ang) * dist });

function frame(x: number, z: number, cx: number, cz: number, hand: 1 | -1): StartFrame {
  return { x, z, rot: facingTo(x, z, cx, cz), hand };
}

/**
 * Corner starts. 2 players: south-west and north-east (opposite corners, mirror images across the
 * line through the centre square to them). 4 players: south-west, north-east, north-west, south-east
 * (every corner; players 0 and 1 face each other as in a 2 player game).
 */
export function cornerLayout(w: number, d: number, players: 2 | 4, inset: number, insetZ = inset): StartFrame[] {
  const cx = w / 2;
  const cz = d / 2;
  const x0 = inset;
  const z0 = d - insetZ;
  const out = [frame(x0, z0, cx, cz, 1), frame(w - x0, d - z0, cx, cz, -1)];
  if (players === 4) {
    // Player 1 is the 180 degree turn of player 0 (hand +1); 2 and 3 are its mirror images.
    out[1]!.hand = 1;
    out.push(frame(x0, d - z0, cx, cz, -1), frame(w - x0, z0, cx, cz, -1));
  }
  return out;
}

/** Change the footprint between seeds, keeping opposing starts and their resource kits fair. */
export function variedCorners(g: Gen, players: 2 | 4, inset: number): StartFrame[] {
  if (g.landscape.insetX === 0 && g.landscape.insetZ === 0) return cornerLayout(g.width, g.depth, players, inset);
  return cornerLayout(g.width, g.depth, players,
    Math.max(76, inset + g.landscape.insetX), Math.max(76, inset + g.landscape.insetZ));
}

/** 3 starts at 120 degrees on a circle of radius r around the centre; the first at angle a0. */
export function ringLayout(w: number, d: number, a0: number, r: number): StartFrame[] {
  const cx = w / 2;
  const cz = d / 2;
  const out: StartFrame[] = [];
  for (let k = 0; k < 3; k++) {
    const a = a0 + (k * Math.PI * 2) / 3;
    out.push(frame(cx + Math.sin(a) * r, cz + Math.cos(a) * r, cx, cz, 1));
  }
  return out;
}

/**
 * 3 starts in a triangle: one in the middle of the south edge band (`south` m in), two in the
 * northern corners (`corner` m in), mirror images of each other.
 */
export function triangleLayout(w: number, d: number, south: number, corner: number): StartFrame[] {
  const cx = w / 2;
  const cz = d / 2;
  return [frame(cx, d - south, cx, cz, 1), frame(w - corner, corner, cx, cz, 1), frame(corner, corner, cx, cz, -1)];
}

/** Angle (direction (sin a, cos a)) from the map centre to a point. */
export const angleFromCentre = (x: number, z: number, cx: number, cz: number): number => Math.atan2(x - cx, z - cz);

/** Smallest absolute difference between two angles. */
export function angleGap(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d > Math.PI ? Math.PI * 2 - d : d;
}
