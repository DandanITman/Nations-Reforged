// Egyptian wonders (GDD 5.9, docs/TECH.md 26.6): the Lighthouse of Alexandria (square, octagonal and
// round tiers with the fire and a statue on top, the ramp and a walled terrace), Karnak Temple (the
// great pylon, an avenue of ram sphinxes, colossi, obelisks and the hypostyle hall), the Suez Canal
// Works (a canal with a steamship, the Port Said lighthouse, the domed company house and a dredging
// crane) and the Great Pyramid with its temple, the Sphinx and the queens' pyramids, the Great Wonder.

import type { Mesher } from './Mesher';
import { colossus, COPPER_GREEN, IRON_WHITE, LIMESTONE, SAND, sphinx, steamship } from './monuments';
import { banner, FOUNDATION, hall, pad, PAD_Y, patch } from './parts';
import { column, domeOnDrum, obelisk, palm, pylon } from './forms';
import { water } from './fortParts';
import { crane, oreCart, spoilHeap } from './props';
import { COMMON, mix, tone, type Style } from './style';
import { lin } from '../../world/palette';

const FIRE = lin(0xf08a24);
const FIRE_CORE = lin(0xffd36a);

// ---------------------------------------------------------------------------------------------
// Lighthouse of Alexandria (14 x 14, era 1).
// ---------------------------------------------------------------------------------------------

