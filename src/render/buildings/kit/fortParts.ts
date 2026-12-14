// Parts for standalone fort models (GDD 8.7, docs/TECH.md 23.4): small rings of the fort kit's walls,
// towers and gates, plus camp and depot props (tents, maku curtains, a beacon, rice bales, a well,
// water and quays, Nissen huts, cannons, a big flag in the owner's colour). Model space as the kit:
// y up, the front looks along +z, everything inside the footprint.

import { gate } from '../../forts/kit/gates';
import { rng, type Rnd } from '../../forts/kit/geom';
import { joint } from '../../forts/kit/joints';
import { tower } from '../../forts/kit/towers';
import { wallSegment } from '../../forts/kit/walls';
import { lookOf, type FortLook } from '../../forts/look';
import type { RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { banner, PAD_Y } from './parts';
import { COMMON, tone, type Style } from './style';

export function lookFor(s: Style): FortLook {
  return lookOf(s.nation, s.era);
}

/** A shared random stream per model (stable: seeded by nation, era and a salt). */
export function rndFor(s: Style, salt: number): Rnd {
  return rng((s.era * 31 + s.nation.length * 7 + salt) * 2654435761);
}

/** Run `fn` in a frame at (x, y, z) turned so local +z points along angle `a` (forward(a)). */
export function at(m: Mesher, x: number, y: number, z: number, a: number, fn: () => void): void {
  m.push().move(x, y, z).turn(a);
  fn();
  m.pop();
}

/** A wall segment from (ax, az) to (bx, bz), its outer face turned away from (cx, cz). */
export function wallRun(m: Mesher, l: FortLook, ax: number, az: number, bx: number, bz: number, T: number, H: number, cx = 0, cz = 0, rnd: Rnd = rng(1)): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.3) return;
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  // Local +x along a to b; local +z is then (-uz, ux) on the map.
  let ux = (bx - ax) / len;
  let uz = (bz - az) / len;
  if (-uz * (mx - cx) + ux * (mz - cz) < 0) {
    ux = -ux;
    uz = -uz;
  }
  m.push().move(mx, 0, mz).turn(Math.atan2(-uz, ux));
  wallSegment(m, l, len, T, H, 0, rnd);
  m.pop();
}

/** A fort kit tower in the current frame, marked as a body so its site gets scaffolding. */
export function towerHere(m: Mesher, l: FortLook, S: number, H: number, rnd: Rnd): void {
  tower(m, l, S, H, 0, rnd);
  m.body(-S * 0.42, -S * 0.42, S * 0.42, S * 0.42, H * 0.85);
}

/**
 * A tower of side S, H high at (x, z), its outer side facing away from (cx, cz), turned by quarter
 * turns so its square base stays aligned with the footprint.
 */
export function towerAt(m: Mesher, l: FortLook, x: number, z: number, S: number, H: number, cx = 0, cz = 0, rnd: Rnd = rng(2)): void {
  const q = Math.PI / 2;
  at(m, x, 0, z, Math.round(Math.atan2(x - cx, z - cz) / q) * q, () => towerHere(m, l, S, H, rnd));
}

/** A gate W wide and D deep at (x, z) facing `a` (its outer side along forward(a)) in walls T thick. */
export function gateAt(m: Mesher, l: FortLook, x: number, z: number, a: number, W: number, D: number, H: number, T: number, over = 0.4, rnd: Rnd = rng(3)): void {
  at(m, x, 0, z, a, () => gate(m, l, W, D, H, 0, rnd, over, T));
}

/** A joint (corner knuckle) at (x, z) for walls T thick and H high, outer side away from (cx, cz). */
export function jointAt(m: Mesher, l: FortLook, x: number, z: number, T: number, H: number, cx = 0, cz = 0): void {
  at(m, x, 0, z, Math.atan2(x - cx, z - cz), () => joint(m, l, T, H));
}

export interface RingOpts {
  /** Corner towers (side and height), or joints when absent. */
  tower?: { S: number; H: number };
  /** A gate on the front (+z) side: width, depth, height. */
  gate?: { W: number; D: number; H: number };
  /** Leave the back (-z) side open. */
  openBack?: boolean;
}

