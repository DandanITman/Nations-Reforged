// Nation forms: torii, pylons, obelisks, domes, minarets, spire towers, roundhouses, stone circles,
// castle bases, battlements, columns, clock faces and palm trees (GDD section 5, docs/TECH.md 22.4).

import type { RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { banner, coneRoof, PAD_Y } from './parts';
import { COMMON, tone, type Style } from './style';

/** Torii gate centred at (x, z) facing +z: pillars `w` apart, `h` tall. */
export function torii(m: Mesher, x: number, z: number, w: number, h: number, col: RGB = COMMON.vermilion): void {
  const y0 = PAD_Y;
  m.set(col);
  for (const sx of [-1, 1]) m.cyl(x + (sx * w) / 2, z, y0, y0 + h, 0.17, 0.14, 8);
  m.set(COMMON.black);
  for (const sx of [-1, 1]) m.cyl(x + (sx * w) / 2, z, y0, y0 + 0.35, 0.2, 0.2, 8);
  // Nuki: the lower tie beam, through the pillars.
  m.set(col).box(x - w / 2 - 0.4, y0 + h * 0.74, z - 0.08, x + w / 2 + 0.4, y0 + h * 0.74 + 0.2, z + 0.08);
  // Gakuzuka: the strut in the middle.
  m.box(x - 0.1, y0 + h * 0.74 + 0.2, z - 0.07, x + 0.1, y0 + h - 0.05, z + 0.07);
  // Kasagi: the top lintel, swept up at the ends, black on top.
  const ly = y0 + h - 0.05;
  const half = w / 2 + 0.75;
  m.set(col).box(x - w / 2 - 0.25, ly, z - 0.13, x + w / 2 + 0.25, ly + 0.2, z + 0.13);
  m.beam([x - w / 2 - 0.2, ly + 0.1, z], [x - half, ly + 0.32, z], 0.22);
  m.beam([x + w / 2 + 0.2, ly + 0.1, z], [x + half, ly + 0.32, z], 0.22);
  m.set(COMMON.black).box(x - w / 2 - 0.3, ly + 0.2, z - 0.16, x + w / 2 + 0.3, ly + 0.36, z + 0.16);
  m.beam([x - w / 2 - 0.25, ly + 0.29, z], [x - half - 0.05, ly + 0.52, z], 0.26);
  m.beam([x + w / 2 + 0.25, ly + 0.29, z], [x + half + 0.05, ly + 0.52, z], 0.26);
}

/**
 * Egyptian pylon gateway centred at (x, z) facing +z: two battered towers `w` wide in all with a doorway
 * between them, cavetto cornices, a winged sun disc and flagpoles with the owner's pennants.
 */
export function pylon(m: Mesher, s: Style, x: number, z: number, w: number, depth: number, h: number, gateW: number, flags = true): void {
  const tw = (w - gateW) / 2;
  const y0 = PAD_Y;
  const wall = s.era === 4 ? s.wall2 : s.era === 1 ? s.wall2 : s.stone;
  for (const sx of [-1, 1]) {
    const tx = x + sx * (gateW / 2 + tw / 2);
    m.set(wall).frustum(tx, z, y0 - 0.5, y0 + h, tw, depth, tw * 0.84, depth * 0.78);
    // Cornice: flares out at the top.
    m.set(tone(wall, 0.92)).frustum(tx, z, y0 + h, y0 + h + 0.4, tw * 0.84, depth * 0.78, tw * 0.94, depth * 0.88);
    // Painted relief band.
    m.set(s.accent).box(tx - tw * 0.38, y0 + h * 0.72, z + depth * 0.39 + 0.02, tx + tw * 0.38, y0 + h * 0.8, z + depth * 0.39 + 0.07);
    m.set(s.accent2).box(tx - tw * 0.3, y0 + h * 0.5, z + depth * 0.41 + 0.02, tx + tw * 0.3, y0 + h * 0.56, z + depth * 0.41 + 0.07);
    if (flags) banner(m, s, tx + sx * tw * 0.22, z + depth / 2 + 0.12, y0, h + 2.2, 1.0, 0.7, 'pennant', sx > 0 ? -1 : 1);
  }
  // Gate: lintel block and the dark doorway.
  const gh = h * 0.66;
  m.set(wall).box(x - gateW / 2 - 0.05, y0 + gh, z - depth * 0.32, x + gateW / 2 + 0.05, y0 + gh + 0.9, z + depth * 0.32);
  m.set(tone(wall, 0.92)).box(x - gateW / 2 - 0.12, y0 + gh + 0.9, z - depth * 0.36, x + gateW / 2 + 0.12, y0 + gh + 1.15, z + depth * 0.36);
  m.set(s.door).box(x - gateW / 2, y0 - 0.02, z - depth * 0.25, x + gateW / 2, y0 + gh, z + depth * 0.25);
  // Winged sun disc.
  m.set(COMMON.gold).box(x - gateW * 0.42, y0 + gh + 0.4, z + depth * 0.32, x + gateW * 0.42, y0 + gh + 0.55, z + depth * 0.32 + 0.06);
  m.cyl(x, z + depth * 0.32 + 0.04, y0 + gh + 0.3, y0 + gh + 0.65, 0.18, 0.18, 6);
}

/** Obelisk with a gold pyramidion. */
export function obelisk(m: Mesher, x: number, z: number, base: number, h: number, col: RGB): void {
  m.set(tone(col, 0.9)).block(x, PAD_Y, z, base * 1.5, 0.3, base * 1.5);
  m.set(col).frustum(x, z, PAD_Y + 0.3, PAD_Y + h, base, base, base * 0.68, base * 0.68, false);
  m.set(COMMON.gold).cyl(x, z, PAD_Y + h, PAD_Y + h + base * 0.6, base * 0.48, 0, 4, false, false, Math.PI / 4);
}

/** A dome on a round drum, with a finial. Returns its top. */
export function domeOnDrum(m: Mesher, s: Style, x: number, z: number, r: number, y0: number, drumH: number, col: RGB, n = 12): number {
  m.set(s.wall2).cyl(x, z, y0, y0 + drumH, r, r, n, false);
  // Drum windows.
  m.set(s.glass);
  for (let i = 0; i < n; i += 2) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.tbox(x + Math.sin(a) * (r - 0.02), y0 + drumH * 0.3, z + Math.cos(a) * (r - 0.02), 0.28, drumH * 0.45, 0.12, a);
  }
  m.set(s.trim).cyl(x, z, y0 + drumH - 0.12, y0 + drumH + 0.05, r + 0.1, r + 0.1, n, true);
  const dy = y0 + drumH + 0.05;
  m.set(col).dome(x, z, dy, r * 1.02, r * 0.95, n, 4);
  const top = dy + r * 0.95;
  m.set(COMMON.gold).cyl(x, z, top - 0.05, top + 0.25, 0.1, 0.06, 6);
  m.cyl(x, z, top + 0.25, top + 0.75, 0.08, 0, 6);
  return top + 0.75;
}

