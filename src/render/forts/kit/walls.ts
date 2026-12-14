// Wall segments per nation and era (GDD 8.4 to 8.6, docs/TECH.md 23.4). A segment is L long (x),
// T thick (z, +z is the outer side) and H high, standing on y = 0 with masonry down to SINK. Damage 1
// adds cracks and dark patches; damage 2 also knocks out merlons and opens one or two breaches.
// Everything stays inside |x| <= L/2 and |z| <= T/2, except rubble fallen in front of a breach and the
// palisade's fighting step behind its stakes. Each returns its wall walk (data/wallWalk.ts), where men
// posted on the wall stand (play-test round 6).

import type { Mesher } from '../../buildings/kit/Mesher';
import { COMMON, tone } from '../../buildings/kit/style';
import type { RGB } from '../../world/palette';
import type { FortLook } from '../look';
import { ISHIGAKI_SHELF_DEPTH, PALISADE_STEP_BACK, wallWalkOf } from '../../../data/wallWalk';
import { bandOn, courses, damageFace, extrudeSpans, inBreach, merlons, onFace, rubble, sandbags, SINK, slits, spans, type Damage, type Face, type Rnd, type Span } from './geom';

/** Where props stand on a piece (traps on gates and towers): deck height and the outer edge z. */
export interface PieceInfo {
  deck: number;
  outer: number;
  /** Walls: the wall walk's stand line z, where posted men stand (data/wallWalk.ts). */
  walk?: number;
}

/** Build one wall segment in the look's form, with its wall walk's stand line. */
export function wallSegment(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const info = segment(m, l, L, T, H, dmg, rnd);
  info.walk = wallWalkOf(l.wall, H, T).z;
  return info;
}

function segment(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  switch (l.wall) {
    case 'palisade':
      return palisade(m, l, L, T, H, dmg, rnd);
    case 'ringwork':
      return ringwork(m, l, L, T, H, dmg, rnd);
    case 'mudbrick':
      return masonry(m, l, L, T, H, dmg, rnd, 'mud');
    case 'ishigaki':
      return ishigaki(m, l, L, T, H, dmg, rnd);
    case 'curtainEg':
      return masonry(m, l, L, T, H, dmg, rnd, 'eg');
    case 'curtainEn':
      return curtainEn(m, l, L, T, H, dmg, rnd);
    case 'earthwork':
    case 'brick':
      return rampart(m, l, L, T, H, dmg, rnd);
    case 'concrete':
      return concrete(m, l, L, T, H, dmg, rnd);
    case 'berm':
      return berm(m, l, L, T, H, dmg, rnd);
    case 'hesco':
      return hesco(m, l, L, T, H, dmg, rnd);
  }
}

/** A pointed log (palisade stake), or a charred stump when broken. */
export function stake(m: Mesher, col: RGB, x: number, z: number, y0: number, top: number, r: number, twist: number): void {
  m.set(col).cyl(x, z, y0, top - r * 2.4, r, r * 0.94, 5, false, false, twist);
  m.set(tone(col, 1.12)).cyl(x, z, top - r * 2.4, top, r * 0.94, 0, 5, false, false, twist);
}

/** A row of stakes along x0..x1 at z, from y0 up to about `top`. Breaches leave stumps or gaps. */
export function stakeRow(m: Mesher, l: FortLook, x0: number, x1: number, z: number, y0: number, top: number, r: number, sp: readonly Span[], dmg: Damage, rnd: Rnd): void {
  const n = Math.max(1, Math.round((x1 - x0) / (r * 2.05)));
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * step;
    if (inBreach(sp, x)) {
      if (rnd() < 0.5) continue;
      m.set(COMMON.charred).cyl(x, z, y0, y0 + 0.4 + rnd() * 0.8, r, r * 0.85, 5, true);
      continue;
    }
    const charred = dmg > 0 && rnd() < (dmg === 2 ? 0.32 : 0.18);
    const col = charred ? COMMON.charred : i % 3 === 0 ? tone(l.face, 1.12) : i % 3 === 1 ? l.face : tone(l.face, 0.9);
    if (dmg > 0 && rnd() < 0.12) {
      // A stake knocked loose, leaning on its neighbours.
      let lean = (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.3);
      if (x + lean < x0 + r || x + lean > x1 - r) lean = -lean;
      m.set(col).beam([x, y0, z], [x + lean, top - 0.5, z + 0.12], r * 1.6);
      continue;
    }
    stake(m, col, x, z, y0, top - rnd() * 0.22, r, i * 0.7);
  }
}

