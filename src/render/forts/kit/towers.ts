// Wall towers per nation and era (GDD 8.4 to 8.6, docs/TECH.md 23.4): wooden yagura and timber towers
// (era 1, Egypt a round mudbrick bastion), the plastered yagura, round limestone towers and the square
// English keep tower and the Roman (Theodosian) square tower (era 2), angled bastions (era 3) and
// pillboxes (era 4). A tower stands on a
// square of side S centred on the origin, H high; +z faces out of the ring.

import type { Mesher } from '../../buildings/kit/Mesher';
import { banner, curvedRoof, facade, gableRoof } from '../../buildings/kit/parts';
import { COMMON, tone } from '../../buildings/kit/style';
import { lin, type RGB } from '../../world/palette';
import type { FortLook } from '../look';
import { arrowSlit, courses, cylSlits, damageCyl, damageFace, hangingBanner, merlons, onFace, prism, rubble, sandbagRing, SINK, towerSlits, type Damage, type Face, type MerlonShape, type Rnd, type Span } from './geom';
import type { PieceInfo } from './walls';

const NO_SPANS: readonly Span[] = [];
const ABLAQ = lin(0x9c5a3e);

export function tower(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, gunPost = false, open = false): PieceInfo {
  switch (l.tower) {
    case 'woodYagura':
      return woodYagura(m, l, S, H, dmg, rnd, open);
    case 'timberTower':
      return timberTower(m, l, S, H, dmg, rnd, open);
    case 'roundMud':
      return roundTower(m, l, S, H, dmg, rnd, 'round');
    case 'roundStone':
      return roundTower(m, l, S, H, dmg, rnd, 'stepped');
    case 'yagura':
      return yagura(m, l, S, H, dmg, rnd, open);
    case 'keep':
      return keep(m, l, S, H, dmg, rnd);
    case 'romanTower':
      return romanTower(m, l, S, H, dmg, rnd);
    case 'bastion':
      return bastion(m, l, S, H, dmg, rnd, gunPost, open);
    case 'pillbox':
      return pillbox(m, l, S, H, dmg, rnd);
  }
}

/** Merlons around a circle of radius r at height y (round tower tops). */
export function ringMerlons(m: Mesher, col: RGB, cx: number, cz: number, r: number, y: number, n: number, w: number, h: number, shape: MerlonShape, dmg: Damage, rnd: Rnd): void {
  for (let i = 0; i < n; i++) {
    if (dmg === 2 && rnd() < 0.4) continue;
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.push().move(cx + Math.sin(a) * r, 0, cz + Math.cos(a) * r).turn(a);
    merlons(m, col, -w / 2 - 0.01, w / 2 + 0.01, 0, y, w, h, 0.42, 0, shape, NO_SPANS, 0, rnd);
    m.pop();
  }
}

/** Merlons along the four edges of a square of half side `hs` at height y. */
export function squareMerlons(m: Mesher, col: RGB, hs: number, y: number, w: number, h: number, t: number, gap: number, shape: MerlonShape, dmg: Damage, rnd: Rnd): void {
  for (let f = 0; f < 4; f++) {
    m.push().turn((f * Math.PI) / 2);
    merlons(m, col, -hs, hs - t, hs - t / 2, y, w, h, t, gap, shape, NO_SPANS, dmg, rnd);
    m.pop();
  }
}

/** Cracks and patches on the four faces of a box of half side hs (faces at |x|, |z| = hs). */
export function damageBox(m: Mesher, col: RGB, hs: number, y0: number, y1: number, dmg: Damage, rnd: Rnd): void {
  if (dmg === 0) return;
  const f: Face = { zb: hs, yb: y0, zt: hs, yt: y1, s: 1 };
  for (let k = 0; k < 4; k++) {
    m.push().turn((k * Math.PI) / 2);
    damageFace(m, f, col, -hs + 0.2, hs - 0.2, y0 + 0.2, y1 - 0.2, dmg, rnd);
    m.pop();
  }
}

// ---- Era 1 ----