export function lighthouse(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, SAND, 0.4));
  // A walled terrace with corner turrets flying the owner's pennants.
  const t = 6.4;
  const ty = PAD_Y + 0.8;
  m.set(tone(LIMESTONE, 0.9)).box(-t, FOUNDATION, -t, t, ty, t);
  m.set(tone(LIMESTONE, 0.96));
  m.box(-t, ty, t - 0.35, -1.1, ty + 0.7, t);
  m.box(1.1, ty, t - 0.35, t, ty + 0.7, t);
  m.box(-t, ty, -t, t, ty + 0.7, -t + 0.35);
  m.box(-t, ty, -t + 0.35, -t + 0.35, ty + 0.7, t - 0.35);
  m.box(t - 0.35, ty, -t + 0.35, t, ty + 0.7, t - 0.35);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (t - 0.55);
      const z = sz * (t - 0.55);
      m.set(LIMESTONE).cyl(x, z, PAD_Y - 0.3, ty + 1.9, 0.75, 0.68, 8, false);
      m.set(tone(LIMESTONE, 0.9)).cyl(x, z, ty + 1.9, ty + 2.15, 0.85, 0.85, 8);
      banner(m, s, x, z, ty + 2.15, 2.2, 0.9, 0.6, 'pennant', sx > 0 ? -1 : 1);
    }
  }
  // Tier 1: the great square tower, battered, with window slits and a cornice.
  const cz = -0.6;
  const y0 = ty;
  const h1 = 12.4;
  m.set(LIMESTONE).frustum(0, cz, y0, y0 + h1, 6.0, 6.0, 5.0, 5.0);
  m.body(-3.0, cz - 3.0, 3.0, cz + 3.0, y0 + h1);
  m.set(COMMON.black);
  for (let r = 0; r < 4; r++) {
    const yy = y0 + 2.6 + r * 2.6;
    const half = (6.0 - (yy - y0) / h1) / 2 + 0.02;
    for (const u of [-1.2, 1.2]) {
      if (r === 0 && u < 0) continue;
      m.box(u - 0.14, yy, cz + half - 0.05, u + 0.14, yy + 0.7, cz + half + 0.03);
      m.box(u - 0.14, yy, cz - half - 0.03, u + 0.14, yy + 0.7, cz - half + 0.05);
      m.box(half - 0.05, yy, cz + u - 0.14, half + 0.03, yy + 0.7, cz + u + 0.14);
      m.box(-half - 0.03, yy, cz + u - 0.14, -half + 0.05, yy + 0.7, cz + u + 0.14);
    }
  }
  // The ramp up to the door on the front face, on two arches.
  const doorY = y0 + 3.8;
  const doorZ = cz + (6.0 - (doorY - y0) / h1) / 2;
  m.set(tone(LIMESTONE, 0.94)).slab([-0.75, y0 + 0.05, t - 0.4], [0.75, y0 + 0.05, t - 0.4], [0.75, doorY, doorZ + 0.05], [-0.75, doorY, doorZ + 0.05], 0.4, [0, 1, 1]);
  m.set(tone(LIMESTONE, 0.86));
  for (const f of [0.35, 0.7]) {
    const z = t - 0.4 + (doorZ - (t - 0.4)) * f;
    m.box(-0.6, y0 - 0.05, z - 0.25, 0.6, y0 + (doorY - y0) * f - 0.3, z + 0.25);
  }
  m.set(COMMON.black).box(-0.45, doorY, doorZ - 0.06, 0.45, doorY + 1.5, doorZ + 0.04);
  m.set(tone(LIMESTONE, 0.92)).frustum(0, cz, y0 + h1, y0 + h1 + 0.45, 5.0, 5.0, 5.6, 5.6);
  // Tritons blowing conches on the corners of the first roof.
  const r1 = y0 + h1 + 0.45;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 2.45;
      const z = cz + sz * 2.45;
      m.set(tone(LIMESTONE, 0.98)).block(x, r1, z, 0.5, 0.35, 0.5);
      m.set(COMMON.gold).cyl(x, z, r1 + 0.35, r1 + 1.3, 0.2, 0.15, 6);
      m.cyl(x, z, r1 + 1.3, r1 + 1.6, 0.13, 0.13, 6);
      m.rod([x, r1 + 1.45, z], [x + sx * 0.35, r1 + 1.7, z + sz * 0.35], 0.07, 5);
    }
  }
  // Tier 2: the octagon with a balcony.
  const y1 = r1;
  const h2 = 5.4;
  m.set(tone(LIMESTONE, 1.03)).cyl(0, cz, y1, y1 + h2, 2.05, 1.8, 8, false, false, Math.PI / 8);
  m.set(COMMON.black);
  for (let i = 0; i < 8; i += 2) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2 + Math.PI / 8;
    m.tbox(Math.sin(a) * 1.92, y1 + 2.2, cz + Math.cos(a) * 1.92, 0.3, 0.8, 0.12, a);
  }
  m.set(tone(LIMESTONE, 0.92)).cyl(0, cz, y1 + h2, y1 + h2 + 0.3, 2.3, 2.3, 8, true, true, Math.PI / 8);
  // Tier 3: the round lantern with the fire, the dome and the statue.
  const y2 = y1 + h2 + 0.3;
  m.set(LIMESTONE).cyl(0, cz, y2, y2 + 0.3, 1.5, 1.5, 10);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    m.set(tone(LIMESTONE, 1.02)).cyl(Math.sin(a) * 1.3, cz + Math.cos(a) * 1.3, y2 + 0.3, y2 + 2.8, 0.13, 0.11, 6, false);
  }
  m.set(FIRE).cyl(0, cz, y2 + 0.3, y2 + 2.2, 0.95, 0, 7, false);
  m.set(FIRE_CORE).cyl(0, cz, y2 + 0.3, y2 + 1.5, 0.55, 0, 6, false);
  m.set(COMMON.gold).rod([0, y2 + 1.4, cz - 1.05], [0, y2 + 1.4, cz - 0.95], 0.6, 10);
  m.set(tone(LIMESTONE, 0.95)).cyl(0, cz, y2 + 2.8, y2 + 3.1, 1.6, 1.6, 10);
  m.set(LIMESTONE).dome(0, cz, y2 + 3.1, 1.35, 0.85, 10, 3);
  // Zeus the Saviour in bronze with a sceptre.
  const ys = y2 + 3.9;
  m.set(COMMON.gold).block(0, ys - 0.05, cz, 0.6, 0.25, 0.6);
  m.set(lin(0x7a6a3c)).frustum(0, cz, ys + 0.2, ys + 1.5, 0.55, 0.4, 0.45, 0.32);
  m.cyl(0, cz, ys + 1.5, ys + 1.85, 0.16, 0.14, 6);
  m.rod([0.32, ys + 0.2, cz + 0.05], [0.36, ys + 2.4, cz + 0.05], 0.04, 4);
}