/** Charred logs fallen out of a breach. */
function fallenLogs(m: Mesher, sp: readonly Span[], z: number, r: number, rnd: Rnd): void {
  m.set(COMMON.charred);
  for (const s of sp) {
    if (s.k >= 1) continue;
    for (let i = 0; i < 3; i++) {
      const x = s.x0 + rnd() * (s.x1 - s.x0);
      const a = (rnd() - 0.5) * 1.4;
      const len = 1.2 + rnd() * 1.4;
      m.rod([x, r, z + 0.2], [x + Math.sin(a) * len, r, z + 0.2 + Math.cos(a) * len], r, 5);
    }
  }
}

// ---- Era 1 ----

/** Japan: a stockade of pointed logs on a low bank, with two binding rails behind. */
function palisade(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const bh = Math.min(0.55, H * 0.18);
  extrudeSpans(m, [T / 2, SINK, T / 2, 0.1, T * 0.3, bh, -T * 0.3, bh, -T / 2, 0.1, -T / 2, SINK], [l.earth, tone(l.earth, 1.06), tone(l.earth, 1.1), l.earth, l.earth], sp, () => 1);
  const r = Math.min(0.17, T * 0.3);
  stakeRow(m, l, -L / 2, L / 2, 0, -0.8, H, r, sp, dmg, rnd);
  m.set(l.timber);
  for (const s of sp) {
    if (s.k < 1 || s.x1 - s.x0 < 0.3) continue;
    for (const y of [0.85, H * 0.64]) m.box(s.x0, y, -r - 0.1, s.x1, y + 0.16, -r + 0.02);
  }
  // A plank fighting step behind the stakes on posts, so men posted on the wall look over them.
  const step = wallWalkOf('palisade', H, T).y;
  const z1 = -r - 0.05;
  const z0 = z1 - 2 * PALISADE_STEP_BACK + 0.1;
  for (const s of sp) {
    if (s.k < 1 || s.x1 - s.x0 < 0.3) continue;
    m.set(tone(l.timber, 1.08)).box(s.x0, step - 0.09, z0, s.x1, step, z1);
    m.set(l.timber);
    const n = Math.max(1, Math.round((s.x1 - s.x0) / 1.8));
    for (let i = 0; i < n; i++) {
      const x = s.x0 + ((i + 0.5) * (s.x1 - s.x0)) / n;
      m.box(x - 0.07, -0.3, z0 + 0.02, x + 0.07, step - 0.09, z0 + 0.16);
    }
  }
  fallenLogs(m, sp, T / 2, r, rnd);
  return { deck: step, outer: T / 2 };
}

/** England: a ringwork bank (ditch at its outer foot) with a palisade along the top. */
function ringwork(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const bank = H * 0.5;
  const zt = T * 0.16;
  const prof = [T / 2, SINK, T / 2, 0, T * 0.38, 0.3, zt, bank, -zt, bank, -T * 0.36, bank * 0.45, -T / 2, 0, -T / 2, SINK];
  extrudeSpans(m, prof, [l.earth, COMMON.soilDark, l.top, l.earth, l.top, tone(l.top, 0.94), l.earth], sp, (k) => 0.6 + 0.4 * k);
  const outer: Face = { zb: T * 0.38, yb: 0.3, zt, yt: bank, s: 1 };
  for (const s of sp) damageFace(m, outer, l.top, s.x0, s.x1, 0.35, bank * (0.6 + 0.4 * s.k) - 0.15, dmg, rnd, false);
  const r = 0.15;
  stakeRow(m, l, -L / 2, L / 2, 0, bank - 0.5, H, r, sp, dmg, rnd);
  m.set(l.timber);
  for (const s of sp) if (s.k >= 1 && s.x1 - s.x0 > 0.3) m.box(s.x0, bank + 0.5, -r - 0.1, s.x1, bank + 0.64, -r + 0.02);
  fallenLogs(m, sp, T / 2, r, rnd);
  return { deck: bank, outer: zt };
}

