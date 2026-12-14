// Gatehouses per nation and era (GDD 8.4 to 8.6, docs/TECH.md 23.4): a simple wooden gate (Japan era
// 1), a timber gate tower (England era 1), a mudbrick pylon gate (Egypt era 1), the yagura gate (Japan
// era 2), twin-tower gatehouses (Egypt and England era 2), the Roman arch between square towers (era
// 2), a passage through the rampart (era 3) and a
// barrier between wall ends (era 4). A gate is W wide (x) and D deep (z, +z out), its passage open in
// the middle. A gatehouse's side blocks reach `over` meters past the footprint along x, so they cover
// the ends of the walls that meet it (T is their thickness). Gates whose sides are stubs of the wall
// itself end them at the footprint edge, where the walls beside them begin: the same profile carries
// on with no overlapping faces. The doors stand open (open to its owner).

import type { Mesher } from '../../buildings/kit/Mesher';
import { banner, curvedRoof, facade, gableRoof } from '../../buildings/kit/parts';
import { COMMON, tone } from '../../buildings/kit/style';
import type { RGB } from '../../world/palette';
import type { FortLook } from '../look';
import { arrowSlit, cylSlits, damageCyl, damageFace, extrude, hangingBanner, merlons, onFace, SINK, type Damage, type Face, type Rnd, type Span } from './geom';
import { ringMerlons, squareMerlons } from './towers';
import { stakeRow, wallSegment, type PieceInfo } from './walls';

const NO_SPANS: readonly Span[] = [];
const ABLAQ: RGB = [0.33, 0.1, 0.05];

/** Width of the open passage of a gate W wide. */
export function openingOf(W: number): number {
  return Math.max(2.4, Math.min(4.4, W * 0.55, W - 1.2));
}

export function gate(m: Mesher, l: FortLook, W: number, D: number, H: number, dmg: Damage, rnd: Rnd, over: number, T = l.wallT): PieceInfo {
  const Wo = openingOf(W);
  const side = W / 2 + over;
  const edge = W / 2;
  switch (l.gate) {
    case 'woodGate':
      return woodGate(m, l, Wo, edge, D, H, dmg, rnd, T);
    case 'timberGatehouse':
      return timberGatehouse(m, l, Wo, edge, D, H, dmg, rnd, T);
    case 'pylonGate':
      return pylonGate(m, l, Wo, side, D, H, dmg, rnd);
    case 'yaguraMon':
      return yaguraMon(m, l, Wo, side, D, H, dmg, rnd);
    case 'twinTower':
      return twinTower(m, l, Wo, side, D, H, dmg, rnd);
    case 'romanGate':
      return romanGate(m, l, Wo, side, D, H, dmg, rnd);
    case 'rampartGate':
      return rampartGate(m, l, Wo, edge, D, H, dmg, rnd, T);
    case 'barrier':
      return barrier(m, l, Wo, edge, D, H, dmg, rnd, T);
  }
}

/** Both door leaves swung open inward against the passage sides, hinged at z. */
function openDoors(m: Mesher, col: RGB, strap: RGB | null, Wo: number, h: number, z: number, depth: number): void {
  const len = Math.min(Wo / 2 - 0.05, depth);
  for (const sx of [-1, 1]) {
    const x = sx * (Wo / 2 - 0.12);
    m.set(col).box(x - 0.07, 0, z - len, x + 0.07, h, z);
    // Plank seams and a diagonal brace on the face seen through the passage.
    const face = x - sx * 0.074;
    m.set(tone(col, 0.58));
    for (let j = 1; j < 5; j++) {
      const at = z - (len * j) / 5;
      m.quad([face, 0, at], [face, h, at], [face, h, at + 0.026], [face, 0, at + 0.026], [-sx, 0, 0]);
    }
    m.set(tone(col, 1.28)).beam([face, 0.22 * h, z - len + 0.08], [face, 0.72 * h, z - 0.08], 0.105);
    if (strap) {
      m.set(strap);
      for (const y of [h * 0.22, h * 0.72]) m.box(x - 0.09, y, z - len, x + 0.09, y + 0.12, z);
    }
  }
}