// ---------------------------------------------------------------------------------------------
// Karnak Temple (22 x 18, era 2).
// ---------------------------------------------------------------------------------------------

export function karnak(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, SAND, 0.5));
  patch(m, -1.0, 2.0, 1.0, hd - 0.1, tone(s.stone, 1.06));
  // Avenue of ram-headed sphinxes and the colossi before the pylon.
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) sphinx(m, sx * 2.0, 5.7 + k * 1.3, sx > 0 ? -Math.PI / 2 : Math.PI / 2, 0.45, s.stone, s.accent, true);
    colossus(m, sx * 3.7, 5.5, 0, 4.2, s.stone, s.accent);
  }
  // The great pylon with the owner's pennants on its flagpoles.
  pylon(m, s, 0, 3.4, 16.4, 2.4, 10.2, 2.6);
  m.body(-8.2, 2.2, 8.2, 4.6, PAD_Y + 10.2);
  for (const sx of [-1, 1]) banner(m, s, sx * 1.8, 4.8, PAD_Y, 13.0, 1.4, 0.9, 'flag', sx > 0 ? 1 : -1);
  // Obelisks in the court.
  for (const sx of [-1, 1]) obelisk(m, sx * 3.4, 1.0, 0.72, 12.0, tone(s.stone, 1.04));
  // The hypostyle hall: a forest of papyrus columns, the tall nave in the middle, roofed in stone.
  const z0 = -0.2;
  const z1 = -8.2;
  const rows = [-1.0, -3.3, -5.6, -7.6];
  for (const z of rows) {
    for (const x of [-6.3, -3.9, 3.9, 6.3]) column(m, s, x, z, PAD_Y, 5.8, 0.5, s.stone);
    for (const x of [-1.5, 1.5]) column(m, s, x, z, PAD_Y, 7.6, 0.6, s.stone);
  }
  const ry = PAD_Y + 5.8;
  m.set(tone(s.stone, 0.95));
  m.box(-7.4, ry, z1, -2.3, ry + 0.55, z0);
  m.box(2.3, ry, z1, 7.4, ry + 0.55, z0);
  m.box(-2.3, PAD_Y + 7.6, z1, 2.3, PAD_Y + 8.2, z0);
  // Clerestory grilles between the aisle roofs and the nave roof.
  m.set(s.stone);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      const z = z1 + 0.4 + k * 1.75;
      m.box(sx * 2.3 - 0.25, ry + 0.55, z, sx * 2.3 + 0.25, PAD_Y + 7.6, z + 0.5);
    }
  }
  // Painted bands on the roof edge, the back wall and the low screen walls.
  m.set(s.accent).box(-7.45, ry + 0.3, z0 - 0.05, 7.45, ry + 0.45, z0 + 0.02);
  m.set(s.wall).box(-7.8, FOUNDATION, z1 - 0.6, 7.8, ry + 0.55, z1);
  for (const sx of [-1, 1]) m.set(s.wall).box(sx * 7.4, FOUNDATION, z1 - 0.6, sx * 7.8, PAD_Y + 2.4, z0);
  m.set(s.accent2).box(-7.8, PAD_Y + 2.0, z1 - 0.62, 7.8, PAD_Y + 2.2, z1 - 0.58);
  m.body(-7.8, z1 - 0.6, 7.8, z0, ry + 0.55);
  // The sacred lake beside the hall, and palms.
  m.set(s.stone).box(8.2, FOUNDATION, -7.9, 10.8, PAD_Y + 0.15, -1.0);
  water(m, 8.5, -7.6, 10.5, -1.3);
  palm(m, -8.8, -4.2, 4.6, 0.3, 1.2);
  palm(m, -8.8, 0.6, 4.0, 0.35, 2.9);
  palm(m, 8.8, 6.6, 4.2, 0.3, 0.4);
  palm(m, -8.8, 6.9, 3.8, 0.3, 4.4);
  void hw;
}

// ---------------------------------------------------------------------------------------------
// Suez Canal Works (22 x 16, era 3).
// ---------------------------------------------------------------------------------------------