// ---- Masonry with a wall walk (Egypt eras 1 and 2) ----

/**
 * A battered wall with a parapet and merlons on the outer edge and a wall walk behind. 'mud' is the
 * Egyptian mudbrick wall with rounded merlons; 'eg' the limestone curtain with stepped merlons.
 */
function masonry(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd, kind: 'mud' | 'eg'): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const mh = kind === 'mud' ? 0.55 : 0.75;
  const pt = H - mh;
  const yw = pt - 0.6;
  const pw = Math.min(0.6, T * 0.2);
  const zt = T * (kind === 'mud' ? 0.36 : 0.44);
  const zi = -T * 0.38;
  const mid = kind === 'mud' ? H * 0.5 : H * 0.42;
  const zm = T / 2 - (T / 2 - zt) * (mid / pt);
  const prof = [T / 2, SINK, T / 2, 0, zm, mid, zt, pt, zt - pw, pt, zt - pw, yw, zi + 0.35, yw, zi + 0.35, yw + 0.35, zi, yw + 0.35, -T / 2, 0, -T / 2, SINK];
  const walk = tone(l.face2, 0.97);
  const lower = kind === 'mud' ? l.face : l.base;
  extrudeSpans(m, prof, [l.base, lower, l.face, l.cap, tone(l.face, 0.93), walk, l.cap, l.cap, tone(l.face, 0.96), l.base], sp);
  const f: Face = { zb: T / 2, yb: 0, zt, yt: pt, s: 1 };
  for (const s of sp) {
    const top = pt * s.k;
    if (s.k >= 1) courses(m, f, lower, s.x0, s.x1, 0.12, mid - 0.06);
    // Courses (mudbrick) or a string course (limestone) where the wall still stands.
    m.set(kind === 'mud' ? tone(l.face, 0.9) : l.cap);
    for (const y of kind === 'mud' ? [H * 0.28, H * 0.56] : [mid]) if (y + 0.14 < top - 0.1) bandOn(m, f, s.x0, s.x1, y, 0.14, kind === 'mud' ? 0.03 : 0.07);
    damageFace(m, f, l.face, s.x0, s.x1, 0.3, top - 0.3, dmg, rnd);
    if (s.k < 1) rubble(m, [l.face, l.base, l.cap], s.x0, s.x1, T / 2 - 0.2, T / 2 + 1.4, 7, 0.55, rnd);
  }
  merlons(m, l.cap, -L / 2, L / 2, zt - pw / 2, pt, kind === 'mud' ? 0.55 : 0.62, mh, pw, kind === 'mud' ? 0.45 : 0.5, kind === 'mud' ? 'round' : 'stepped', sp, dmg, rnd);
  slits(m, l.dark, f, -L / 2 + 0.6, L / 2 - 0.6, H - (kind === 'mud' ? 2.5 : 3.1), 0.8, 0.16, 2.6, sp);
  return { deck: yw, outer: zt - pw };
}

// ---- Era 2 ----