/** Wall stubs of the look's own form on both sides of the passage (from |x| = x0 to `side`). */
function sideWalls(m: Mesher, l: FortLook, x0: number, side: number, T: number, H: number, dmg: Damage, rnd: Rnd): void {
  const len = side - x0;
  if (len <= 0.2) return;
  for (const sx of [-1, 1]) {
    m.push().move(sx * (x0 + len / 2), 0, 0);
    wallSegment(m, l, len, T, H, dmg > 1 ? 1 : dmg, rnd);
    m.pop();
  }
}

/** Japan era 1: two posts, a tie beam and a lintel with a small thatched roof, palisade at the sides. */
function woodGate(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd, T: number): PieceInfo {
  const gh = H + 0.9;
  const bh = Math.min(0.55, H * 0.18);
  for (const sx of [-1, 1]) {
    const a = Wo / 2 + 0.45;
    const x0 = sx < 0 ? -side : a;
    const x1 = sx < 0 ? -a : side;
    extrude(m, [T / 2, SINK, T / 2, 0.1, T * 0.3, bh, -T * 0.3, bh, -T / 2, 0.1, -T / 2, SINK], [l.earth, tone(l.earth, 1.06), tone(l.earth, 1.1), l.earth, l.earth], x0, x1);
    stakeRow(m, l, x0, x1, 0, -0.8, H, Math.min(0.17, T * 0.3), NO_SPANS, dmg, rnd);
  }
  const post = dmg > 0 ? tone(l.timber, 0.75) : l.timber;
  m.set(post);
  for (const sx of [-1, 1]) m.cyl(sx * (Wo / 2 + 0.28), 0, -0.8, gh + 0.5, 0.28, 0.26, 7);
  m.set(l.timber).box(-Wo / 2 - 0.9, gh - 0.78, -0.17, Wo / 2 + 0.9, gh - 0.52, 0.17);
  m.set(l.wood).box(-Wo / 2 - 1.1, gh, -0.3, Wo / 2 + 1.1, gh + 0.32, 0.3);
  if (dmg < 2) gableRoof(m, 0, 0, Wo + 1.6, 1.2, gh + 0.32, 0.85, 0.3, true, l.s.roof, l.s.roofEdge, l.face, 0.25, 0, 'thatch');
  else {
    m.set(COMMON.charred).beam([-Wo / 2, gh + 0.32, 0.5], [0.4, gh + 0.9, -0.2], 0.12);
  }
  openDoors(m, dmg > 0 ? tone(l.face, 0.8) : l.face, null, Wo, gh - 0.6, -0.2, Wo / 2);
  banner(m, l.s, -(Wo / 2 + 0.28), 0.4, 0, gh + 1.2, 0.6, 2.0, 'nobori', -1);
  return { deck: gh + 0.32, outer: 0.2 };
}

/** England era 1: bank ends with their palisade and a timber tower over the passage. */
function timberGatehouse(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd, T: number): PieceInfo {
  sideWalls(m, l, Wo / 2 + 0.35, side, T, H, dmg, rnd);
  const pz = Math.min(D * 0.3, T * 0.3);
  const py = H + 0.8;
  m.set(dmg > 0 ? tone(l.timber, 0.78) : l.timber);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * (Wo / 2 + 0.2), -0.6, sz * pz, 0.34, py + 2.0, 0.34);
  m.set(l.wood).box(-Wo / 2 - 0.55, py, -pz - 0.5, Wo / 2 + 0.55, py + 0.2, pz + 0.5);
  m.set(dmg > 0 ? tone(l.face, 0.82) : l.face);
  const hw = Wo / 2 + 0.55;
  const hd = pz + 0.5;
  m.box(-hw, py + 0.2, hd - 0.1, hw, py + 1.15, hd);
  m.box(-hw, py + 0.2, -hd, hw, py + 1.15, -hd + 0.1);
  m.box(-hw, py + 0.2, -hd + 0.1, -hw + 0.1, py + 1.15, hd - 0.1);
  m.box(hw - 0.1, py + 0.2, -hd + 0.1, hw, py + 1.15, hd - 0.1);
  if (dmg > 0) {
    m.set(COMMON.charred);
    onFace(m, { zb: hd, yb: py, zt: hd, yt: py + 1.2, s: 1 }, -hw * 0.6, py + 0.3, 0, py + 1.1, 0.02);
  }
  if (dmg < 2) {
    m.set(l.s.roof).frustum(0, 0, py + 1.9, py + 3.0, 2 * hw + 0.6, 2 * hd + 0.6, 0, 0, false);
    banner(m, l.s, 0, 0, py + 2.8, 1.2, 1.1, 0.7, 'flag', 1);
  } else {
    m.set(COMMON.charred).beam([-hw, py + 1.9, -hd], [0.3, py + 2.6, 0.2], 0.14);
  }
  openDoors(m, l.face, l.timber, Wo, H + 0.6, pz - 0.15, Wo / 2);
  return { deck: py + 0.2, outer: pz };
}

