// Shared forms for wonders, landmarks and map sites (docs/TECH.md 26.6): steps, skirt roofs, ridge
// ornaments, conifers and old trees, sphinxes, ships, Gothic pinnacles and windows, earth banks and
// trilithons. Model space as the kit: y up, the front looks along +z.

import type { RGB } from '../../world/palette';
import { lin } from '../../world/palette';
import { Layer, type Mesher, type P3 } from './Mesher';
import { banner, PAD_Y } from './parts';
import { COMMON, tone, type Style } from './style';

export const BRONZE = lin(0x5d5a3c);
export const SAND = lin(0xd8c494);
export const GRAVEL_WHITE = lin(0xdcd8cc);
export const CYPRESS = lin(0xc9a87c);
export const HONEY = lin(0xcdb98c);
export const COPPER_GREEN = lin(0x5e9a84);
export const IRON_WHITE = lin(0xeceae4);
export const GLASS_PALE = lin(0x9cc3d2);
export const HULL_BLACK = lin(0x2a2826);
export const HULL_RED = lin(0x8e2f24);
export const LIMESTONE = lin(0xe3d8bd);

/**
 * Steps from the front edge z1 (low) back to z0 (high) between x0 and x1, from y0 up to y1 in `n`
 * treads. Each tread reaches back to z0 so the flight reads as solid.
 */
export function steps(m: Mesher, col: RGB, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const front = z1 - ((z1 - z0) * i) / n;
    m.set(tone(col, i % 2 === 0 ? 1 : 0.93)).box(x0, y0 - 0.3, z0, x1, y0 + ((y1 - y0) * (i + 1)) / n, front);
  }
}

/**
 * A skirt roof (mokoshi, pent roof) around a w by d wall box at height y: four sloping slabs that run
 * `out` m out and `drop` m down, meeting on the corner diagonals.
 */
export function skirtRoof(m: Mesher, col: RGB, edge: RGB, cx: number, cz: number, w: number, d: number, y: number, out: number, drop: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const ow = hw + out;
  const od = hd + out;
  const y1 = y - drop;
  m.set(col);
  m.slab([cx - hw, y, cz + hd], [cx + hw, y, cz + hd], [cx + ow, y1, cz + od], [cx - ow, y1, cz + od], 0.14, [0, 1, 1]);
  m.slab([cx + hw, y, cz - hd], [cx - hw, y, cz - hd], [cx - ow, y1, cz - od], [cx + ow, y1, cz - od], 0.14, [0, 1, -1]);
  m.slab([cx + hw, y, cz + hd], [cx + hw, y, cz - hd], [cx + ow, y1, cz - od], [cx + ow, y1, cz + od], 0.14, [1, 1, 0]);
  m.slab([cx - hw, y, cz - hd], [cx - hw, y, cz + hd], [cx - ow, y1, cz + od], [cx - ow, y1, cz - od], 0.14, [-1, 1, 0]);
  // Dark fascia along the eaves.
  m.set(edge);
  m.box(cx - ow, y1 - 0.22, cz + od - 0.08, cx + ow, y1, cz + od);
  m.box(cx - ow, y1 - 0.22, cz - od, cx + ow, y1, cz - od + 0.08);
  m.box(cx + ow - 0.08, y1 - 0.22, cz - od, cx + ow, y1, cz + od);
  m.box(cx - ow, y1 - 0.22, cz - od, cx - ow + 0.08, y1, cz + od);
}

/** Golden shibi: fin-shaped ornaments that crown both ends of a ridge along x at height y. */
export function shibi(m: Mesher, x0: number, x1: number, z: number, y: number, size: number): void {
  m.set(COMMON.gold);
  for (const [x, dir] of [
    [x0, -1],
    [x1, 1],
  ] as const) {
    m.frustum(x, z, y - 0.1, y + size * 0.9, size * 0.42, size * 0.3, size * 0.2, size * 0.16);
    m.beam([x, y + size * 0.8, z], [x - dir * size * 0.38, y + size * 1.15, z], size * 0.16);
  }
}