/** Japan: a battered ishigaki stone base, a white plaster wall with black boards and a dark tile cap. */
function ishigaki(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const hb = H * 0.55;
  const zt = T * 0.3;
  const prof = [T / 2, SINK, T / 2, 0, T * 0.42, hb * 0.5, zt, hb, -zt, hb, -T * 0.42, hb * 0.5, -T / 2, 0, -T / 2, SINK];
  const stone = l.base;
  const kb = (k: number): number => 0.8 + 0.2 * k;
  extrudeSpans(m, prof, [tone(stone, 0.9), stone, tone(stone, 0.93), tone(stone, 1.05), tone(stone, 0.95), stone, tone(stone, 0.9)], sp, kb);
  const base: Face = { zb: T / 2, yb: 0, zt, yt: hb, s: 1 };
  const z0 = zt - 0.55;
  const z1 = zt - 0.08;
  const yt = H - 0.55;
  const shelf = wallWalkOf('ishigaki', H, T).y;
  const plaster: Face = { zb: z1, yb: hb + 1, zt: z1, yt, s: 1 };
  for (const s of sp) {
    if (s.k >= 1) {
      // Two distinct slopes in the battered stone foundation.
      const joint = T * 0.42;
      courses(m, { ...base, yt: hb * 0.5, zt: joint }, stone, s.x0, s.x1, 0.1, hb * 0.5);
      courses(m, { ...base, yb: hb * 0.5, zb: joint }, tone(stone, 0.93), s.x0, s.x1, hb * 0.5, hb);
    }
    m.set(tone(stone, 0.86));
    if (hb * kb(s.k) > hb * 0.4) bandOn(m, base, s.x0, s.x1, hb * 0.3, 0.1, 0.03);
    damageFace(m, base, stone, s.x0, s.x1, 0.3, hb * kb(s.k) - 0.2, dmg, rnd);
    if (s.k < 1) {
      rubble(m, [l.face2, l.cap, stone], s.x0, s.x1, T / 2 - 0.2, T / 2 + 1.3, 7, 0.45, rnd);
      continue;
    }
    if (s.x1 - s.x0 < 0.2) continue;
    // The stone shelf (ishi-uchi-dana) behind the plaster wall that men on the wall stand on.
    if (shelf > hb + 0.05) m.set(tone(stone, 1.02)).box(s.x0, hb - 0.02, Math.max(-zt, z0 - ISHIGAKI_SHELF_DEPTH), s.x1, shelf, z0);
    m.set(l.timber).box(s.x0, hb - 0.02, z0 - 0.02, s.x1, hb + 1.0, z1 + 0.02);
    m.set(l.face2).box(s.x0, hb + 1.0, z0, s.x1, yt, z1);
    // Tile cap: two sloped planes and a ridge.
    const zc = (z0 + z1) / 2;
    const ov = 0.28;
    m.set(l.cap);
    m.slab([s.x0, yt, z1 + ov], [s.x1, yt, z1 + ov], [s.x1, H - 0.14, zc], [s.x0, H - 0.14, zc], 0.08, [0, 1, 1]);
    m.slab([s.x0, yt, z0 - ov], [s.x1, yt, z0 - ov], [s.x1, H - 0.14, zc], [s.x0, H - 0.14, zc], 0.08, [0, 1, -1]);
    m.set(l.s.roofEdge).box(s.x0, H - 0.24, zc - 0.1, s.x1, H, zc + 0.1);
    damageFace(m, plaster, l.face2, s.x0, s.x1, hb + 1.1, yt - 0.1, dmg, rnd);
    // Sama: alternating triangle and square loopholes.
    m.set(l.dark);
    const n = Math.max(1, Math.floor((s.x1 - s.x0) / 1.6));
    for (let i = 0; i < n; i++) {
      const x = s.x0 + ((i + 0.5) * (s.x1 - s.x0)) / n;
      const y = hb + 1.55;
      const z = z1 + 0.012;
      if (i % 2 === 0) m.tri([x - 0.17, y, z], [x + 0.17, y, z], [x, y + 0.3, z], [0, 0, 1]);
      else m.quad([x - 0.14, y, z], [x + 0.14, y, z], [x + 0.14, y + 0.28, z], [x - 0.14, y + 0.28, z], [0, 0, 1]);
    }
  }
  return { deck: shelf, outer: z0 };
}