/** Egypt era 1: two battered mudbrick towers with cornices, a lintel with a sun disc, pennants. */
function pylonGate(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const tw = side - Wo / 2;
  const ph = H + 1.6;
  const gh = Math.min(ph - 1.8, 4.0);
  for (const sx of [-1, 1]) {
    const tx = sx * (Wo / 2 + tw / 2);
    m.set(l.face).frustum(tx, 0, SINK, ph, tw, D, tw * 0.86, D * 0.8);
    m.set(l.cap).frustum(tx, 0, ph, ph + 0.4, tw * 0.86, D * 0.8, tw * 0.94, D * 0.88);
    const f: Face = { zb: D / 2, yb: SINK, zt: D * 0.4, yt: ph, s: 1 };
    m.set(l.s.accent);
    onFace(m, f, tx - tw * 0.33, ph * 0.72, tx + tw * 0.33, ph * 0.8);
    m.set(l.s.accent2);
    onFace(m, f, tx - tw * 0.26, ph * 0.52, tx + tw * 0.26, ph * 0.57);
    m.set(l.dark);
    onFace(m, f, tx - 0.1, ph * 0.28, tx + 0.1, ph * 0.42);
    damageFace(m, f, l.face, tx - tw * 0.42, tx + tw * 0.42, 0.4, ph - 0.4, dmg, rnd);
    if (dmg < 2 || sx < 0) banner(m, l.s, tx + sx * tw * 0.2, D * 0.28, ph + 0.4, 1.8, 0.9, 0.6, 'pennant', sx > 0 ? -1 : 1);
  }
  m.set(l.face).box(-Wo / 2 - 0.1, gh, -D * 0.34, Wo / 2 + 0.1, gh + 1.1, D * 0.34);
  m.set(l.cap).box(-Wo / 2 - 0.2, gh + 1.1, -D * 0.38, Wo / 2 + 0.2, gh + 1.35, D * 0.38);
  m.set(COMMON.gold).box(-Wo * 0.38, gh + 0.5, D * 0.34, Wo * 0.38, gh + 0.64, D * 0.34 + 0.06);
  m.cyl(0, D * 0.34 + 0.04, gh + 0.38, gh + 0.76, 0.2, 0.2, 6);
  openDoors(m, l.wood, l.timber, Wo, gh - 0.1, D * 0.2, Math.min(Wo / 2, D * 0.5));
  return { deck: gh + 1.35, outer: D * 0.3 };
}

// ---- Era 2 ----