/** Japan: a wooden watchtower on four raked posts with a planked platform and a bark roof. */
function woodYagura(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, open: boolean): PieceInfo {
  m.set(l.earth).frustum(0, 0, SINK, 0.35, S * 0.96, S * 0.96, S * 0.8, S * 0.8);
  const a = S * 0.36;
  const b = S * 0.28;
  const py = open ? H - 1 : H * 0.58;
  const post = (k: number): RGB => (dmg > 0 && k % 3 === 0 ? COMMON.charred : l.timber);
  let k = 0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      m.set(post(k++)).beam([sx * a, -0.5, sz * a], [sx * b, py + 1.3, sz * b], 0.24);
    }
  }
  // X braces on the four sides.
  m.set(l.wood);
  for (let f = 0; f < 4; f++) {
    m.push().turn((f * Math.PI) / 2);
    const z = (a + b) / 2;
    m.beam([-a * 0.97, 0.3, z], [b * 1.02, py - 0.15, z], 0.12);
    m.beam([a * 0.97, 0.3, z], [-b * 1.02, py - 0.15, z], 0.12);
    m.pop();
  }
  const pw = b + 0.45;
  m.set(l.wood).box(-pw, py, -pw, pw, py + 0.18, pw);
  // Breastwork of planks around the platform.
  const bw = dmg > 0 ? tone(l.face, 0.8) : l.face;
  for (let f = 0; f < 4; f++) {
    if (dmg === 2 && f === 1) continue;
    m.push().turn((f * Math.PI) / 2);
    m.set(bw).box(-pw, py + 0.18, pw - 0.1, pw, py + 1.2, pw);
    m.set(l.dark);
    arrowSlit(m, { zb: pw, zt: pw, yb: py, yt: py + 1.2, s: 1 }, -0.09, py + 0.5, 0.09, py + 1.05);
    m.pop();
  }
  if (dmg > 0) {
    const f: Face = { zb: pw, yb: py + 0.18, zt: pw, yt: py + 1.2, s: 1 };
    m.set(COMMON.charred);
    onFace(m, f, -pw * 0.6, py + 0.3, pw * 0.1, py + 1.1, 0.02);
  }
  const ry = py + 1.5;
  if (!open && dmg < 2) {
    m.set(l.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * b, py + 1.2, sz * b, 0.16, 0.32, 0.16);
    gableRoof(m, 0, 0, pw * 2, pw * 2, ry, H - ry - 0.15, 0.4, true, l.s.roof, l.s.roofEdge, l.face, 0.3, 0, 'thatch');
  } else if (!open) {
    m.set(COMMON.charred);
    m.beam([-pw, ry, -pw], [0.3, H - 0.6, 0.2], 0.14);
    m.beam([pw, ry, pw], [-0.2, H - 1.0, 0], 0.14);
    rubble(m, [COMMON.charred, l.face], -S * 0.45, S * 0.45, S * 0.2, S * 0.5, 5, 0.4, rnd);
  }
  // Ladder up the inner side.
  m.set(l.wood);
  m.beam([-0.3, 0, -a - 0.4], [-0.3, py, -b - 0.05], 0.08);
  m.beam([0.3, 0, -a - 0.4], [0.3, py, -b - 0.05], 0.08);
  banner(m, l.s, b + 0.2, b + 0.2, py + 0.18, H - py + 0.2, 0.55, 1.8, 'nobori', 1);
  return { deck: py + 0.18, outer: b };
}