export function suez(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2 - 0.05;
  const hd = d / 2 - 0.05;
  const cw = 2.0;
  // Banks on both sides, stone quays and the canal between them.
  m.set(mix(s.ground, SAND, 0.5));
  m.box(-hw, FOUNDATION, cw, hw, PAD_Y, hd);
  m.box(-hw, FOUNDATION, -hd, hw, PAD_Y, -cw);
  m.set(tone(SAND, 0.8)).box(-hw, FOUNDATION, -cw, hw, PAD_Y - 0.9, cw);
  water(m, -hw, -cw + 0.05, hw, cw - 0.05);
  m.set(s.stone);
  m.box(-hw, PAD_Y - 1.0, cw - 0.05, hw, PAD_Y + 0.12, cw + 0.3);
  m.box(-hw, PAD_Y - 1.0, -cw - 0.3, hw, PAD_Y + 0.12, -cw + 0.05);
  m.set(COMMON.black);
  for (let i = 0; i < 6; i++) {
    const x = -hw + 1.5 + i * 3.6;
    m.cyl(x, cw + 0.45, PAD_Y + 0.1, PAD_Y + 0.5, 0.12, 0.1, 6);
    m.cyl(x + 1.6, -cw - 0.45, PAD_Y + 0.1, PAD_Y + 0.5, 0.12, 0.1, 6);
  }
  // A steamship passing through, flying the owner's colours.
  steamship(m, s, -1.8, 0, Math.PI / 2, 10);
  // The Port Said lighthouse on the far bank.
  const lx = 8.4;
  const lz = -5.4;
  m.set(IRON_WHITE).cyl(lx, lz, PAD_Y - 0.3, PAD_Y + 12.4, 1.15, 0.9, 8, false, false, Math.PI / 8);
  m.body(lx - 1.15, lz - 1.15, lx + 1.15, lz + 1.15, PAD_Y + 12.4);
  m.set(tone(IRON_WHITE, 0.85)).cyl(lx, lz, PAD_Y + 12.4, PAD_Y + 12.7, 1.3, 1.3, 8, true, true, Math.PI / 8);
  m.set(COMMON.black);
  for (const y of [3.0, 6.2, 9.4]) m.box(lx - 0.18, PAD_Y + y, lz + 0.98, lx + 0.18, PAD_Y + y + 0.8, lz + 1.12);
  m.set(lin(0xbfe3ee)).cyl(lx, lz, PAD_Y + 12.7, PAD_Y + 13.8, 0.7, 0.7, 8);
  m.set(COMMON.black).cyl(lx, lz, PAD_Y + 13.8, PAD_Y + 14.3, 0.8, 0.3, 8);
  m.cyl(lx, lz, PAD_Y + 14.3, PAD_Y + 14.9, 0.06, 0.02, 4);
  hall(m, s, lx - 1.0, lz + 2.0, 2.6, 1.8, 2.4, { roof: 'flat', ov: 0.1 });
  // The company house on the near bank: a veranda and three green domes.
  const hx = -3.6;
  const hz = 4.6;
  const top = hall(m, s, hx, hz, 9.0, 3.6, 5.0, { roof: 'flat', ov: 0.1, doorW: 1.4 });
  m.set(s.trim).box(hx - 4.6, PAD_Y + 2.7, hz + 1.8, hx + 4.6, PAD_Y + 2.9, hz + 3.1);
  for (let i = 0; i < 7; i++) column(m, s, hx - 4.2 + i * 1.4, hz + 2.85, PAD_Y, 2.7, 0.14, s.trim);
  domeOnDrum(m, s, hx, hz, 1.3, top - 0.2, 0.8, COPPER_GREEN);
  for (const sx of [-1, 1]) domeOnDrum(m, s, hx + sx * 3.2, hz, 0.75, top - 0.2, 0.5, COPPER_GREEN, 10);
  banner(m, s, hx + 4.2, hz - 1.4, top - 0.2, 3.2, 1.5, 0.95, 'flag', -1);
  palm(m, 5.0, 5.4, 4.2, 0.3, 1.1);
  palm(m, 8.4, 5.4, 3.8, 0.3, 2.3);
  palm(m, 2.8, 5.2, 3.4, 0.25, 3.7);
  // Dredging works on the far bank: a steam crane over the cut, spoil heaps and a tip wagon line.
  crane(m, s, -6.6, -4.4, 6.0, -Math.PI / 2);
  m.set(COMMON.black).box(-7.6, PAD_Y, -6.0, -5.6, PAD_Y + 1.6, -4.9);
  m.cyl(-7.0, -5.45, PAD_Y + 1.6, PAD_Y + 3.4, 0.16, 0.14, 6);
  spoilHeap(m, -1.6, -5.8, 1.9, 1.6, SAND, 3);
  spoilHeap(m, 2.8, -6.0, 1.7, 1.2, tone(SAND, 0.92), 7);
  oreCart(m, s, 1.8, -3.2, 7.0, 0, SAND);
}