/** Japan era 2: ishigaki side bases bridged by a plastered yagura with a curved roof. */
function yaguraMon(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const tw = side - Wo / 2;
  const hb = Math.max(3.4, H * 0.55);
  const st = l.base;
  for (const sx of [-1, 1]) {
    const tx = sx * (Wo / 2 + tw / 2);
    for (let i = 0; i < 3; i++) {
      const t0 = i / 3;
      const t1 = (i + 1) / 3;
      const d0 = D * (1 - 0.14 * t0);
      const d1 = D * (1 - 0.14 * t1);
      m.set(tone(st, i % 2 === 0 ? 1 : 0.92)).frustum(tx, 0, i === 0 ? SINK : hb * t0, hb * t1, tw, d0, tw * 0.97, d1, i === 2);
    }
    damageFace(m, { zb: D / 2, yb: 0, zt: D * 0.43, yt: hb, s: 1 }, st, tx - tw * 0.42, tx + tw * 0.42, 0.3, hb - 0.2, dmg, rnd);
  }
  const s = l.s;
  const yw = 2 * side - 0.3;
  const yd = D * 0.7;
  const y1 = hb + 2.3;
  if (dmg < 2) {
    m.set(s.wall).box(-yw / 2, hb, -yd / 2, yw / 2, y1, yd / 2);
    facade(m, s, 0, 0, yw, yd, hb, y1, { door: false, storeys: 1 });
    // A fort's front shots come from the gate tower, clear of its roof and the keep behind it.
    m.set(l.dark);
    arrowSlit(m, { zb: yd / 2 + 0.06, zt: yd / 2 + 0.06, yb: hb, yt: y1, s: 1 }, -0.1, hb + 0.9, 0.1, hb + 1.65);
    damageFace(m, { zb: yd / 2, yb: hb, zt: yd / 2, yt: y1, s: 1 }, s.wall, -yw / 2 + 0.3, yw / 2 - 0.3, hb + 0.9, y1 - 0.15, dmg, rnd);
    curvedRoof(m, s, 0, 0, yw, yd, y1, 1.1, Math.min(0.5, (D - yd) / 2), true, false, s.wall);
  } else {
    // The burnt-out yagura: only charred posts and beams over the passage.
    m.set(COMMON.charred);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * (yw / 2 - 0.3), hb, sz * (yd / 2 - 0.3), 0.24, 1.4 + rnd(), 0.24);
    m.beam([-yw / 2, hb + 1.2, 0], [yw / 4, hb + 1.8, 0.3], 0.16);
  }
  // Gate frame, its beam and a maku curtain in the owner's colour with a white crest.
  m.set(s.timber);
  for (const sx of [-1, 1]) m.box(sx * Wo / 2 - 0.2, -0.5, -0.28, sx * Wo / 2 + 0.2, hb, 0.28);
  m.box(-Wo / 2 - 0.2, hb - 0.45, -0.32, Wo / 2 + 0.2, hb, 0.32);
  m.player(1).box(-Wo / 2 + 0.2, hb - 0.95, 0.32, Wo / 2 - 0.2, hb - 0.45, 0.36);
  m.set(COMMON.white).rod([0, hb - 0.7, 0.355], [0, hb - 0.7, 0.39], 0.2, 8);
  openDoors(m, s.timber, COMMON.black, Wo, hb - 0.5, -0.3, Wo / 2);
  banner(m, s, side - tw * 0.3, D * 0.3, hb, Math.min(4.2, H * 0.7), 0.6, 1.8, 'nobori', -1);
  return { deck: hb, outer: D * 0.39 };
}

/**
 * Egypt and England era 2: two round towers project from a gatehouse block over the passage, with
 * merlons, slits, a banner over the arch, and (England) a raised portcullis. Egypt's towers carry
 * ablaq bands and stepped merlons.
 */