/** England: a timber tower on a small mound, an open frame below and a planked room with a roof. */
function timberTower(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, open: boolean): PieceInfo {
  m.set(l.earth).frustum(0, 0, SINK, 0.2, S, S, S * 0.9, S * 0.9);
  m.set(l.top).frustum(0, 0, 0.2, 0.7, S * 0.9, S * 0.9, S * 0.72, S * 0.72);
  const a = S * 0.3;
  const y1 = H * 0.46;
  m.set(l.timber);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * a, -0.3, sz * a, 0.3, y1 + 0.3, 0.3);
  m.set(l.wood);
  for (let f = 0; f < 4; f++) {
    m.push().turn((f * Math.PI) / 2);
    m.beam([-a, 0.8, a], [a, y1 - 0.1, a], 0.12);
    m.pop();
  }
  const rw = S * 0.37;
  const y2 = open ? H - 0.45 : H * 0.8;
  m.set(l.wood).box(-rw - 0.15, y1, -rw - 0.15, rw + 0.15, y1 + 0.2, rw + 0.15);
  m.set(dmg > 0 ? tone(l.face, 0.85) : l.face).box(-rw, y1 + 0.2, -rw, rw, y2, rw);
  // Plank lines and slits.
  const f: Face = { zb: rw, yb: y1, zt: rw, yt: y2, s: 1 };
  m.set(tone(l.face, 0.75));
  for (let k = 0; k < 4; k++) {
    m.push().turn((k * Math.PI) / 2);
    for (let i = 1; i < 4; i++) onFace(m, f, -rw + (i * rw) / 2 - 0.03, y1 + 0.25, -rw + (i * rw) / 2 + 0.03, y2 - 0.05, 0.01);
    m.set(l.dark);
    arrowSlit(m, f, -0.1, y1 + 0.9, 0.1, y1 + 1.6);
    m.set(tone(l.face, 0.75));
    m.pop();
  }
  damageBox(m, l.face, rw, y1 + 0.2, y2, dmg, rnd);
  if (open) {
    m.set(l.wood).block(0, y2 - 0.04, 0, rw * 2 + 0.5, 0.22, rw * 2 + 0.5);
    banner(m, l.s, -rw, -rw, y2, 1.6, 0.9, 0.55, 'flag', 1);
    return { deck: y2 + 0.18, outer: rw };
  }
  if (dmg < 2) {
    m.set(l.s.roof).cyl(0, 0, y2 - 0.05, H - 0.05, (rw + 0.45) * Math.SQRT2, 0, 4, false, false, Math.PI / 4);
    m.set(l.s.roofEdge).cyl(0, 0, y2 - 0.25, y2 - 0.05, (rw + 0.45) * Math.SQRT2, (rw + 0.45) * Math.SQRT2, 4, false, false, Math.PI / 4);
    banner(m, l.s, 0, 0, H - 0.4, 1.4, 1.0, 0.65, 'flag', 1);
  } else {
    m.set(COMMON.charred).beam([-rw, y2, -rw], [0.2, H - 0.8, 0.1], 0.14);
    m.beam([rw, y2, -rw], [-0.1, H - 1.3, 0.2], 0.14);
  }
  return { deck: y1 + 0.2, outer: rw };
}

/**
 * A round battered tower with merlons around its walk: Egyptian mudbrick bastion ('round', era 1)
 * or limestone tower with ablaq bands ('stepped', era 2).
 */
function roundTower(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, shape: MerlonShape): PieceInfo {
  const mh = shape === 'round' ? 0.55 : 0.75;
  const yt = H - mh;
  const r0 = S * 0.48;
  const r1 = S * 0.41;
  const rAt = (y: number): number => r0 + ((r1 - r0) * Math.max(0, y)) / yt;
  m.set(l.base).cyl(0, 0, SINK, 0.4, r0 + 0.1, r0 + 0.1, 12, false);
  const bands = shape === 'stepped' ? 4 : 2;
  let y = 0.4;
  for (let i = 0; i < bands; i++) {
    const y1 = 0.4 + ((yt - 0.4) * (i + 1)) / bands;
    m.set(i % 2 === 0 ? l.face : tone(l.face, 0.95)).cyl(0, 0, y, y1, rAt(y), rAt(y1), 12, i === bands - 1);
    if (shape === 'stepped' && i < bands - 1) m.set(ABLAQ).cyl(0, 0, y1 - 0.18, y1 + 0.18, rAt(y1 - 0.18) + 0.03, rAt(y1 + 0.18) + 0.03, 12, false);
    y = y1;
  }
  m.set(l.cap).cyl(0, 0, yt - 0.25, yt, r1 + 0.1, r1 + 0.1, 12, false);
  ringMerlons(m, l.cap, 0, 0, r1 - 0.12, yt, shape === 'round' ? 10 : 12, shape === 'round' ? 0.6 : 0.62, mh, shape, dmg, rnd);
  cylSlits(m, l.dark, 0, 0, rAt(yt * 0.55) + 0.01, yt * 0.55, 0.8, 0.16, 5, 0.6, true);
  hangingBanner(m, 0, rAt(yt - 0.5) + 0.01, yt - 0.45, 0.85, 1.6, l.cap);
  damageCyl(m, l.face, 0, 0, rAt(yt * 0.5), 0.6, yt - 0.4, dmg, rnd);
  if (dmg === 2) rubble(m, [l.face, l.cap], -S * 0.45, S * 0.45, r0 * 0.6, r0 + 1.0, 6, 0.55, rnd);
  return { deck: yt, outer: r1 - 0.5 };
}