/** A minaret: slender shaft, a balcony and a cap (pointed pencil cap or a small dome). */
export function minaret(m: Mesher, s: Style, x: number, z: number, r: number, h: number, pencil: boolean): number {
  const y0 = PAD_Y;
  m.set(s.wall).cyl(x, z, y0 - 0.3, y0 + h * 0.45, r * 1.15, r * 1.15, 8, true);
  m.set(s.wall2).cyl(x, z, y0 + h * 0.45, y0 + h * 0.82, r, r * 0.92, 8, false);
  // Balcony.
  m.set(s.trim).cyl(x, z, y0 + h * 0.66, y0 + h * 0.7, r * 1.6, r * 1.6, 8, true, true);
  m.set(s.wall).cyl(x, z, y0 + h * 0.82, y0 + h * 0.9, r * 0.8, r * 0.8, 8, true);
  let top: number;
  if (pencil) {
    m.set(COMMON.lead).cyl(x, z, y0 + h * 0.9, y0 + h * 1.18, r * 0.86, 0, 8, false);
    top = y0 + h * 1.18;
  } else {
    m.set(s.wall2).dome(x, z, y0 + h * 0.9, r * 0.8, r * 1.1, 8, 3);
    top = y0 + h * 0.9 + r * 1.1;
  }
  m.set(COMMON.gold).cyl(x, z, top - 0.05, top + 0.45, 0.06, 0, 5);
  return top + 0.45;
}

/**
 * A square tower of side `w` and height `h` with belfry openings and a spire `sh` tall
 * (octagonal stone spire, or a square wooden one in era 1). Returns its top.
 */