/** Crossed chigi boards at both gable ends and katsuogi logs over a ridge along x. */
export function chigiRidge(m: Mesher, wood: RGB, cap: RGB, halfLen: number, cz: number, top: number, logs: number, size = 1): void {
  m.set(wood);
  for (const sx of [-1, 1]) {
    const x = sx * (halfLen - 0.05);
    m.beam([x, top - 1.0 * size, cz - 0.9 * size], [x, top + 1.0 * size, cz + 0.75 * size], 0.13 * size);
    m.beam([x, top - 1.0 * size, cz + 0.9 * size], [x, top + 1.0 * size, cz - 0.75 * size], 0.13 * size);
  }
  for (let i = 0; i < logs; i++) {
    const x = -halfLen + 1.0 + (i * (halfLen * 2 - 2.0)) / Math.max(1, logs - 1);
    m.set(wood).rod([x, top + 0.14, cz - 0.6 * size], [x, top + 0.14, cz + 0.6 * size], 0.16 * size, 6);
    m.set(cap).cyl(x, cz + 0.6 * size, top - 0.02, top + 0.3, 0.17 * size, 0.17 * size, 6);
    m.cyl(x, cz - 0.6 * size, top - 0.02, top + 0.3, 0.17 * size, 0.17 * size, 6);
  }
}

/** A sacred conifer (sugi): a trunk and three stacked cones, `h` tall (prop layer). */
export function cedar(m: Mesher, x: number, z: number, h: number, col: RGB = COMMON.leafDark): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(lin(0x4a3527)).cyl(x, z, PAD_Y - 0.2, PAD_Y + h * 0.4, h * 0.05, h * 0.035, 6);
  for (let k = 0; k < 3; k++) {
    const y0 = PAD_Y + h * (0.22 + k * 0.2);
    m.set(tone(col, 1 + k * 0.06)).cyl(x, z, y0, y0 + h * (0.42 - k * 0.04), h * (0.18 - k * 0.04), 0, 7, false, true);
  }
  m.layer = l;
}

/**
 * An old broad tree: a thick leaning trunk with two limbs and three lumpy crowns, `h` tall (prop layer).
 * `seed` turns the lean and the crowns so a ring of them does not repeat.
 */
export function oldTree(m: Mesher, x: number, z: number, h: number, seed: number, leaf: RGB = COMMON.leafDark): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  const bark = lin(0x4d3a2a);
  const a = seed * 2.39;
  const lx = Math.sin(a) * h * 0.08;
  const lz = Math.cos(a) * h * 0.08;
  const fork: P3 = [x + lx, PAD_Y + h * 0.45, z + lz];
  m.set(bark).rod([x, PAD_Y - 0.3, z], fork, h * 0.07, 7);
  m.set(tone(bark, 1.1)).cyl(x, z, PAD_Y - 0.2, PAD_Y + 0.5, h * 0.11, h * 0.07, 7, false);
  for (let k = 0; k < 3; k++) {
    const b = a + k * 2.1;
    const r = h * 0.2;
    const cx = fork[0] + Math.sin(b) * r;
    const cz = fork[2] + Math.cos(b) * r;
    const cy = PAD_Y + h * (0.62 + 0.08 * (k % 2));
    m.set(bark).rod(fork, [cx, cy, cz], h * 0.04, 5);
    const cr = h * (0.26 + 0.04 * ((k + seed) % 2));
    m.set(tone(leaf, 0.94 + 0.08 * k)).cyl(cx, cz, cy - cr * 0.5, cy + cr * 0.35, cr * 0.8, cr, 7, false, true);
    m.cyl(cx, cz, cy + cr * 0.35, cy + cr * 1.05, cr, cr * 0.25, 7, true);
  }
  m.layer = l;
}

/**
 * A recumbent sphinx facing local +z on its plinth, `k` = 1 for a 3.2 m long one. A ram's head with
 * curled horns when `ram`, else a pharaoh's face under a striped nemes.
 */