function twinTower(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const en = l.nation === 'england';
  const mh = en ? 0.6 : 0.75;
  const shape = en ? 'square' : 'stepped';
  const r = Math.min(D * 0.36, Math.max(1.2, (side - Wo / 2) * 0.55));
  const tx = Wo / 2 + r;
  const tz = D / 2 - r;
  const yt = H + 1.2 - mh;
  const gh = Math.min(H * 0.55, 4.4);
  const by = H - 0.6;
  m.set(l.face);
  for (const sx of [-1, 1]) m.box(sx < 0 ? -side : Wo / 2, SINK, -D / 2, sx < 0 ? -Wo / 2 : side, by, tz);
  m.box(-Wo / 2 - 0.01, gh, -D / 2, Wo / 2 + 0.01, by, tz);
  // Corbels at the top corners of the passage suggest the arch.
  m.set(l.face2);
  for (const sx of [-1, 1]) {
    m.box(sx < 0 ? -Wo / 2 : Wo / 2 - 0.5, gh - 0.6, -D / 2, sx < 0 ? -Wo / 2 + 0.5 : Wo / 2, gh, tz);
    m.box(sx < 0 ? -Wo / 2 + 0.5 : Wo / 2 - 0.85, gh - 0.25, -D / 2, sx < 0 ? -Wo / 2 + 0.85 : Wo / 2 - 0.5, gh, tz);
  }
  m.set(l.cap).box(-side, by - 0.18, -D / 2 - 0.05, side, by, tz + 0.05);
  merlons(m, l.cap, -tx, tx, tz - 0.25, by, 0.6, mh, 0.45, 0.5, shape, NO_SPANS, dmg, rnd);
  merlons(m, l.cap, -side, side, -D / 2 + 0.25, by, 0.6, mh, 0.45, 0.5, shape, NO_SPANS, dmg, rnd);
  for (const sx of [-1, 1]) {
    const cx = sx * tx;
    m.set(l.base).cyl(cx, tz, SINK, 1.0, r + 0.15, r + 0.15, 10, false);
    m.set(l.face).cyl(cx, tz, 1.0, yt, r, r * 0.95, 10, true);
    if (!en) {
      m.set(ABLAQ);
      for (const y of [yt * 0.35, yt * 0.6]) m.cyl(cx, tz, y, y + 0.32, r - (r * 0.05 * (y - 1)) / (yt - 1) + 0.03, r - (r * 0.05 * (y + 0.32 - 1)) / (yt - 1) + 0.03, 10, false);
    }
    m.set(l.cap).cyl(cx, tz, yt - 0.2, yt, r * 0.95 + 0.1, r * 0.95 + 0.1, 10, false);
    ringMerlons(m, l.cap, cx, tz, r * 0.95 - 0.12, yt, 8, 0.6, mh, shape, dmg, rnd);
    cylSlits(m, l.dark, cx, tz, r * 0.975, yt * 0.5, 0.9, 0.15, 4, 0.3);
    damageCyl(m, l.face, cx, tz, r * 0.97, 1.2, yt - 0.4, dmg, rnd);
  }
  if (en) {
    m.set(l.metal);
    for (let i = 0; i < 5; i++) {
      const x = -Wo / 2 + ((i + 0.5) * Wo) / 5;
      m.box(x - 0.04, gh - 0.95, tz - 0.42, x + 0.04, gh, tz - 0.34);
      m.cyl(x, tz - 0.38, gh - 1.15, gh - 0.95, 0.05, 0, 4);
    }
    for (const y of [gh - 0.3, gh - 0.75]) m.box(-Wo / 2, y, tz - 0.42, Wo / 2, y + 0.07, tz - 0.34);
  }
  const f: Face = { zb: tz, yb: 0, zt: tz, yt: by, s: 1 };
  damageFace(m, f, l.face, -Wo / 2, Wo / 2, gh + 0.1, by - 0.25, dmg, rnd);
  hangingBanner(m, 0, tz + 0.01, by - 0.35, Math.min(1.2, Wo * 0.4), Math.min(1.8, by - gh - 0.8), l.cap);
  openDoors(m, l.wood, l.metal, Wo, gh - 0.05, -D * 0.15, Wo / 2);
  return { deck: by, outer: tz - 0.4 };
}

/**
 * Rome era 2 (a Theodosian gate): an arched passage through a gatehouse block, a brick voussoir ring
 * round the arch, two square towers standing out in front with crenellations and arched windows, a
 * banner over the arch.
 */