/**
 * England: a grey stone curtain on a battered plinth with a wall walk, crenellations and slits. Rome
 * (the Theodosian walls) builds the same curtain in limestone banded with courses of red brick, and
 * in era 3 in brick with travertine courses.
 */
function curtainEn(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const zf = T / 2 - 0.3;
  const yb = Math.min(1.4, H * 0.18);
  const mh = 0.75;
  const pt = H - mh;
  const pw = Math.min(0.55, T * 0.2);
  const yw = pt - 1.05;
  const zi = -T / 2 + 0.3;
  const prof = [T / 2, SINK, T / 2, 0, zf, yb, zf, pt, zf - pw, pt, zf - pw, yw, zi + 0.3, yw, zi + 0.3, yw + 0.5, zi, yw + 0.5, zi, yb, -T / 2, 0, -T / 2, SINK];
  extrudeSpans(m, prof, [l.base, l.base, l.face, l.cap, tone(l.face, 0.93), tone(l.face2, 0.95), l.cap, l.cap, tone(l.face, 0.96), l.base, l.base], sp);
  const f: Face = { zb: zf, yb, zt: zf, yt: pt, s: 1 };
  for (const s of sp) {
    const top = pt * s.k;
    m.set(l.cap);
    if (yb + 0.2 < top) bandOn(m, f, s.x0, s.x1, yb, 0.16, 0.06);
    if (l.nation === 'rome') {
      m.set(l.era === 2 ? COMMON.brick : l.cap);
      for (const y of [H * 0.3, H * 0.58]) if (y + 0.35 < top - 0.1) bandOn(m, f, s.x0, s.x1, y, 0.35, 0.02);
    }
    if (s.k >= 1) courses(m, f, l.face, s.x0, s.x1, yb + 0.18, top - 0.08);
    // Putlog holes.
    m.set(l.dark);
    const n = Math.max(1, Math.floor((s.x1 - s.x0) / 1.9));
    for (let i = 0; i < n; i++) {
      const x = s.x0 + ((i + 0.5) * (s.x1 - s.x0)) / n;
      const y = H * 0.45;
      if (y + 0.2 < top) onFace(m, f, x - 0.09, y, x + 0.09, y + 0.18);
    }
    damageFace(m, f, l.face, s.x0, s.x1, yb + 0.2, top - 0.3, dmg, rnd);
    if (s.k < 1) rubble(m, [l.face, l.base, l.cap], s.x0, s.x1, T / 2 - 0.2, T / 2 + 1.5, 8, 0.6, rnd);
  }
  const mf: Face = { zb: zf, yb: pt, zt: zf, yt: H, s: 1 };
  merlons(m, l.cap, -L / 2, L / 2, zf - pw / 2, pt, 0.85, mh, pw, 0.55, 'square', sp, dmg, rnd, (cx) => {
    m.set(l.dark);
    onFace(m, mf, cx - 0.06, pt + 0.12, cx + 0.06, H - 0.12);
  });
  slits(m, l.dark, f, -L / 2 + 0.8, L / 2 - 0.8, H - 3.3, 0.9, 0.14, 3.2, sp);
  return { deck: yw, outer: zf - pw };
}

// ---- Era 3 ----

/**
 * Era 3 rampart: a stone (Japan, Egypt) or brick (England) revetment with a coping, a sloped earth
 * parapet, a terreplein behind it and an inner grass slope. Only towers have emplacements.
 */