/** A rectangular ring of walls through the corners (+-hx, +-hz): corner towers or joints, a front gate. */
export function ringRect(m: Mesher, l: FortLook, hx: number, hz: number, T: number, H: number, o: RingOpts = {}, rnd: Rnd = rng(4)): void {
  const c: [number, number][] = [
    [-hx, hz],
    [hx, hz],
    [hx, -hz],
    [-hx, -hz],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = c[i]!;
    const [bx, bz] = c[(i + 1) % 4]!;
    if (i === 2 && o.openBack) continue;
    if (i === 0 && o.gate) {
      const g = o.gate;
      wallRun(m, l, -hx, hz, -g.W / 2, hz, T, H, 0, 0, rnd);
      wallRun(m, l, g.W / 2, hz, hx, hz, T, H, 0, 0, rnd);
      gateAt(m, l, 0, hz, 0, g.W, g.D, g.H, T, Math.min(0.6, T), rnd);
      continue;
    }
    wallRun(m, l, ax, az, bx, bz, T, H, 0, 0, rnd);
  }
  for (const [x, z] of c) {
    if (o.openBack && z < 0) continue;
    if (o.tower) towerAt(m, l, x, z, o.tower.S, o.tower.H, 0, 0, rnd);
    else jointAt(m, l, x, z, T, H);
  }
}

/** A ring of walls on an n-gon of radius r round (cx, cz), joints at the corners, a gap at the front. */
export function polyRing(m: Mesher, l: FortLook, cx: number, cz: number, r: number, n: number, T: number, H: number, gap: number, rnd: Rnd = rng(5)): void {
  const pt = (i: number): [number, number] => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
  };
  for (let i = 0; i < n; i++) {
    const [ax, az] = pt(i);
    const [bx, bz] = pt(i + 1);
    // The front edge (around +z) keeps a gap for the way in.
    const front = i === n - 1;
    if (front && gap > 0) {
      const len = Math.hypot(bx - ax, bz - az);
      const k = Math.max(0, (len - gap) / 2 / len);
      wallRun(m, l, ax, az, ax + (bx - ax) * k, az + (bz - az) * k, T, H, cx, cz, rnd);
      wallRun(m, l, bx - (bx - ax) * k, bz - (bz - az) * k, bx, bz, T, H, cx, cz, rnd);
      continue;
    }
    wallRun(m, l, ax, az, bx, bz, T, H, cx, cz, rnd);
  }
  for (let i = 0; i < n; i++) {
    const [x, z] = pt(i);
    jointAt(m, l, x, z, T, H, cx, cz);
  }
}

/** A big flag in the owner's colour on a tall pole (every fort reads its owner at RTS distance). */
export function flag(m: Mesher, s: Style, x: number, z: number, y0: number, poleH: number, fw = 1.8, fh = 1.15, dir: 1 | -1 = 1): void {
  banner(m, s, x, z, y0, poleH, fw, fh, s.nation === 'japan' && s.era <= 3 ? 'nobori' : 'flag', dir);
}