export function sphinx(m: Mesher, x: number, z: number, rot: number, k: number, col: RGB, nemes: RGB, ram = false): void {
  m.push().move(x, 0, z).turn(rot);
  m.set(tone(col, 0.88)).box(-0.65 * k, PAD_Y - 0.3, -1.65 * k, 0.65 * k, PAD_Y + 0.35 * k, 1.65 * k);
  const y0 = PAD_Y + 0.35 * k;
  m.set(col);
  // Haunches and back.
  m.frustum(0, -0.55 * k, y0, y0 + 0.85 * k, 1.0 * k, 1.9 * k, 0.8 * k, 1.5 * k);
  // Chest and forelegs.
  m.box(-0.42 * k, y0, 0.2 * k, 0.42 * k, y0 + 1.05 * k, 0.75 * k);
  for (const sx of [-1, 1]) m.box(sx * 0.32 * k - 0.13 * k, y0, 0.6 * k, sx * 0.32 * k + 0.13 * k, y0 + 0.24 * k, 1.55 * k);
  // Tail along the flank.
  m.box(0.42 * k, y0, -1.45 * k, 0.5 * k, y0 + 0.12 * k, -0.4 * k);
  const hy = y0 + 1.0 * k;
  if (ram) {
    m.set(tone(col, 0.95)).frustum(0, 0.62 * k, hy - 0.2 * k, hy + 0.5 * k, 0.5 * k, 0.75 * k, 0.4 * k, 0.55 * k);
    m.box(-0.14 * k, hy - 0.1 * k, 0.9 * k, 0.14 * k, hy + 0.25 * k, 1.12 * k);
    m.set(tone(col, 0.8));
    for (const sx of [-1, 1]) {
      m.rod([sx * 0.22 * k, hy + 0.35 * k, 0.55 * k], [sx * 0.42 * k, hy + 0.2 * k, 0.35 * k], 0.09 * k, 5);
      m.rod([sx * 0.42 * k, hy + 0.2 * k, 0.35 * k], [sx * 0.4 * k, hy - 0.08 * k, 0.6 * k], 0.08 * k, 5);
    }
  } else {
    // Nemes: a striped headcloth with lappets over the chest, and the face.
    m.set(nemes).frustum(0, 0.45 * k, hy - 0.05 * k, hy + 0.62 * k, 0.78 * k, 0.6 * k, 0.48 * k, 0.4 * k);
    for (const sx of [-1, 1]) m.box(sx * 0.3 * k - 0.09 * k, hy - 0.55 * k, 0.55 * k, sx * 0.3 * k + 0.09 * k, hy + 0.2 * k, 0.78 * k);
    m.set(tone(col, 1.04)).box(-0.22 * k, hy, 0.66 * k, 0.22 * k, hy + 0.5 * k, 0.88 * k);
    m.set(tone(col, 0.7)).box(-0.16 * k, hy + 0.3 * k, 0.86 * k, 0.16 * k, hy + 0.36 * k, 0.9 * k);
  }
  m.pop();
}

/** A seated colossus facing local +z (Egyptian king on a throne), `h` tall. */
export function colossus(m: Mesher, x: number, z: number, rot: number, h: number, col: RGB, nemes: RGB): void {
  m.push().move(x, 0, z).turn(rot);
  const k = h / 4;
  m.set(tone(col, 0.88)).box(-0.75 * k, PAD_Y - 0.3, -0.8 * k, 0.75 * k, PAD_Y + 0.3 * k, 0.9 * k);
  const y0 = PAD_Y + 0.3 * k;
  m.set(tone(col, 0.94)).box(-0.62 * k, y0, -0.7 * k, 0.62 * k, y0 + 1.4 * k, 0.1 * k);
  m.set(col);
  m.box(-0.45 * k, y0 + 1.0 * k, -0.4 * k, 0.45 * k, y0 + 1.25 * k, 0.75 * k);
  for (const sx of [-1, 1]) m.box(sx * 0.22 * k - 0.16 * k, y0, 0.45 * k, sx * 0.22 * k + 0.16 * k, y0 + 1.05 * k, 0.75 * k);
  m.frustum(0, -0.2 * k, y0 + 1.25 * k, y0 + 2.6 * k, 0.9 * k, 0.55 * k, 0.78 * k, 0.45 * k);
  m.set(nemes).frustum(0, -0.15 * k, y0 + 2.55 * k, y0 + 3.4 * k, 0.75 * k, 0.6 * k, 0.45 * k, 0.4 * k);
  for (const sx of [-1, 1]) m.box(sx * 0.26 * k - 0.08 * k, y0 + 2.1 * k, 0.06 * k, sx * 0.26 * k + 0.08 * k, y0 + 2.9 * k, 0.2 * k);
  m.set(tone(col, 1.04)).box(-0.2 * k, y0 + 2.6 * k, 0.05 * k, 0.2 * k, y0 + 3.15 * k, 0.24 * k);
  m.set(COMMON.gold).cyl(0, -0.15 * k, y0 + 3.35 * k, y0 + 3.7 * k, 0.12 * k, 0.04 * k, 5);
  m.pop();
}