// ---------------------------------------------------------------------------------------------
// Great Pyramid (26 x 26, the Great Wonder).
// ---------------------------------------------------------------------------------------------

/** A square pyramid of side `side` at (x, z) from y0, in `courses` stepped courses, gold-capped. */
function pyramid(m: Mesher, x: number, z: number, y0: number, side: number, h: number, courses: number, col: readonly [number, number, number], cap: boolean): void {
  const capH = cap ? h * 0.1 : 0;
  const body = h - capH;
  for (let i = 0; i < courses; i++) {
    const t0 = i / courses;
    const t1 = (i + 1) / courses;
    const s0 = side * (1 - t0 * (body / h));
    const s1 = side * (1 - t1 * (body / h));
    m.set(tone(col, i % 2 === 0 ? 1 : 0.95)).frustum(x, z, i === 0 ? y0 - 0.6 : y0 + body * t0, y0 + body * t1, s0, s0, s1 + 0.3, s1 + 0.3);
  }
  const top = side * (capH / h);
  if (cap) m.set(COMMON.gold).cyl(x, z, y0 + body, y0 + h, (top + 0.3) / Math.SQRT2, 0, 4, false, false, Math.PI / 4);
}

export function greatPyramid(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, SAND, 0.6));
  // The pyramid in limestone casing courses, with its entrance on the north face.
  const cz = -1.6;
  const side = 20;
  const h = 12.8;
  pyramid(m, 0, cz, PAD_Y, side, h, 8, LIMESTONE, true);
  m.body(-side / 2, cz - side / 2, side / 2, cz + side / 2, PAD_Y + h * 0.5);
  const ey = 2.4;
  const ez = cz + (side * (1 - ey / h)) / 2;
  m.set(COMMON.black).box(-0.45, PAD_Y + ey, ez - 0.2, 0.45, PAD_Y + ey + 1.1, ez + 0.22);
  m.set(tone(LIMESTONE, 0.9)).tri([-0.75, PAD_Y + ey + 1.1, ez + 0.24], [0.75, PAD_Y + ey + 1.1, ez + 0.24], [0, PAD_Y + ey + 1.7, ez - 0.1], [0, 0.4, 1]);
  // The temple court and its pylon gate, with the owner's pennants, and the causeway.
  hall(m, s, 0, 9.4, 6.2, 1.6, 2.2, { roof: 'flat', door: false, windows: false, wall: LIMESTONE, ov: 0.1 });
  pylon(m, s, 0, 11.0, 7.2, 1.6, 4.4, 1.5);
  patch(m, -0.9, 11.8, 0.9, d / 2 - 0.1, tone(LIMESTONE, 0.95));
  for (const sx of [-1, 1]) banner(m, s, sx * 2.9, 12.4, PAD_Y, 7.0, 1.3, 0.85, 'flag', sx > 0 ? 1 : -1);
  // The Great Sphinx guarding the way.
  sphinx(m, 7.4, 10.65, 0, 1.3, tone(SAND, 0.92), s.accent);
  // The queens' pyramids.
  pyramid(m, -9.2, 10.8, PAD_Y, 3.2, 2.1, 3, tone(LIMESTONE, 0.94), false);
  pyramid(m, -5.6, 11.4, PAD_Y, 2.6, 1.7, 3, tone(LIMESTONE, 0.94), false);
  palm(m, 10.6, 10.4, 4.0, 0.3, 1.7);
}