// ---- Era 2 ----

/** Japan: a two-storey plastered yagura with curved tiled roofs on a battered ishigaki base. */
function yagura(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, open: boolean): PieceInfo {
  const hb = H * 0.32;
  const st = l.base;
  for (let i = 0; i < 3; i++) {
    const t0 = i / 3;
    const t1 = (i + 1) / 3;
    const w0 = S + (S * 0.84 - S) * t0;
    const w1 = S + (S * 0.84 - S) * t1;
    m.set(tone(st, i % 2 === 0 ? 1 : 0.92)).frustum(0, 0, i === 0 ? SINK : hb * t0, hb * t1, w0, w0, w1, w1, i === 2);
  }
  damageBox(m, st, S * 0.46, 0.2, hb, dmg, rnd);
  const s = l.s;
  const w1 = S * 0.68;
  const h1 = Math.min(2.8, H * 0.26);
  const y1 = hb + h1;
  m.set(s.wall).box(-w1 / 2, hb, -w1 / 2, w1 / 2, y1, w1 / 2);
  // Use the upper storey to clear the perimeter wall. A broken tower retains its lower floor.
  const upper = open || dmg < 2;
  facade(m, s, 0, 0, w1, w1, hb, y1, { door: false, storeys: 1, windows: upper });
  if (!upper) towerSlits(m, l.dark, w1 / 2, w1 / 2, hb + h1 * 0.38, hb + h1 * 0.79);
  damageBox(m, s.wall, w1 / 2, hb + 0.9, y1, dmg, rnd);
  const r1 = curvedRoof(m, s, 0, 0, w1, w1, y1, 0.9, 0.6, false, false, s.wall);
  void r1;
  if (upper) {
    const w2 = S * 0.46;
    const y2 = y1 + 0.42;
    const h2 = open ? H - y2 - 0.5 : Math.min(2.1, H * 0.19);
    m.set(s.wall).box(-w2 / 2, y2 - 0.3, -w2 / 2, w2 / 2, y2 + h2, w2 / 2);
    facade(m, s, 0, 0, w2, w2, y2, y2 + h2, { door: false, storeys: 1, windows: false });
    towerSlits(m, l.dark, w2 / 2, w2 / 2, y2 + h2 * 0.38, y2 + h2 * 0.79);
    if (open) m.set(l.timber).block(0, y2 + h2 - 0.05, 0, w1, 0.3, w1);
    else curvedRoof(m, s, 0, 0, w2, w2, y2 + h2, Math.max(0.6, H - (y2 + h2) - 0.35), 0.5, true, false, s.wall);
  } else {
    m.set(COMMON.charred).beam([-w1 * 0.4, y1 + 0.5, 0], [w1 * 0.2, y1 + 1.6, 0.3], 0.16);
    rubble(m, [s.roof, s.wall, st], -S * 0.45, S * 0.45, S * 0.3, S * 0.5 + 0.8, 7, 0.45, rnd);
  }
  banner(m, s, S * 0.37, S * 0.37, hb, Math.min(4.6, H - hb - 0.4), 0.6, 2.0, 'nobori', 1);
  return { deck: open ? H - 0.25 : hb, outer: S * 0.4 - 0.3 };
}