function romanGate(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const r = Math.min(D * 0.34, Math.max(1.2, (side - Wo / 2) * 0.55));
  const tx = Wo / 2 + r;
  const tz = D / 2 - r;
  const yt = H + 1.6 - 0.65;
  const R = Wo / 2;
  const ah = Math.min(H * 0.5, 3.6);
  const gh = ah + R;
  const by = Math.max(H - 0.6, gh + 1.2);
  m.set(l.face);
  for (const sx of [-1, 1]) m.box(sx < 0 ? -side : Wo / 2, SINK, -D / 2, sx < 0 ? -Wo / 2 : side, by, tz);
  m.box(-Wo / 2 - 0.01, gh, -D / 2, Wo / 2 + 0.01, by, tz);
  // The arch: spandrels close the top corners of the passage into a half circle on both faces, a
  // brick voussoir ring round it on the outer face.
  const n = 6;
  const P = (a: number, rr: number, z: number): [number, number, number] => [Math.cos(a) * rr, ah + Math.sin(a) * rr, z];
  for (const z of [tz, -D / 2]) {
    const out = z === tz ? 1 : -1;
    const zz = z + out * 0.01;
    m.set(l.face);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI;
      const a1 = ((i + 1) / n) * Math.PI;
      m.tri(P(a0, R, zz), P(a1, R, zz), [i < n / 2 ? R : -R, gh, zz], [0, 0, out]);
    }
    m.tri([R, gh, zz], [-R, gh, zz], P(Math.PI / 2, R, zz), [0, 0, out]);
  }
  m.set(COMMON.brick);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI;
    const a1 = ((i + 1) / n) * Math.PI;
    m.quad(P(a0, R, tz + 0.03), P(a1, R, tz + 0.03), P(a1, R + 0.42, tz + 0.03), P(a0, R + 0.42, tz + 0.03), [0, 0, 1]);
  }
  m.box(-side, H * 0.62, tz, side, H * 0.62 + 0.35, tz + 0.02);
  m.set(l.cap).box(-side, by - 0.18, -D / 2 - 0.05, side, by, tz + 0.05);
  merlons(m, l.cap, -tx + r, tx - r, tz - 0.25, by, 0.6, 0.65, 0.45, 0.5, 'square', NO_SPANS, dmg, rnd);
  merlons(m, l.cap, -side, side, -D / 2 + 0.25, by, 0.6, 0.65, 0.45, 0.5, 'square', NO_SPANS, dmg, rnd);
  for (const sx of [-1, 1]) {
    m.push().move(sx * tx, 0, tz);
    m.set(l.base).box(-r - 0.12, SINK, -r - 0.12, r + 0.12, 1.0, r + 0.12);
    m.set(l.face).box(-r, 1.0, -r, r, yt, r);
    m.set(COMMON.brick);
    for (const y of [yt * 0.32, yt * 0.6]) m.box(-r - 0.02, y, -r - 0.02, r + 0.02, y + 0.35, r + 0.02);
    m.set(l.cap).box(-r - 0.1, yt - 0.2, -r - 0.1, r + 0.1, yt, r + 0.1);
    squareMerlons(m, l.cap, r + 0.08, yt, 0.55, 0.65, 0.42, 0.45, 'square', dmg, rnd);
    const f: Face = { zb: r, yb: 0, zt: r, yt, s: 1 };
    m.set(l.dark);
    onFace(m, f, -0.25, yt - 2.0, 0.25, yt - 1.2);
    onFace(m, f, -0.15, yt - 1.2, 0.15, yt - 1.05);
    onFace(m, f, -0.07, yt * 0.4, 0.07, yt * 0.4 + 0.85);
    damageFace(m, f, l.face, -r + 0.2, r - 0.2, 1.3, yt - 0.4, dmg, rnd);
    m.pop();
  }
  const f: Face = { zb: tz, yb: 0, zt: tz, yt: by, s: 1 };
  damageFace(m, f, l.face, -Wo / 2, Wo / 2, gh + 0.6, by - 0.25, dmg, rnd);
  hangingBanner(m, 0, tz + 0.04, by - 0.3, Math.min(1.1, Wo * 0.35), Math.max(0.5, Math.min(1.5, by - gh - 0.9)), l.cap);
  openDoors(m, l.wood, l.metal, Wo, ah + R * 0.6, -D * 0.15, Wo / 2);
  return { deck: by, outer: tz - 0.4 };
}

// ---- Era 3 ----