function rampart(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const rv = H * 0.62;
  const brick = l.wall === 'brick';
  const zr = T / 2 - (brick ? 0.06 : 0.13) * rv;
  const zp = T * 0.2;
  const zq = T * 0.02;
  const yb = H - 1.35;
  const prof = [T / 2, SINK, T / 2, 0, zr, rv, zr, rv + 0.22, zr - 0.2, rv + 0.22, zp, H, zq, H, zq - 0.35, yb, -T * 0.38, yb, -T / 2, 0, -T / 2, SINK];
  const cols = [l.base, l.face, l.cap, l.cap, l.top, tone(l.top, 1.05), l.earth, tone(l.earth, 1.12), tone(l.top, 0.95), l.base];
  extrudeSpans(m, prof, cols, sp);
  for (const s of sp) {
    if (s.k < 1) rubble(m, [l.face, l.cap, l.earth], s.x0, s.x1, T / 2 - 0.3, T / 2 + 1.6, 8, 0.6, rnd);
  }
  const f: Face = { zb: T / 2, yb: 0, zt: zr, yt: rv, s: 1 };
  for (const s of sp) {
    if (s.k >= 1) courses(m, f, l.face, s.x0, s.x1, 0.12, rv - 0.12);
    if (brick && s.k >= 1) {
      // Stone quoin bands on the brick face.
      m.set(tone(l.cap, 0.95));
      bandOn(m, f, s.x0, s.x1, rv * 0.45, 0.16, 0.03);
    }
    damageFace(m, f, l.face, s.x0, s.x1, 0.3, rv * s.k - 0.25, dmg, rnd);
  }
  return { deck: yb, outer: zq };
}

// ---- Era 4 ----

/** Japan: a concrete wall dug into an earth bank, firing slits and sandbags on top. */
function concrete(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const yt = H - 0.45;
  const prof = [T / 2, SINK, T / 2, 0, T / 2 - 0.05, yt - 0.18, T / 2 - 0.22, yt, -T * 0.22, yt, -T / 2, 0.35, -T / 2, SINK];
  extrudeSpans(m, prof, [l.base, l.face, l.cap, l.face2, l.top, l.earth], sp);
  const f: Face = { zb: T / 2, yb: 0, zt: T / 2 - 0.05, yt: yt - 0.18, s: 1 };
  for (const s of sp) {
    damageFace(m, f, l.face, s.x0, s.x1, 0.2, yt * s.k - 0.25, dmg, rnd);
    if (s.k < 1) {
      // Bent rebar out of the broken top.
      m.set(l.metal);
      for (let i = 0; i < 4; i++) {
        const x = s.x0 + rnd() * (s.x1 - s.x0);
        const z = (rnd() - 0.5) * T * 0.5;
        const y = yt * s.k;
        m.beam([x, y - 0.2, z], [x + (rnd() - 0.5) * 0.5, y + 0.4 + rnd() * 0.4, z + (rnd() - 0.5) * 0.4], 0.05);
      }
      rubble(m, [l.face, l.base], s.x0, s.x1, T / 2 - 0.2, T / 2 + 1.0, 5, 0.5, rnd);
      continue;
    }
    if (s.x1 - s.x0 > 0.6) sandbags(m, l.bag, s.x0 + 0.04, s.x1 - 0.04, T * 0.12, yt, 2);
  }
  slits(m, l.dark, f, -L / 2 + 0.8, L / 2 - 0.8, yt - 0.85, 0.22, 0.9, 2.2, sp);
  return { deck: yt, outer: T * 0.12 };
}