/** England: a square stone keep tower with clasping buttresses, battlements and a corner turret. */
function keep(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const w = S * 0.86;
  const hs = w / 2;
  const yt = H - 1.0;
  m.set(l.base).frustum(0, 0, SINK, 1.6, S, S, w + 0.1, w + 0.1);
  m.set(l.face).box(-hs, 1.5, -hs, hs, yt, hs);
  m.set(l.face2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * (hs - 0.35), 1.5, sz * (hs - 0.35), 0.9, yt - 1.5 + 0.05, 0.9);
  m.set(l.cap).box(-hs - 0.1, H * 0.55, -hs - 0.1, hs + 0.1, H * 0.55 + 0.18, hs + 0.1);
  m.box(-hs - 0.08, yt - 0.2, -hs - 0.08, hs + 0.08, yt, hs + 0.08);
  squareMerlons(m, l.cap, hs + 0.08, yt, 0.6, 0.6, 0.5, 0.5, 'square', dmg, rnd);
  // Slits on each face, a door on the inner face.
  const f: Face = { zb: hs, yb: 0, zt: hs, yt, s: 1 };
  m.set(l.dark);
  for (let k = 0; k < 4; k++) {
    m.push().turn((k * Math.PI) / 2);
    courses(m, f, l.face, -hs + 0.81, hs - 0.81, 1.65, H * 0.55);
    m.set(l.dark);
    for (const y of [H * 0.32, H * 0.64]) {
      // The front banner covers the upper slit; archers use its unobstructed lower opening.
      if (k === 0 && y > H * 0.5) onFace(m, f, -0.08, y, 0.08, y + 0.95);
      else arrowSlit(m, f, -0.08, y, 0.08, y + 0.95);
    }
    if (k === 2) onFace(m, f, -0.55, 1.5, 0.55, 3.4);
    m.pop();
  }
  damageBox(m, l.face, hs, 1.6, yt - 0.2, dmg, rnd);
  if (dmg < 2) {
    // Corner turret at the back left.
    const tx = -hs + 0.75;
    const tz = -hs + 0.75;
    m.set(l.face).box(tx - 0.75, yt - 0.1, tz - 0.75, tx + 0.75, yt + 0.75, tz + 0.75);
    m.set(l.cap);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(tx + sx * 0.5, yt + 0.75, tz + sz * 0.5, 0.42, 0.45, 0.42);
  } else {
    rubble(m, [l.face, l.cap, l.base], -S * 0.45, S * 0.45, hs - 0.2, hs + 1.4, 8, 0.6, rnd);
  }
  // Scale the cloth down on the small corner towers so the lower opening remains clear.
  hangingBanner(m, 0, hs + 0.01, yt - 0.35, 1.2, Math.min(2.4, H * 0.23), l.cap);
  return { deck: yt, outer: hs - 0.4 };
}

/**
 * Rome: a square Theodosian tower on a battered plinth, limestone banded with red brick, arched
 * windows under the crenellations and a cornice at the deck.
 */
function romanTower(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const w = S * 0.84;
  const hs = w / 2;
  const yt = H - 0.8;
  m.set(l.base).frustum(0, 0, SINK, 1.2, S, S, w + 0.12, w + 0.12);
  m.set(l.face).box(-hs, 1.1, -hs, hs, yt, hs);
  m.set(COMMON.brick);
  for (const y of [H * 0.3, H * 0.56]) m.box(-hs - 0.02, y, -hs - 0.02, hs + 0.02, y + 0.38, hs + 0.02);
  m.set(l.cap).box(-hs - 0.12, yt - 0.25, -hs - 0.12, hs + 0.12, yt, hs + 0.12);
  squareMerlons(m, l.cap, hs + 0.1, yt, 0.6, 0.65, 0.45, 0.45, 'square', dmg, rnd);
  // Two arched windows on each face near the top, a slit lower down, a door on the inner face.
  const f: Face = { zb: hs, yb: 0, zt: hs, yt, s: 1 };
  const wy = yt - 2.2;
  for (let k = 0; k < 4; k++) {
    m.push().turn((k * Math.PI) / 2);
    courses(m, f, l.face, -hs, hs, 1.25, H * 0.56);
    for (const u of [-hs * 0.45, hs * 0.45]) {
      m.set(l.dark);
      onFace(m, f, u - 0.28, wy, u + 0.28, wy + 0.9);
      onFace(m, f, u - 0.17, wy + 0.9, u + 0.17, wy + 1.08);
      m.set(COMMON.brick);
      onFace(m, f, u - 0.4, wy + 1.08, u + 0.4, wy + 1.22, 0.04);
    }
    m.set(l.dark);
    arrowSlit(m, f, -0.06, H * 0.35, 0.06, H * 0.35 + 0.9);
    if (k === 2) onFace(m, f, -0.55, 1.1, 0.55, 3.0);
    m.pop();
  }
  damageBox(m, l.face, hs, 1.2, yt - 0.3, dmg, rnd);
  if (dmg === 2) rubble(m, [l.face, l.cap, COMMON.brick], -S * 0.45, S * 0.45, hs - 0.2, hs + 1.4, 8, 0.6, rnd);
  hangingBanner(m, 0, hs + 0.02, yt - 0.35, 1.1, Math.max(0.8, Math.min(2.2, wy - 0.2 - (H * 0.56 + 0.38))), l.cap);
  return { deck: yt, outer: hs - 0.4 };
}