/** A ridge tent along local x (w long, d wide, h high), in cloth colour, turned by `a`. */
export function tent(m: Mesher, x: number, z: number, w: number, d: number, h: number, a: number, col: RGB): void {
  m.push().move(x, 0, z).turn(a);
  m.set(col);
  m.slab([-w / 2, PAD_Y, d / 2], [w / 2, PAD_Y, d / 2], [w / 2, PAD_Y + h, 0], [-w / 2, PAD_Y + h, 0], 0.05, [0, 1, 1]);
  m.slab([-w / 2, PAD_Y, -d / 2], [w / 2, PAD_Y, -d / 2], [w / 2, PAD_Y + h, 0], [-w / 2, PAD_Y + h, 0], 0.05, [0, 1, -1]);
  m.set(tone(col, 0.82));
  m.tri([w / 2, PAD_Y, d / 2], [w / 2, PAD_Y, -d / 2], [w / 2, PAD_Y + h, 0], [1, 0, 0]);
  m.set(COMMON.black).tri([-w / 2, PAD_Y, d / 2 - 0.3], [-w / 2, PAD_Y, -d / 2 + 0.3], [-w / 2, PAD_Y + h * 0.7, 0], [-1, 0, 0]);
  m.set(tone(col, 0.7)).block(0, PAD_Y, 0, w + 0.3, h + 0.12, 0.06);
  // Binding and tie-down seams along the end of the flysheet.
  const faceX = -w / 2 - 0.02;
  for (const dir of [-1, 1]) {
    const z0 = dir * d / 2;
    m.set(tone(col, 1.15)).tri([faceX, PAD_Y, z0], [faceX, PAD_Y, z0 * 0.56], [faceX, PAD_Y + h, 0], [-1, 0, 0]);
    m.set(COMMON.rope).quad([faceX, PAD_Y + h, 0], [faceX + 0.09, PAD_Y + h, 0], [faceX + 0.09, PAD_Y + 0.03, z0], [faceX, PAD_Y + 0.03, z0], [0, 1, dir]);
  }
  m.pop();
}

/** A round bell tent with a pole cap. */
export function bellTent(m: Mesher, x: number, z: number, r: number, h: number, col: RGB): void {
  m.set(col).cyl(x, z, PAD_Y, PAD_Y + h * 0.3, r, r * 0.95, 8, false);
  m.set(tone(col, 1.05)).cyl(x, z, PAD_Y + h * 0.3, PAD_Y + h, r * 0.95, 0.05, 8, false);
  m.set(COMMON.black).box(x - 0.3, PAD_Y, z + r * 0.9, x + 0.3, PAD_Y + h * 0.28, z + r * 0.97);
}

/**
 * Japanese maku: camp curtains in the owner's colour with a white band, hung between poles along a
 * polyline (x, z pairs) h high.
 */
export function maku(m: Mesher, s: Style, pts: readonly number[], h: number): void {
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i]!;
    const az = pts[i + 1]!;
    const bx = pts[i + 2]!;
    const bz = pts[i + 3]!;
    m.set(s.timber).block(ax, PAD_Y - 0.2, az, 0.08, h + 0.35, 0.08);
    const nx = -(bz - az);
    const nz = bx - ax;
    // Cut the white stripe into the cloth instead of layering coplanar
    // faces. Tension at the posts gives each span a slight sag in the middle.
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const seam = [0.25, h * 0.42, h * 0.58, h];
    for (let panel = 0; panel < 3; panel++) {
      const lo = PAD_Y + seam[panel]!, hi = PAD_Y + seam[panel + 1]!;
      if (panel === 1) m.set(COMMON.white);
      else m.player(panel === 0 ? 0.86 : 1);
      m.panel([ax, lo, az], [mx, lo - 0.115, mz], [mx, hi - 0.115, mz], [ax, hi, az], [nx, 0, nz]);
      m.panel([mx, lo - 0.115, mz], [bx, lo, bz], [bx, hi, bz], [mx, hi - 0.115, mz], [nx, 0, nz]);
    }
  }
  const lx = pts[pts.length - 2]!;
  const lz = pts[pts.length - 1]!;
  m.set(s.timber).block(lx, PAD_Y - 0.2, lz, 0.08, h + 0.35, 0.08);
}

/** An iron fire basket on a pole (beacons): the flame is a warm cone. */
export function beacon(m: Mesher, x: number, z: number, y: number, pole: RGB): void {
  m.set(pole).cyl(x, z, y, y + 1.4, 0.07, 0.06, 5, false);
  m.set(COMMON.black).cyl(x, z, y + 1.4, y + 1.85, 0.22, 0.42, 6, false, true);
  m.set([0.95, 0.42, 0.08]).cyl(x, z, y + 1.6, y + 2.25, 0.32, 0, 6, false);
}