/**
 * A three-masted East Indiaman along local z (bow toward +z), `L` long: dark hull with a raised
 * stern castle, canvas sails on yards and the owner's flag at the stern.
 */
export function sailingShip(m: Mesher, s: Style, x: number, z: number, rot: number, L: number): void {
  m.push().move(x, 0, z).turn(rot);
  const B = L * 0.24;
  const hull = lin(0x4a3424);
  m.set(hull).frustum(0, 0, PAD_Y - 0.9, PAD_Y + 0.7, B * 0.6, L * 0.78, B, L * 0.86);
  // Bow wedge and the stern castle.
  m.tri([-B / 2, PAD_Y + 0.7, L * 0.43], [B / 2, PAD_Y + 0.7, L * 0.43], [0, PAD_Y + 1.0, L * 0.5], [0, 1, 1]);
  m.set(tone(hull, 0.9)).quad([-B / 2, PAD_Y + 0.7, L * 0.43], [0, PAD_Y + 1.0, L * 0.5], [0, PAD_Y - 0.5, L * 0.44], [-B * 0.3, PAD_Y - 0.9, L * 0.39], [-1, 0, 1]);
  m.quad([B / 2, PAD_Y + 0.7, L * 0.43], [0, PAD_Y + 1.0, L * 0.5], [0, PAD_Y - 0.5, L * 0.44], [B * 0.3, PAD_Y - 0.9, L * 0.39], [1, 0, 1]);
  m.set(hull).box(-B / 2, PAD_Y + 0.7, -L * 0.43, B / 2, PAD_Y + 1.7, -L * 0.25);
  m.set(COMMON.gold).box(-B / 2 - 0.02, PAD_Y + 1.2, -L * 0.43, B / 2 + 0.02, PAD_Y + 1.32, -L * 0.25);
  m.set(s.wood).box(-B / 2 + 0.1, PAD_Y + 0.62, -L * 0.42, B / 2 - 0.1, PAD_Y + 0.72, L * 0.42);
  // Masts, yards and sails.
  const masts: [number, number][] = [
    [L * 0.24, L * 0.62],
    [0, L * 0.78],
    [-L * 0.2, L * 0.55],
  ];
  for (const [mz, mh] of masts) {
    m.set(s.timber).cyl(0, mz, PAD_Y + 0.6, PAD_Y + 0.7 + mh, 0.09, 0.05, 5);
    for (const [f, w] of [
      [0.42, 0.8],
      [0.78, 0.6],
    ] as const) {
      const y = PAD_Y + 0.7 + mh * f;
      const half = B * w * 1.1;
      m.set(s.timber).box(-half, y - 0.04, mz - 0.04, half, y + 0.04, mz + 0.04);
      m.set(COMMON.canvas).panel([-half * 0.95, y - 0.05, mz + 0.06], [half * 0.95, y - 0.05, mz + 0.06], [half * 0.85, y - mh * 0.28, mz + 0.18], [-half * 0.85, y - mh * 0.28, mz + 0.18], [0, 0, 1]);
    }
  }
  // Bowsprit and the stern flag in the owner's colour.
  m.set(s.timber).beam([0, PAD_Y + 0.9, L * 0.45], [0, PAD_Y + 1.8, L * 0.62], 0.08);
  banner(m, s, 0, -L * 0.42, PAD_Y + 1.7, 2.0, 1.1, 0.7, 'flag', 1);
  m.pop();
}

/**
 * A paddle-and-screw era steamship along local z (bow +z), `L` long: black hull with a red waterline,
 * a white deckhouse, a tall funnel banded in the owner's colour, two masts and a stern flag.
 */