// ---- Era 3 ----

/** Arrowhead bastion with a single battery or a sheltered lookout between batteries. */
function bastion(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd, gunPost: boolean, open: boolean): PieceInfo {
  const h = S / 2;
  const pts = [-h, -h, h, -h, h, S * 0.06, 0, h, -h, S * 0.06];
  const rv = H * 0.62;
  // Standalone forts borrow this shape at a third of the size for their corners.
  const scale = S / l.towerS;
  const bat = (l.wall === 'brick' ? 0.3 : 0.6) * scale;
  const inset = bat + 0.25 * scale;
  const belt = shrink(pts, inset * 0.42);
  m.set(tone(l.face, 0.78));
  prism(m, pts, SINK, rv * 0.42, inset * 0.42, false);
  m.set(l.cap);
  prism(m, belt, rv * 0.42, rv * 0.42 + 0.18 * scale, 0, false);
  m.set(l.face);
  prism(m, belt, rv * 0.42 + 0.18 * scale, rv, inset * 0.58, false);
  const mid = shrink(pts, bat);
  m.set(l.cap);
  prism(m, mid, rv, rv + 0.25, 0, true);
  const par = shrink(mid, 0.15 * scale);
  m.set(l.top);
  prism(m, par, rv + 0.25, H, 1.1 * scale, true);
  // Small arrow openings in the revetment also serve the corner towers borrowed by forts.
  const slitY = rv * 0.48;
  const section = shrink(pts, inset * 0.48);
  for (let side = 0; side < 5; side++) {
    const next = (side + 1) % 5;
    const ax = section[side * 2]!, az = section[side * 2 + 1]!;
    const bx = section[next * 2]!, bz = section[next * 2 + 1]!;
    let a = Math.atan2(bz - az, ax - bx);
    if (Math.sin(a) * (ax + bx) + Math.cos(a) * (az + bz) < 0) a += Math.PI;
    m.push().move((ax + bx) / 2, 0, (az + bz) / 2).turn(a).set(l.dark);
    arrowSlit(m, { zb: 0, zt: 0, yb: slitY, yt: slitY + 0.5, s: 1 }, -0.09, slitY, 0.09, slitY + 0.5);
    m.pop();
  }
  // Faces: patches and cracks per edge, on the plane from the bottom edge to the shrunk top edge.
  if (dmg > 0) {
    const topPts = shrink(pts, inset);
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      const ax = pts[i * 2]!;
      const az = pts[i * 2 + 1]!;
      const bx = pts[j * 2]!;
      const bz = pts[j * 2 + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      let nx = (bz - az) / len;
      let nz = -(bx - ax) / len;
      // Outward normal: away from the centroid (near the origin).
      if ((ax + bx) * nx + (az + bz) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      const tx = (topPts[i * 2]! + topPts[j * 2]!) / 2;
      const tz = (topPts[i * 2 + 1]! + topPts[j * 2 + 1]!) / 2;
      const off = ((ax + bx) / 2 - tx) * nx + ((az + bz) / 2 - tz) * nz;
      m.push().move((ax + bx) / 2, 0, (az + bz) / 2).turn(Math.atan2(nx, nz));
      damageFace(m, { zb: 0, yb: SINK, zt: -off, yt: rv, s: 1 }, l.face, -len / 2 + 0.4, len / 2 - 0.4, 0.3, rv - 0.3, dmg, rnd);
      m.pop();
    }
  }
  // Keep the centre of the deck free for the optional mounted engine.
  if (scale < 0.75) {
    // The fort itself shoots. Its little corner platforms are decorative.
    m.set(l.cap).block(0, H - 0.2, 0.15, S * 0.45, 0.6, 0.28);
  } else if (open) {
    m.set(l.timber).cyl(0, 0, H - 0.03, H + 0.15, 1.7, 1.7, 12);
  } else if (gunPost) {
    for (const side of [-1, 1]) {
      m.push().move(side * 1.36, H, -0.14).turn(side * 0.69);
      m.set(l.base).box(-0.83, -0.3, 0.12, 0.83, 0.71, 0.59);
      m.set(l.cap).box(-0.87, 0.71, 0.08, 0.87, 0.83, 0.63);
      if (dmg < 2 || side < 0) {
        for (const x of [-0.7, 0.7]) m.set(l.timber).block(x, -0.25, 0, 0.15, 2.03, 0.16);
        gableRoof(m, 0, 0, 1.67, 1.1, 1.77, 0.49, 0.17, true, l.s.roof, l.s.roofEdge, l.face, 0.14, 0, 'slate');
      }
      m.pop();
    }
  } else {
    m.set(l.timber).box(-0.55, H - 0.19, 0.46, 0.55, H + 0.23, 1.64);
    for (const x of [-0.4, 0.4]) m.set(l.wood).block(x, H + 0.18, 1.05, 0.23, 0.46, 1.1);
    m.set(COMMON.black).rod([0, H + 0.48, 0.27], [0, H + 0.64, 3.23], 0.29, 8);
    m.set(l.metal).rod([0, H + 0.62, 2.94], [0, H + 0.63, 3.14], 0.35, 8);
    m.set(l.metal).rod([0, H + 0.48, 0.37], [0, H + 0.5, 0.67], 0.35, 8);
  }
  banner(m, l.s, 0, -S * 0.28, H, 3.0, 1.4, 0.9, 'flag', 1);
  if (dmg === 2) rubble(m, [l.face, l.cap, l.top], -h * 0.8, h * 0.8, h * 0.6, h + 1.2, 8, 0.6, rnd);
  return { deck: open ? H + 0.15 : H, outer: S * 0.26 };
}

/** Shrink a convex polygon toward its centroid by d meters. */
function shrink(pts: readonly number[], d: number): number[] {
  const n = pts.length / 2;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    cx += pts[i * 2]!;
    cz += pts[i * 2 + 1]!;
  }
  cx /= n;
  cz /= n;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2]!;
    const z = pts[i * 2 + 1]!;
    const r = Math.hypot(x - cx, z - cz) || 1;
    const k = Math.max(0, (r - d) / r);
    out.push(cx + (x - cx) * k, cz + (z - cz) * k);
  }
  return out;
}