export function spireTower(m: Mesher, s: Style, x: number, z: number, w: number, h: number, sh: number, wall: RGB, spireCol: RGB): number {
  const y0 = PAD_Y;
  m.set(tone(s.stone, 0.95)).block(x, y0 - 0.5, z, w + 0.25, 0.9, w + 0.25);
  m.set(wall).block(x, y0, z, w, h, w);
  // Belfry openings.
  m.set(s.glass);
  const by = y0 + h - 1.6;
  m.box(x - 0.25, by, z + w / 2 - 0.02, x + 0.25, by + 1.0, z + w / 2 + 0.04);
  m.box(x - 0.25, by, z - w / 2 - 0.04, x + 0.25, by + 1.0, z - w / 2 + 0.02);
  m.box(x + w / 2 - 0.02, by, z - 0.25, x + w / 2 + 0.04, by + 1.0, z + 0.25);
  m.box(x - w / 2 - 0.04, by, z - 0.25, x - w / 2 + 0.02, by + 1.0, z + 0.25);
  m.set(tone(wall, 0.85)).block(x, y0 + h - 0.1, z, w + 0.2, 0.25, w + 0.2);
  const top = y0 + h + 0.15;
  if (s.era === 1) m.set(spireCol).cyl(x, z, top, top + sh, w * 0.72, 0, 4, false, false, Math.PI / 4);
  else m.set(spireCol).cyl(x, z, top, top + sh, w * 0.52, 0, 8, false, false, Math.PI / 8);
  // Cross or weathervane.
  m.set(COMMON.gold);
  m.box(x - 0.04, top + sh - 0.1, z - 0.04, x + 0.04, top + sh + 0.7, z + 0.04);
  m.box(x - 0.22, top + sh + 0.38, z - 0.04, x + 0.22, top + sh + 0.46, z + 0.04);
  return top + sh + 0.7;
}

/** Iron Age roundhouse: a round wattle wall, a door and a thatched cone. Returns its top. */
export function roundhouse(m: Mesher, s: Style, x: number, z: number, r: number, wallH: number, rise: number): number {
  const y0 = PAD_Y;
  m.set(s.wall).cyl(x, z, y0 - 0.3, y0 + wallH, r, r * 0.98, 12, false);
  m.set(s.door).box(x - 0.45, y0 - 0.02, z + r - 0.15, x + 0.45, y0 + Math.min(1.7, wallH - 0.1), z + r + 0.08);
  m.set(s.timber).box(x - 0.6, y0 + Math.min(1.7, wallH - 0.1), z + r - 0.1, x + 0.6, y0 + Math.min(1.7, wallH - 0.1) + 0.14, z + r + 0.12);
  m.body(x - r, z - r, x + r, z + r, y0 + wallH);
  return coneRoof(m, s, x, z, r, y0 + wallH, rise, 0.55);
}

/** A standing stone (henges, markers). */
export function standingStone(m: Mesher, x: number, z: number, w: number, h: number, d: number, rot: number, col: RGB): void {
  m.push().move(x, 0, z).turn(rot);
  m.set(col).frustum(0, 0, PAD_Y - 0.4, PAD_Y + h, w, d, w * 0.78, d * 0.8);
  m.pop();
}

/** Japanese castle base (ishigaki): a battered stone platform with course lines. */
export function ishigaki(m: Mesher, s: Style, cx: number, cz: number, w0: number, d0: number, w1: number, d1: number, h: number): void {
  const jit = m.jitter;
  m.jitter = 0.08;
  const k = 3;
  for (let i = 0; i < k; i++) {
    const t0 = i / k;
    const t1 = (i + 1) / k;
    const wa = w0 + (w1 - w0) * t0;
    const da = d0 + (d1 - d0) * t0;
    const wb = w0 + (w1 - w0) * t1;
    const db = d0 + (d1 - d0) * t1;
    m.set(tone(s.stone, i % 2 === 0 ? 1 : 0.92)).frustum(cx, cz, (i === 0 ? -1.5 : PAD_Y + h * t0), PAD_Y + h * t1, i === 0 ? w0 + 0.4 : wa, i === 0 ? d0 + 0.4 : da, wb, db, i === k - 1);
  }
  m.jitter = jit;
}