export function steamship(m: Mesher, s: Style, x: number, z: number, rot: number, L: number): void {
  m.push().move(x, 0, z).turn(rot);
  const B = L * 0.2;
  m.set(HULL_RED).frustum(0, 0, PAD_Y - 0.9, PAD_Y - 0.25, B * 0.7, L * 0.8, B * 0.95, L * 0.88);
  m.set(HULL_BLACK).frustum(0, 0, PAD_Y - 0.25, PAD_Y + 0.75, B * 0.95, L * 0.88, B, L * 0.9);
  m.tri([-B / 2, PAD_Y + 0.75, L * 0.45], [B / 2, PAD_Y + 0.75, L * 0.45], [0, PAD_Y + 0.9, L * 0.52], [0, 1, 1]);
  m.quad([-B / 2, PAD_Y + 0.75, L * 0.45], [0, PAD_Y + 0.9, L * 0.52], [0, PAD_Y - 0.6, L * 0.47], [-B * 0.35, PAD_Y - 0.9, L * 0.4], [-1, 0, 1]);
  m.quad([B / 2, PAD_Y + 0.75, L * 0.45], [0, PAD_Y + 0.9, L * 0.52], [0, PAD_Y - 0.6, L * 0.47], [B * 0.35, PAD_Y - 0.9, L * 0.4], [1, 0, 1]);
  m.set(s.wood).box(-B / 2 + 0.08, PAD_Y + 0.68, -L * 0.44, B / 2 - 0.08, PAD_Y + 0.78, L * 0.44);
  m.set(IRON_WHITE).box(-B * 0.32, PAD_Y + 0.78, -L * 0.18, B * 0.32, PAD_Y + 1.6, L * 0.12);
  m.set(tone(IRON_WHITE, 0.92)).box(-B * 0.36, PAD_Y + 1.6, -L * 0.2, B * 0.36, PAD_Y + 1.72, L * 0.14);
  m.set(COMMON.black);
  for (let i = 0; i < 5; i++) m.box(B * 0.32, PAD_Y + 1.1, -L * 0.15 + i * L * 0.055, B * 0.33, PAD_Y + 1.35, -L * 0.12 + i * L * 0.055);
  // Funnel with a band of the owner's colour.
  m.set(HULL_BLACK).cyl(0, -L * 0.02, PAD_Y + 1.7, PAD_Y + 4.0, B * 0.2, B * 0.18, 8);
  m.player(1).cyl(0, -L * 0.02, PAD_Y + 3.0, PAD_Y + 3.5, B * 0.205, B * 0.205, 8, false);
  // Masts with furled sails.
  for (const [mz, mh] of [
    [L * 0.3, 4.4],
    [-L * 0.3, 3.8],
  ] as const) {
    m.set(s.timber).cyl(0, mz, PAD_Y + 0.7, PAD_Y + 0.7 + mh, 0.07, 0.04, 5);
    m.box(-B * 0.6, PAD_Y + 0.7 + mh * 0.62, mz - 0.03, B * 0.6, PAD_Y + 0.75 + mh * 0.62, mz + 0.03);
    m.set(COMMON.canvas).rod([-B * 0.55, PAD_Y + 0.62 + mh * 0.62, mz], [B * 0.55, PAD_Y + 0.62 + mh * 0.62, mz], 0.09, 5);
  }
  banner(m, s, 0, -L * 0.43, PAD_Y + 0.78, 1.9, 1.0, 0.65, 'flag', 1);
  m.pop();
}

/** A Gothic pinnacle: a square shaft turned 45 degrees and a tall pyramid cap, standing at y. */
export function pinnacle(m: Mesher, col: RGB, x: number, z: number, y: number, h: number, r: number): void {
  m.set(col).cyl(x, z, y, y + h * 0.45, r, r, 4, false, false, Math.PI / 4);
  m.set(tone(col, 0.94)).cyl(x, z, y + h * 0.45, y + h, r * 1.15, 0, 4, false, false, Math.PI / 4);
}

/**
 * A tall pointed-arch window on a face (face frame: centred at u, sill at y, facing +z): a dark
 * opening with a pointed head and a stone mullion.
 */