/** Era 3: a vaulted passage through the rampart with a masonry front, a flag on the vault. */
function rampartGate(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd, T: number): PieceInfo {
  sideWalls(m, l, Wo / 2, side, T, H, dmg, rnd);
  const rv = H * 0.62;
  const gh = Math.min(3.6, rv - 0.1);
  const z1 = T / 2 - 0.05;
  const z0 = T / 2 - 1.0;
  // Vault over the passage, grass on top.
  m.set(l.earth).box(-Wo / 2 - 0.02, gh, -T * 0.36, Wo / 2 + 0.02, H - 0.9, z0);
  m.set(l.top).box(-Wo / 2 - 0.02, H - 0.9, -T * 0.36, Wo / 2 + 0.02, H - 0.6, z0);
  // Front: pillars, lintel, cornice.
  const pw = 0.75;
  m.set(l.cap);
  for (const sx of [-1, 1]) m.box(sx < 0 ? -Wo / 2 - pw : Wo / 2, SINK, z0, sx < 0 ? -Wo / 2 : Wo / 2 + pw, rv + 0.7, z1);
  m.set(l.face).box(-Wo / 2, gh, z0, Wo / 2, rv + 0.7, z1);
  m.set(l.cap).box(-Wo / 2 - pw - 0.12, rv + 0.7, z0 - 0.08, Wo / 2 + pw + 0.12, rv + 0.95, z1 + 0.1);
  const top = rv + 0.95;
  const hx = Wo / 2 + pw + 0.12;
  if (l.nation === 'england' || l.nation === 'rome') {
    // Pediment.
    m.set(l.cap);
    m.tri([-hx, top, z1 + 0.1], [hx, top, z1 + 0.1], [0, top + 1.0, z1 + 0.1], [0, 0, 1]);
    m.tri([-hx, top, z0 - 0.08], [hx, top, z0 - 0.08], [0, top + 1.0, z0 - 0.08], [0, 0, -1]);
    m.set(l.s.roof);
    m.quad([-hx - 0.1, top - 0.02, z1 + 0.18], [0, top + 1.04, z1 + 0.18], [0, top + 1.04, z0 - 0.16], [-hx - 0.1, top - 0.02, z0 - 0.16], [-1, 2, 0]);
    m.quad([hx + 0.1, top - 0.02, z1 + 0.18], [0, top + 1.04, z1 + 0.18], [0, top + 1.04, z0 - 0.16], [hx + 0.1, top - 0.02, z0 - 0.16], [1, 2, 0]);
  } else if (l.nation === 'japan') {
    gableRoof(m, 0, (z0 + z1) / 2, 2 * hx, z1 - z0, top, 0.8, 0.35, true, l.s.roof, l.s.roofEdge, l.face2, 0.12, 3, 'slate');
  } else {
    m.set(l.s.accent).box(-Wo / 2, rv + 0.25, z1, Wo / 2, rv + 0.45, z1 + 0.05);
    m.set(l.cap).box(-hx + 0.3, top, z0 + 0.1, hx - 0.3, top + 0.35, z1 - 0.1);
  }
  damageFace(m, { zb: z1, yb: 0, zt: z1, yt: rv + 0.7, s: 1 }, l.face, -Wo / 2 - pw, Wo / 2 + pw, gh + 0.1, rv + 0.6, dmg, rnd);
  openDoors(m, l.wood, l.metal, Wo, gh - 0.05, z0, Wo / 2);
  if (dmg < 2) banner(m, l.s, 0, -T * 0.1, H - 0.6, 2.6, 1.4, 0.9, 'flag', 1);
  return { deck: H - 0.6, outer: z0 - 0.3 };
}

// ---- Era 4 ----

/** Era 4: wall ends of the line's own form, a raised boom barrier, concrete blocks and a flag. */
function barrier(m: Mesher, l: FortLook, Wo: number, side: number, D: number, H: number, dmg: Damage, rnd: Rnd, T: number): PieceInfo {
  sideWalls(m, l, Wo / 2 + 0.3, side, T, H, dmg, rnd);
  const bx = -Wo / 2 - 0.1;
  const bz = Math.min(T / 2, D / 2) - 0.35;
  m.set(COMMON.white).box(bx - 0.15, 0, bz - 0.15, bx + 0.15, 1.1, bz + 0.15);
  // Boom raised almost upright, red and white, clear of the passage; shot away when broken.
  const len = Wo * 0.95;
  if (dmg === 2) {
    m.set(COMMON.vermilion).beam([bx - 0.3, 0.08, bz + 0.4], [bx - 0.3 - len * 0.45, 0.1, bz + 1.2], 0.12);
    m.set(COMMON.white).beam([bx - 0.2, 0.08, bz - 0.2], [bx - 0.2 - len * 0.3, 0.12, bz - 0.9], 0.12);
  } else {
    const ca = Math.cos(1.45);
    const sa = Math.sin(1.45);
    for (let i = 0; i < 4; i++) {
      m.set(i % 2 === 0 ? COMMON.vermilion : COMMON.white);
      const f0 = i / 4;
      const f1 = (i + 1) / 4;
      m.beam([bx + ca * len * f0, 1.0 + sa * len * f0, bz], [bx + ca * len * f1, 1.0 + sa * len * f1, bz], 0.12);
    }
  }
  // Concrete blocks in front of the wall ends, either side of the way in.
  m.set(l.base);
  const jz = Math.min(Math.min(T, D) / 2 + 0.6, D / 2 - 0.6);
  for (const sx of [-1, 1]) m.frustum(sx * (Wo / 2 + 0.4), jz, -0.2, 0.8, 0.6, 1.2, 0.24, 1.05);
  banner(m, l.s, Wo / 2 + 0.15, -bz, 0, H + 2.0, 1.2, 0.8, 'flag', -1);
  return { deck: H, outer: T * 0.2 };
}