/** Battlements along the top edges of a box (x0..x1, z0..z1) at height y. */
export function battlements(m: Mesher, col: RGB, x0: number, z0: number, x1: number, z1: number, y: number, size = 0.45): void {
  m.set(col);
  const step = size * 2;
  const run = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.floor(len / step));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      m.block(ax + (bx - ax) * f, y, az + (bz - az) * f, size, size * 1.1, size);
    }
  };
  const h = size / 2;
  run(x0 + h, z1 - h, x1 - h, z1 - h);
  run(x0 + h, z0 + h, x1 - h, z0 + h);
  run(x0 + h, z0 + h + step, x0 + h, z1 - h - step);
  run(x1 - h, z0 + h + step, x1 - h, z1 - h - step);
}

/** A column from y0, `h` tall: Egyptian papyrus style (flared capital) or plain classical. */
export function column(m: Mesher, s: Style, x: number, z: number, y0: number, h: number, r: number, col: RGB): void {
  m.set(tone(col, 0.92)).block(x, y0, z, r * 2.6, 0.25, r * 2.6);
  m.set(col).cyl(x, z, y0 + 0.25, y0 + h - 0.45, r, r * 0.9, 8, false);
  if (s.nation === 'egypt') {
    m.set(s.era === 1 ? COMMON.palmLeaf : s.accent).cyl(x, z, y0 + h - 0.45, y0 + h - 0.15, r * 0.9, r * 1.45, 8, false);
    m.set(tone(col, 0.92)).block(x, y0 + h - 0.15, z, r * 2.4, 0.15, r * 2.4);
  } else {
    m.set(tone(col, 0.95)).block(x, y0 + h - 0.45, z, r * 2.4, 0.45, r * 2.4);
  }
}

/** A clock face on a wall (face frame: centred at (u, y), facing +z). */
export function clockFace(m: Mesher, u: number, y: number, r: number): void {
  m.set(COMMON.white).rod([u, y, -0.02], [u, y, 0.08], r, 10);
  m.set(COMMON.gold).rod([u, y, -0.03], [u, y, 0.05], r + 0.08, 10, false);
  m.set(COMMON.black);
  m.box(u - 0.03, y, 0.08, u + 0.03, y + r * 0.75, 0.11);
  m.box(u, y - 0.03, 0.08, u + r * 0.55, y + 0.03, 0.11);
}

/** A palm tree (prop layer). */
export function palm(m: Mesher, x: number, z: number, h: number, lean: number, seed: number): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set([0.32, 0.22, 0.13]);
  let px = x;
  let pz = z;
  let py = PAD_Y - 0.2;
  const segs = 4;
  const dx = Math.sin(seed) * lean;
  const dz = Math.cos(seed) * lean;
  for (let i = 0; i < segs; i++) {
    const t = (i + 1) / segs;
    const nx = x + dx * t * t;
    const nz = z + dz * t * t;
    const ny = PAD_Y + h * t;
    m.rod([px, py, pz], [nx, ny, nz], 0.16 - 0.025 * i, 6, false);
    px = nx;
    pz = nz;
    py = ny;
  }
  m.set(COMMON.palmLeaf);
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = seed * 1.7 + (i / n) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const len = 1.0 + 0.12 * h + 0.15 * Math.sin(seed + i * 2.1);
    const mx = px + sa * len * 0.5;
    const mz = pz + ca * len * 0.5;
    const ex = px + sa * len;
    const ez = pz + ca * len;
    const wx = ca * 0.3;
    const wz = -sa * 0.3;
    m.panel([px, py + 0.05, pz], [mx + wx, py + 0.3, mz + wz], [ex, py - 0.55, ez], [mx - wx, py + 0.3, mz - wz], [0, 1, 0]);
  }
  m.layer = l;
}

/** A small tree (prop layer): trunk and a lumpy crown, for yards and courtyards. */
export function yardTree(m: Mesher, x: number, z: number, h: number, col: RGB, trunk: RGB): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(trunk).cyl(x, z, PAD_Y - 0.1, PAD_Y + h * 0.5, 0.14, 0.1, 5);
  m.set(col).cyl(x, z, PAD_Y + h * 0.35, PAD_Y + h * 0.75, h * 0.28, h * 0.32, 6, false, true);
  m.set(tone(col, 1.08)).cyl(x, z, PAD_Y + h * 0.75, PAD_Y + h, h * 0.32, 0.05, 6, false);
  m.layer = l;
}