/** Straw rice bales (or grain sacks) stacked in rows along local x. */
export function bales(m: Mesher, x: number, z: number, n: number, rows: number, a: number, col: RGB = COMMON.straw): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.push().move(x, 0, z).turn(a);
  for (let r = 0; r < rows; r++) {
    const k = n - r;
    for (let i = 0; i < k; i++) {
      const bx = (i - (k - 1) / 2) * 0.62;
      const y = PAD_Y + 0.27 + r * 0.46;
      m.set(tone(col, 0.94 + ((i + r) % 3) * 0.04)).rod([bx - 0.28, y, -0.4], [bx + 0.28, y, 0.4], 0.27, 7);
      m.set(tone(col, 0.75)).rod([bx - 0.29, y, -0.08], [bx + 0.29, y, 0.08], 0.275, 7, false);
    }
  }
  m.pop();
  m.layer = l;
}

/** A round well with a stone kerb, water and a winding frame. */
export function well(m: Mesher, s: Style, x: number, z: number, r = 0.75): void {
  m.set(s.stone).cyl(x, z, PAD_Y - 0.2, PAD_Y + 0.7, r, r, 10, false);
  m.set(tone(s.stone, 0.9)).cyl(x, z, PAD_Y + 0.7, PAD_Y + 0.8, r + 0.06, r + 0.06, 10, true);
  m.set(COMMON.water).cyl(x, z, PAD_Y + 0.5, PAD_Y + 0.82, r - 0.16, r - 0.16, 10, true);
  m.set(s.timber);
  for (const sx of [-1, 1]) m.block(x + sx * (r - 0.05), PAD_Y + 0.7, z, 0.1, 1.3, 0.1);
  m.box(x - r, PAD_Y + 1.9, z - 0.06, x + r, PAD_Y + 2.0, z + 0.06);
  m.set(s.wood).cyl(x, z, PAD_Y + 1.2, PAD_Y + 1.45, 0.16, 0.18, 6);
}

/** A water surface over a rectangle at a little below the pad (moats, quays). */
export function water(m: Mesher, x0: number, z0: number, x1: number, z1: number): void {
  m.set(COMMON.waterDeep).box(x0, PAD_Y - 0.9, z0, x1, PAD_Y - 0.5, z1);
  // Level ground is y=0 at the plinth. Keep the surface below its banks
  // but above the terrain, including completely flat islands and canals.
  const surface = PAD_Y - 0.045;
  m.set(COMMON.water).box(x0, PAD_Y - 0.5, z0, x1, surface, z1);
  if (x1 - x0 > 2 && z1 - z0 > 1.5) {
    const y = surface + 0.012;
    const count = Math.min(22, Math.ceil((x1 - x0) * (z1 - z0) / 5));
    for (let i = 0; i < count; i++) {
      const x = x0 + (x1 - x0) * (0.5 + 0.39 * Math.sin(i * 4.67));
      const z = z0 + (z1 - z0) * ((i + 0.5) / count);
      const r = Math.min(0.1 * (x1 - x0), 0.52 + 0.23 * (i % 3));
      m.set(tone(COMMON.water, i % 3 === 2 ? 0.75 : 1.35)).quad(
        [x - r, y, z], [x, y, z + 0.059], [x + r, y, z], [x + 0.1, y, z - 0.06], [0, 1, 0]);
    }
  }
}

/** A moat ring of width `band` just inside the footprint edge (hw, hd), with a bridge at the front. */
export function moat(m: Mesher, s: Style, hw: number, hd: number, band: number, bridge = true): void {
  water(m, -hw, hd - band, hw, hd);
  water(m, -hw, -hd, hw, -hd + band);
  water(m, -hw, -hd + band, -hw + band, hd - band);
  water(m, hw - band, -hd + band, hw, hd - band);
  if (!bridge) return;
  m.set(s.wood).box(-1.1, PAD_Y + 0.1, hd - band - 0.4, 1.1, PAD_Y + 0.32, hd - 0.05);
  m.set(s.timber);
  for (const sx of [-1, 1]) m.box(sx * 1.05 - 0.06, PAD_Y + 0.32, hd - band - 0.4, sx * 1.05 + 0.06, PAD_Y + 0.85, hd - 0.05);
}