// ---- Era 4 ----

/**
 * A hexagonal concrete pillbox with firing slits: Japan half buried in a grass mound, Egypt and
 * England behind a sandbag skirt. A small flag mast on top.
 */
function pillbox(m: Mesher, l: FortLook, S: number, H: number, dmg: Damage, rnd: Rnd): PieceInfo {
  const r = S * 0.4;
  const yr = H * 0.8;
  m.set(l.base).cyl(0, 0, SINK, yr, r, r * 0.96, 6, false, false, Math.PI / 6);
  const ap = r * 0.96 * Math.cos(Math.PI / 6);
  m.set(l.dark);
  for (let i = 0; i < 6; i++) {
    if (i === 3) continue;
    const a = Math.PI / 6 + ((i + 0.5) / 6) * Math.PI * 2;
    m.push().move(Math.sin(a) * (ap + 0.02), 0, Math.cos(a) * (ap + 0.02)).turn(a);
    m.quad([-0.45, yr - 0.75, 0], [0.45, yr - 0.75, 0], [0.45, yr - 0.5, 0], [-0.45, yr - 0.5, 0], [0, 0, 1]);
    m.arrowPort(0, yr - 0.625, 0.02);
    m.pop();
  }
  if (dmg < 2) m.set(l.cap).cyl(0, 0, yr, yr + 0.3, r + 0.2, r + 0.2, 6, true, true, Math.PI / 6);
  else {
    m.set(l.cap).cyl(0, 0, yr, yr + 0.3, r + 0.2, r + 0.2, 3, true, true, Math.PI / 6);
    rubble(m, [l.cap, l.base], -r, r, r * 0.3, r + 1.0, 6, 0.5, rnd);
  }
  if (l.nation === 'japan') {
    m.set(l.top).frustum(0, 0, SINK, yr * 0.62, S * 0.98, S * 0.98, S * 0.74, S * 0.74, false);
  } else {
    sandbagRing(m, l.bag, 0, 0, r + 0.5, 0, 3, 0.4, Math.PI * 2 - 0.4);
  }
  damageCyl(m, l.base, 0, 0, ap, 0.3, yr - 0.1, dmg, rnd);
  banner(m, l.s, -r * 0.45, -r * 0.45, yr + 0.3, 2.4, 1.0, 0.65, 'flag', 1);
  return { deck: yr + 0.3, outer: r * 0.6 };
}