export function gothicWindow(m: Mesher, glass: RGB, frame: RGB, u: number, y: number, w: number, h: number): void {
  const hw = w / 2;
  m.set(glass).box(u - hw, y, -0.02, u + hw, y + h, 0.05);
  m.tri([u - hw, y + h, 0.05], [u + hw, y + h, 0.05], [u, y + h + w * 0.75, 0.05], [0, 0, 1]);
  m.set(frame).box(u - 0.04, y, 0.05, u + 0.04, y + h + w * 0.5, 0.09);
  m.box(u - hw - 0.08, y - 0.1, -0.02, u + hw + 0.08, y, 0.1);
}

/**
 * A low earth bank on a ring from radius r0 to r1 round (cx, cz), `h` high at its crest, with a gap
 * of `gapHalf` radians either side of the direction `gapAt` (0 = toward +z).
 */
export function ringBank(m: Mesher, col: RGB, cx: number, cz: number, r0: number, r1: number, y: number, h: number, n: number, gapAt = 0, gapHalf = 0): void {
  const rm = (r0 + r1) / 2;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const off = Math.abs(((am - gapAt + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (gapHalf > 0 && off < gapHalf) continue;
    const p = (a: number, r: number, yy: number): P3 => [cx + Math.sin(a) * r, yy, cz + Math.cos(a) * r];
    m.set(tone(col, 0.94)).quad(p(a0, r0, y), p(a1, r0, y), p(a1, rm, y + h), p(a0, rm, y + h), [-Math.sin(am), 1, -Math.cos(am)]);
    m.set(col).quad(p(a0, rm, y + h), p(a1, rm, y + h), p(a1, r1, y), p(a0, r1, y), [Math.sin(am), 1, Math.cos(am)]);
  }
}

/** A flat ring band (ditch, path, ring of gravel) from r0 to r1 round (cx, cz) at height y. */
export function ringBand(m: Mesher, col: RGB, cx: number, cz: number, r0: number, r1: number, y: number, n: number): void {
  m.set(col);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    m.quad([cx + Math.sin(a0) * r0, y, cz + Math.cos(a0) * r0], [cx + Math.sin(a1) * r0, y, cz + Math.cos(a1) * r0], [cx + Math.sin(a1) * r1, y, cz + Math.cos(a1) * r1], [cx + Math.sin(a0) * r1, y, cz + Math.cos(a0) * r1], [0, 1, 0]);
  }
}

/** A trilithon: two uprights `gap` apart (inner faces) and a lintel, facing along angle `a`. */
export function trilithon(m: Mesher, col: RGB, x: number, z: number, a: number, w: number, h: number, gap: number): void {
  m.push().move(x, 0, z).turn(a);
  const t = w * 0.55;
  m.set(col);
  for (const sx of [-1, 1]) m.frustum(sx * (gap / 2 + w / 2), 0, PAD_Y - 0.4, PAD_Y + h, w, t, w * 0.86, t * 0.9);
  m.set(tone(col, 1.05)).box(-gap / 2 - w * 0.95, PAD_Y + h - 0.02, -t * 0.42, gap / 2 + w * 0.95, PAD_Y + h + w * 0.42, t * 0.42);
  m.pop();
}

/** A campfire: a ring of stones, crossed logs and a flame (prop layer). */
export function campfire(m: Mesher, s: Style, x: number, z: number, r = 0.6): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(COMMON.ash).cyl(x, z, PAD_Y - 0.05, PAD_Y + 0.06, r, r * 0.95, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    m.set(tone(s.stone, 0.9 + 0.1 * (i % 2))).block(x + Math.sin(a) * r, PAD_Y - 0.05, z + Math.cos(a) * r, 0.26, 0.22, 0.26);
  }
  m.set(COMMON.charred);
  m.rod([x - r * 0.6, PAD_Y + 0.12, z - r * 0.2], [x + r * 0.6, PAD_Y + 0.3, z + r * 0.2], 0.08, 5);
  m.rod([x - r * 0.2, PAD_Y + 0.12, z + r * 0.6], [x + r * 0.2, PAD_Y + 0.3, z - r * 0.6], 0.08, 5);
  m.set([0.95, 0.45, 0.1]).cyl(x, z, PAD_Y + 0.12, PAD_Y + 0.85, r * 0.45, 0, 6, false);
  m.set([1.0, 0.75, 0.25]).cyl(x, z, PAD_Y + 0.12, PAD_Y + 0.55, r * 0.25, 0, 5, false);
  m.layer = l;
}