/** An island mound (frustum) of half size (hw, hd) and height h, its top in `top` colour. */
export function island(m: Mesher, hw: number, hd: number, h: number, side: RGB, top: RGB): void {
  m.set(side).frustum(0, 0, PAD_Y - 1.2, PAD_Y + h - 0.12, hw * 2, hd * 2, hw * 2 - h * 0.8, hd * 2 - h * 0.8, false);
  m.set(top).frustum(0, 0, PAD_Y + h - 0.12, PAD_Y + h, hw * 2 - h * 0.8, hd * 2 - h * 0.8, hw * 2 - h * 0.85, hd * 2 - h * 0.85);
}

/** Stone steps down to the water at the front (+z) between x0 and x1, from z0 to z1. */
export function waterStairs(m: Mesher, col: RGB, x0: number, x1: number, z0: number, z1: number, top: number): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const za = z0 + ((z1 - z0) * i) / n;
    const y = PAD_Y - 0.3 + ((top - (PAD_Y - 0.3)) * (n - i)) / n;
    m.set(tone(col, i % 2 === 0 ? 1 : 0.93)).box(x0, PAD_Y - 0.9, za, x1, y, z1);
  }
}

/** A half-cylinder Nissen hut of corrugated metal along local x. */
export function nissen(m: Mesher, x: number, z: number, len: number, r: number, a: number, col: RGB, end: RGB): void {
  m.push().move(x, 0, z).turn(a);
  m.set(col);
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    m.set(i % 2 === 0 ? col : tone(col, 0.9));
    m.quad([-len / 2, PAD_Y + Math.sin(a0) * r, Math.cos(a0) * r], [len / 2, PAD_Y + Math.sin(a0) * r, Math.cos(a0) * r], [len / 2, PAD_Y + Math.sin(a1) * r, Math.cos(a1) * r], [-len / 2, PAD_Y + Math.sin(a1) * r, Math.cos(a1) * r], [0, Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2)]);
  }
  m.set(end);
  for (const sx of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      m.tri([sx * len / 2, PAD_Y, 0], [sx * len / 2, PAD_Y + Math.sin(a0) * r, Math.cos(a0) * r], [sx * len / 2, PAD_Y + Math.sin(a1) * r, Math.cos(a1) * r], [sx, 0, 0]);
    }
  }
  m.set(COMMON.black).box(len / 2 - 0.01, PAD_Y, -0.45, len / 2 + 0.03, PAD_Y + 1.8, 0.45);
  m.pop();
}

/** A field gun on its carriage, barrel along forward(a). */
export function cannon(m: Mesher, s: Style, x: number, z: number, y: number, a: number): void {
  m.push().move(x, y, z).turn(a);
  m.set(s.timber).box(-0.3, 0.3, -1.0, 0.3, 0.62, 0.3);
  m.set(s.era >= 4 ? tone(s.metal, 0.9) : COMMON.black).rod([0, 0.75, -0.6], [0, 0.82, 1.1], 0.16, 7);
  for (const sx of [-1, 1]) m.set(s.wood).rod([sx * 0.34, 0.45, 0], [sx * 0.44, 0.45, 0], 0.45, 8);
  m.pop();
}

/** Wicker gabions (earth-filled baskets) in a row along local x. */
export function gabions(m: Mesher, x: number, z: number, n: number, a: number, col: RGB): void {
  m.push().move(x, 0, z).turn(a);
  for (let i = 0; i < n; i++) {
    const gx = (i - (n - 1) / 2) * 0.75;
    m.set(i % 2 === 0 ? col : tone(col, 0.9)).cyl(gx, 0, PAD_Y - 0.1, PAD_Y + 1.0, 0.36, 0.36, 7, false);
    m.set(COMMON.soil).cyl(gx, 0, PAD_Y + 1.0, PAD_Y + 1.06, 0.34, 0.34, 7, true);
  }
  m.pop();
}