/** Egypt: a rounded sand berm with sandbag positions along the crest. */
function berm(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const kz = T / 6;
  const top = H - 0.4;
  const ky = top / 2.9;
  const base = [3, 0, 2.3, 1.15, 1.35, 2.35, 0.45, 2.9, -0.5, 2.9, -1.5, 2.25, -2.4, 1.05, -3, 0];
  const prof = [3 * kz, SINK];
  for (let i = 0; i < base.length; i += 2) prof.push(base[i]! * kz, base[i + 1]! * ky);
  prof.push(-3 * kz, SINK);
  const t2 = tone(l.face, 0.94);
  extrudeSpans(m, prof, [l.base, l.face, t2, l.face, l.top, l.face, t2, l.face, l.base], sp);
  const f: Face = { zb: 2.3 * kz, yb: 1.15 * ky, zt: 1.35 * kz, yt: 2.35 * ky, s: 1 };
  for (const s of sp) {
    damageFace(m, f, l.face, s.x0, s.x1, 1.2 * ky, 2.3 * ky * s.k, dmg, rnd, false);
    // A blown breach spills its sand out in front.
    if (s.k < 1) m.set(tone(l.face, 0.96)).frustum((s.x0 + s.x1) / 2, T / 2 + 0.5, -0.1, 0.55, s.x1 - s.x0 + 0.6, 1.8, (s.x1 - s.x0) * 0.5, 0.6);
  }
  // Sandbag positions on the crest.
  const n = Math.max(1, Math.round(L / 5));
  for (let i = 0; i < n; i++) {
    const c = -L / 2 + ((i + 0.5) * L) / n;
    if (inBreach(sp, c) || (dmg === 2 && rnd() < 0.5)) continue;
    sandbags(m, l.bag, Math.max(-L / 2, c - 1.1), Math.min(L / 2, c + 1.1), 0.45 * kz, top - 0.04, 2);
  }
  return { deck: top, outer: 0.45 * kz };
}

/** England: Hesco baskets two high, the top row set back, with dark mesh seams. */
function hesco(m: Mesher, l: FortLook, L: number, T: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const sp = spans(L, dmg, rnd);
  const h1 = H * 0.5;
  const n = Math.max(1, Math.round(L / 1.1));
  const bw = L / n;
  const fill = l.face;
  for (let tier = 0; tier < 2; tier++) {
    const y0 = tier === 0 ? -0.5 : h1;
    const y1 = tier === 0 ? h1 : H;
    const d = tier === 0 ? T : T * 0.72;
    const zc = tier === 0 ? 0 : -T * 0.14;
    m.set(l.metal);
    for (const s of sp) {
      if (s.k < 1) continue;
      m.box(s.x0, y0, zc - d / 2 + 0.07, s.x1, y1 - 0.06, zc + d / 2 - 0.07);
    }
    for (let i = 0; i < n; i++) {
      const x0 = -L / 2 + i * bw + 0.03;
      const x1 = x0 + bw - 0.06;
      const cx = (x0 + x1) / 2;
      if (inBreach(sp, cx)) {
        if (tier === 1) continue;
        // A burst basket: low, with spilled fill in front.
        m.set(tone(fill, 0.9)).box(x0, y0, zc - d / 2, x1, 0.55, zc + d / 2);
        m.set(l.top).frustum(cx, d / 2 + 0.5, -0.1, 0.35, bw * 0.9, 1.2, bw * 0.5, 0.5);
        continue;
      }
      if (tier === 1 && dmg === 2 && rnd() < 0.2) continue;
      m.set(i % 2 === 0 ? fill : l.face2).box(x0, y0, zc - d / 2, x1, y1 - 0.05, zc + d / 2);
      m.set(l.top).box(x0 + 0.06, y1 - 0.05, zc - d / 2 + 0.06, x1 - 0.06, y1, zc + d / 2 - 0.06);
      // Mesh lines on the outer face.
      m.set(tone(l.metal, 1.2));
      const f: Face = { zb: zc + d / 2, yb: y0, zt: zc + d / 2, yt: y1, s: 1 };
      onFace(m, f, cx - 0.025, Math.max(0, y0), cx + 0.025, y1 - 0.06, 0.01);
      onFace(m, f, x0, (Math.max(0, y0) + y1) / 2 - 0.025, x1, (Math.max(0, y0) + y1) / 2 + 0.025, 0.01);
    }
  }
  const f: Face = { zb: T / 2, yb: 0, zt: T / 2, yt: h1, s: 1 };
  for (const s of sp) damageFace(m, f, fill, s.x0, s.x1, 0.15, h1 * (s.k < 1 ? 0.5 : 1) - 0.1, dmg, rnd, false);
  return { deck: H, outer: -T * 0.14 + T * 0.36 };
}
