// Field defense pieces (docs/TECH.md 24.7): the low poly parts a field work is assembled from, each drawn
// instanced. A work is a row of pieces (stakes, planted shields, palisade logs, pavises, gabions, felled
// trees, trench and sandbag runs, wire bays, hedgehogs, cover panels) plus a patch of dug earth under it,
// an ownership pennant where no face carries the player colour, and scattered bits once razed. Model
// space: y up, the ground at y = 0 (planted parts reach below it), +z toward the enemy (the work's front),
// x along the line. Shields and pavises are drawn per nation (Rome: the scutum and the pluteus).

import * as THREE from 'three';
import type { NationId } from '../../data/nations';
import { Layer, Mesher, type P3 } from '../buildings/kit/Mesher';
import { COMMON, mix, tone } from '../buildings/kit/style';
import { rng } from '../forts/kit/geom';
import { lin, type RGB } from '../world/palette';

/** How a piece goes down when it breaks: falls over and lies on the ground, or slumps into a low heap. */
export type Fall = 'topple' | 'slump';

export interface PieceModel {
  readonly key: string;
  readonly geometry: THREE.BufferGeometry;
  readonly triangles: number;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
  readonly fall: Fall;
  /** Height lifted off the ground when it lies toppled (half its thickness, m). */
  readonly lie: number;
}

const BARK = lin(0x5e4630);
const WOOD = lin(0x7a5a3a);
const DARK_WOOD = lin(0x4a3524);
const FRESH = lin(0xc89f68);
const WICKER = lin(0xa08454);
const WICKER_DARK = lin(0x6a5232);
const IRON = lin(0x45443f);
const STEEL = lin(0x6f747a);
const SAND = lin(0xb9a57c);
const SAND_DARK = lin(0x9c8a64);
const OLIVE = lin(0x5d6448);
const OLIVE_DARK = lin(0x474d37);
const BLACK = lin(0x1d1d1f);
const GOLD = lin(0xd4a72c);
const HIDE = lin(0xe8e0cc);
const HIDE_SPOT = lin(0x5a3a22);
const WHITE = lin(0xece6d6);
const BAMBOO = lin(0xb4b064);
const BAMBOO_DARK = lin(0x88863f);
const ROPE = lin(0xc6ae80);

type Outline = readonly (readonly [number, number])[];

/** Flat plate from a convex outline in the x/y plane, from z0 to z1 (front face toward +z). */
function plate(m: Mesher, outline: Outline, z0: number, z1: number): void {
  const n = outline.length;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of outline) {
    cx += x;
    cy += y;
  }
  cx /= n;
  cy /= n;
  const jitter = m.jitter;
  m.jitter = 0;
  for (let i = 0; i < n; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % n]!;
    m.tri([cx, cy, z1], [a[0], a[1], z1], [b[0], b[1], z1], [0, 0, 1]);
    m.tri([cx, cy, z0], [a[0], a[1], z0], [b[0], b[1], z0], [0, 0, -1]);
  }
  m.jitter = jitter;
  for (let i = 0; i < n; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % n]!;
    m.quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, 0]);
  }
}

/** The outline scaled by k about (cx, cy). */
const shrink = (o: Outline, k: number, cx: number, cy: number): Outline => o.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as const);

/** Circle outline. */
function circle(r: number, n: number, cx: number, cy: number): Outline {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/** Rectangle outline from (x0, y0) to (x1, y1). */
const rect = (x0: number, y0: number, x1: number, y1: number): Outline => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** A prop stick behind a standing board: from the back at `h` down to the ground `back` meters behind. */
function prop(m: Mesher, x: number, h: number, back: number, t = 0.045): void {
  m.set(DARK_WOOD).beam([x, h, -0.04], [x, -0.02, -back], t);
}

// ---------------------------------------------------------------- pieces

/** Cone from a ring of radius r round `a` to a point at `b` (sharpened branch ends). */
function spike(m: Mesher, a: P3, b: P3, r: number, n = 4): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-6) return;
  const wx = dx / l;
  const wy = dy / l;
  const wz = dz / l;
  let ux = -wz;
  let uy = 0;
  let uz = wx;
  let ul = Math.hypot(ux, uy, uz);
  if (ul < 1e-4) {
    ux = 1;
    uz = 0;
    ul = 1;
  }
  ux /= ul;
  uy /= ul;
  uz /= ul;
  const vx = wy * uz - wz * uy;
  const vy = wz * ux - wx * uz;
  const vz = wx * uy - wy * ux;
  const at = (k: number): P3 => {
    const t = (k / n) * Math.PI * 2;
    const c = Math.cos(t) * r;
    const s = Math.sin(t) * r;
    return [a[0] + ux * c + vx * s, a[1] + uy * c + vy * s, a[2] + uz * c + vz * s];
  };
  for (let k = 0; k < n; k++) {
    const t = ((k + 0.5) / n) * Math.PI * 2;
    m.tri(at(k), at(k + 1), b, [ux * Math.cos(t) + vx * Math.sin(t), uy * Math.cos(t) + vy * Math.sin(t), uz * Math.cos(t) + vz * Math.sin(t)]);
  }
}

/** A sharpened stake: bark to near the top, a long fresh-cut point. */
function stake(m: Mesher): void {
  m.set(BARK).cyl(0, 0, -0.35, 1.12, 0.072, 0.064, 6, false);
  m.set(FRESH).cyl(0, 0, 1.12, 1.45, 0.064, 0, 6, false);
}

/** Planted shields of the shield wall, in the owner's nation style, a prop behind each. */
function shield(m: Mesher, nation: NationId): void {
  if (nation === 'japan') {
    // Kofun tate: a tall tapered board painted with dark triangle bands.
    const o: Outline = [
      [-0.3, -0.12],
      [0.3, -0.12],
      [0.27, 1.5],
      [-0.27, 1.5],
    ];
    m.set(DARK_WOOD);
    plate(m, o, -0.025, 0.025);
    m.player();
    plate(m, shrink(o, 0.88, 0, 0.69), 0.025, 0.036);
    m.set(BLACK);
    for (const y of [0.25, 0.7, 1.15]) {
      for (const x of [-0.16, 0, 0.16]) plate(m, [[x - 0.07, y - 0.07], [x + 0.07, y - 0.07], [x, y + 0.07]], 0.036, 0.044);
    }
    prop(m, 0, 1.0, 0.4);
    return;
  }
  if (nation === 'egypt') {
    // Tall arch-top body shield with a cowhide patch on the player colour face.
    const o: [number, number][] = [
      [-0.29, -0.1],
      [0.29, -0.1],
    ];
    for (let i = 0; i <= 6; i++) {
      const a = (i / 6) * Math.PI;
      o.push([Math.cos(a) * 0.29, 1.05 + Math.sin(a) * 0.29]);
    }
    m.set(lin(0x5a3a22));
    plate(m, o, -0.022, 0.022);
    m.player();
    plate(m, shrink(o, 0.88, 0, 0.62), 0.022, 0.032);
    m.set(HIDE);
    plate(m, [[-0.15, 0.78], [0.13, 0.82], [0.16, 1.08], [-0.1, 1.14]], 0.032, 0.04);
    m.set(HIDE_SPOT);
    plate(m, [[-0.02, 0.88], [0.08, 0.9], [0.06, 1.0], [-0.03, 0.98]], 0.04, 0.046);
    prop(m, 0, 0.95, 0.4);
    return;
  }
  if (nation === 'rome') {
    // Scutum: a tall board curved in three panels, the player colour face, a gold spine and wings
    // round a steel boss, a pilum planted behind it.
    m.set(DARK_WOOD);
    plate(m, rect(-0.17, -0.1, 0.17, 1.0), -0.022, 0.022);
    m.player();
    plate(m, rect(-0.15, -0.06, 0.15, 0.96), 0.022, 0.03);
    for (const sx of [-1, 1]) {
      m.push().move(sx * 0.17, 0, 0).turn(sx * 0.42);
      m.set(DARK_WOOD);
      plate(m, sx < 0 ? rect(-0.15, -0.1, 0, 1.0) : rect(0, -0.1, 0.15, 1.0), -0.022, 0.022);
      m.player();
      plate(m, sx < 0 ? rect(-0.12, -0.06, 0, 0.96) : rect(0, -0.06, 0.12, 0.96), 0.022, 0.03);
      m.pop();
    }
    m.set(GOLD);
    plate(m, rect(-0.025, -0.04, 0.025, 0.94), 0.03, 0.036);
    plate(m, [[-0.13, 0.64], [0.13, 0.64], [0, 0.55]], 0.03, 0.036);
    plate(m, [[0, 0.35], [0.13, 0.26], [-0.13, 0.26]], 0.03, 0.036);
    m.set(STEEL);
    plate(m, circle(0.085, 8, 0, 0.45), 0.036, 0.08);
    m.set(WOOD).rod([0.12, -0.2, -0.3], [0.05, 1.35, 0.04], 0.02, 5);
    m.set(STEEL).rod([0.05, 1.35, 0.04], [0.04, 1.8, 0.08], 0.012, 4);
    return;
  }
  // England: a big kite shield set point down with a steel boss, a spear planted behind it.
  const kite: Outline = KITE.map(([x, y]) => [x * 1.75, 0.66 + y * 1.75] as const);
  m.set(DARK_WOOD);
  plate(m, kite, -0.022, 0.022);
  m.player();
  plate(m, shrink(kite, 0.88, 0, 0.62), 0.022, 0.032);
  m.set(STEEL);
  plate(m, circle(0.075, 8, 0, 0.92), 0.032, 0.075);
  plate(m, circle(0.04, 8, 0, 0.92), 0.075, 0.095);
  // Leaning forward against the shield's top, it stands upright once the shield leans back.
  m.set(WOOD).rod([0.14, -0.2, -0.3], [0.05, 1.6, 0.06], 0.018, 5);
  m.set(STEEL).rod([0.05, 1.6, 0.06], [0.04, 1.8, 0.1], 0.024, 4);
}

/** The kite shield outline of the English foot (visuals/m4England KITE), point down, 0.46 by 0.82 m. */
const KITE: Outline = [
  [-0.23, 0.22],
  [-0.17, 0.32],
  [0, 0.36],
  [0.17, 0.32],
  [0.23, 0.22],
  [0.2, 0.0],
  [0.12, -0.24],
  [0, -0.46],
  [-0.12, -0.24],
  [-0.2, 0.0],
];

/** Field palisade log: a sharpened post, the rail behind it, a rope lashing; `brace` adds a strut. */
function log(m: Mesher, brace: boolean): void {
  m.set(BARK).cyl(0, 0, -0.4, 2.2, 0.128, 0.118, 7, false);
  m.set(FRESH).cyl(0, 0, 2.2, 2.55, 0.118, 0, 7, false);
  m.set(DARK_WOOD).box(-0.13, 1.5, -0.22, 0.13, 1.62, -0.115);
  m.set(COMMON.rope).cyl(0, 0, 1.53, 1.59, 0.132, 0.132, 7, false);
  if (brace) m.set(DARK_WOOD).beam([0, 1.45, -0.18], [0, -0.15, -0.42], 0.08);
}

/** A standing pavise in the owner's nation style, a hinged prop leg behind. */
function pavise(m: Mesher, nation: NationId): void {
  if (nation === 'japan') {
    // Tedate: two planks, black battens, a player colour panel with a white mon.
    m.set(lin(0x8a6a44));
    plate(m, rect(-0.39, -0.1, -0.004, 1.62), -0.03, 0.03);
    plate(m, rect(0.004, -0.1, 0.39, 1.62), -0.03, 0.03);
    m.set(BLACK);
    for (const y of [0.1, 1.42]) plate(m, rect(-0.4, y, 0.4, y + 0.08), 0.03, 0.055);
    m.player();
    plate(m, rect(-0.33, 0.3, 0.33, 1.32), 0.03, 0.04);
    m.set(WHITE);
    plate(m, circle(0.15, 10, 0, 0.81), 0.04, 0.05);
    m.set(BLACK);
    plate(m, circle(0.065, 8, 0, 0.81), 0.05, 0.056);
    prop(m, 0, 1.1, 0.42, 0.05);
    return;
  }
  if (nation === 'egypt') {
    // Pointed-arch mantlet with a gold band and a gold roundel.
    const o: Outline = [
      [-0.38, -0.1],
      [0.38, -0.1],
      [0.38, 1.16],
      [0.3, 1.38],
      [0.16, 1.54],
      [0, 1.62],
      [-0.16, 1.54],
      [-0.3, 1.38],
      [-0.38, 1.16],
    ];
    m.set(lin(0x6a4a2c));
    plate(m, o, -0.03, 0.03);
    m.player();
    plate(m, shrink(o, 0.9, 0, 0.72), 0.03, 0.04);
    m.set(GOLD);
    plate(m, rect(-0.33, 1.14, 0.33, 1.2), 0.04, 0.048);
    plate(m, circle(0.14, 10, 0, 0.76), 0.04, 0.05);
    m.set(lin(0x8a1e1a));
    plate(m, rect(-0.1, 0.735, 0.1, 0.785), 0.05, 0.055);
    prop(m, 0, 1.1, 0.42, 0.05);
    return;
  }
  if (nation === 'rome') {
    // Pluteus: a wide plank mantlet in a dark timber frame, a player colour panel with a gold bar and
    // a gold roundel.
    m.set(WOOD);
    plate(m, rect(-0.38, -0.1, 0.38, 1.45), -0.03, 0.03);
    m.set(DARK_WOOD);
    for (const x of [-0.38, 0.38]) plate(m, rect(x - 0.04, -0.1, x + 0.04, 1.5), -0.035, 0.04);
    for (const y of [-0.1, 1.38]) plate(m, rect(-0.42, y, 0.42, y + 0.1), -0.035, 0.04);
    m.player();
    plate(m, rect(-0.3, 0.1, 0.3, 1.3), 0.03, 0.04);
    m.set(GOLD);
    plate(m, rect(-0.25, 0.94, 0.25, 1.0), 0.04, 0.048);
    plate(m, circle(0.12, 10, 0, 0.62), 0.04, 0.05);
    plate(m, [[-0.24, 0.8], [-0.12, 0.66], [-0.12, 0.58]], 0.04, 0.046);
    plate(m, [[0.24, 0.8], [0.12, 0.58], [0.12, 0.66]], 0.04, 0.046);
    prop(m, 0, 1.1, 0.42, 0.05);
    return;
  }
  // England: a tall pavise with rounded shoulders, a raised keel, a white cross on the player face.
  const o: Outline = [
    [-0.36, -0.1],
    [0.36, -0.1],
    [0.36, 1.4],
    [0.3, 1.52],
    [0.18, 1.58],
    [-0.18, 1.58],
    [-0.3, 1.52],
    [-0.36, 1.4],
  ];
  m.set(lin(0x6b5038));
  plate(m, o, -0.03, 0.03);
  m.player();
  plate(m, shrink(o, 0.9, 0, 0.72), 0.03, 0.04);
  m.set(lin(0x5a4230)).box(-0.05, -0.05, 0.03, 0.05, 0.75, 0.09);
  m.set(WHITE).box(-0.05, 0.75, 0.03, 0.05, 1.52, 0.09);
  m.set(WHITE).box(-0.28, 1.14, 0.04, 0.28, 1.23, 0.05);
  prop(m, 0, 1.1, 0.42, 0.05);
}

/** Gabion: a wicker drum filled with earth, dark weave bands, stakes standing out of the rim. */
function gabion(m: Mesher): void {
  m.set(WICKER).cyl(0, 0, -0.1, 1.45, 0.45, 0.44, 10, false);
  m.set(WICKER_DARK);
  for (const y of [0.15, 0.6, 1.05]) m.cyl(0, 0, y, y + 0.06, 0.462, 0.458, 10, false);
  m.set(COMMON.soil).cyl(0, 0, 1.41, 1.55, 0.44, 0.28, 10, true);
  m.set(FRESH);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    m.rod([Math.sin(a) * 0.44, -0.1, Math.cos(a) * 0.44], [Math.sin(a) * 0.45, 1.62, Math.cos(a) * 0.45], 0.02, 4, false);
  }
}

/** Abatis: a felled tree laid along the line, a crown of stout forked branches sharpened toward the enemy. */
function abatis(m: Mesher): void {
  m.set(BARK).rod([-1.15, 0.22, -0.42], [1.12, 0.16, -0.36], 0.19, 7);
  m.set(FRESH).rod([1.12, 0.16, -0.36], [1.15, 0.16, -0.36], 0.18, 7);
  const r = rng(71);
  for (let i = 0; i < 9; i++) {
    const base: P3 = [-1.0 + (i * 2.0) / 8, 0.3, -0.32];
    const tip: P3 = [base[0] + (r() - 0.5) * 0.35, 0.45 + r() * 0.8, 0.6 + r() * 0.1];
    m.set(BARK).rod(base, tip, 0.06, 5, false);
    const dx = tip[0] - base[0];
    const dy = tip[1] - base[1];
    const dz = tip[2] - base[2];
    const l = Math.hypot(dx, dy, dz);
    m.set(FRESH);
    spike(m, tip, [tip[0] + (dx / l) * 0.2, tip[1] + (dy / l) * 0.2, tip[2] + (dz / l) * 0.2], 0.06, 5);
    // A fork halfway up, sharpened too.
    const mid: P3 = [base[0] + dx * 0.5, base[1] + dy * 0.5, base[2] + dz * 0.5];
    const fork: P3 = [mid[0] + (r() - 0.5) * 0.45, mid[1] + 0.3 + r() * 0.2, mid[2] + 0.22];
    m.set(BARK).rod(mid, fork, 0.032, 4, false);
    m.set(FRESH);
    spike(m, fork, [fork[0] + (fork[0] - mid[0]) * 0.3, fork[1] + (fork[1] - mid[1]) * 0.3, fork[2] + (fork[2] - mid[2]) * 0.3], 0.032, 4);
  }
  m.set(BARK);
  for (const x of [-0.7, -0.05, 0.6]) m.rod([x, 0.3, -0.46], [x + 0.22, 0.95, -0.82], 0.05, 5, false);
}

/** Trench run, 1 m along x: a dark floor, the front parapet with a plank lining, spoil behind. */
function trench(m: Mesher): void {
  m.set(COMMON.soilDark).box(-0.505, -0.06, -0.62, 0.505, 0.025, 0.04);
  m.set(COMMON.soil).frustum(0, 0.38, -0.2, 0.56, 1.01, 0.7, 1.01, 0.24);
  m.set(WOOD).box(-0.5, -0.06, 0.03, 0.5, 0.46, 0.07);
  m.set(COMMON.soilLight).frustum(0, -0.66, -0.1, 0.14, 1.01, 0.18, 1.01, 0.08);
}

/**
 * Wire bay from x = 0 to x = 1: pickets just inside both ends (so a stretched bay keeps its posts on the
 * footprint; neighbours' posts stand side by side), front and back, three strands and two crossing ones.
 */
function wireBay(m: Mesher): void {
  const a = 0.035;
  const b = 1 - a;
  for (const x of [a, b]) {
    for (const z of [0.36, -0.36]) m.set(DARK_WOOD).rod([x, -0.3, z], [x, 0.95, z], 0.035, 5);
  }
  m.set(IRON);
  for (const z of [0.36, -0.36]) for (const y of [0.3, 0.6, 0.9]) m.beam([a, y, z], [b, y - 0.03, z], 0.014);
  m.beam([a, 0.9, 0.36], [b, 0.25, -0.36], 0.014);
  m.beam([a, 0.25, -0.36], [b, 0.88, 0.36], 0.014);
}

/**
 * Umadome bamboo fence bay (Japan, play-test round 10b), 1 m along x: two thick posts, three rails and
 * a row of upright canes lashed to them with rope, about 1.8 m tall, braced from behind (-z).
 */
function bamboo(m: Mesher): void {
  const a = 0.04;
  const b = 1 - a;
  m.set(BAMBOO_DARK);
  for (const x of [a, b]) m.rod([x, -0.35, 0], [x, 1.85, 0], 0.045, 6);
  m.set(BAMBOO);
  for (const y of [0.45, 1.05, 1.6]) m.beam([a, y, 0.06], [b, y + 0.02, 0.06], 0.026);
  for (let i = 1; i < 5; i++) {
    const x = i * 0.2;
    m.rod([x, -0.2, 0.02], [x, 1.7 + (i % 2) * 0.1, 0.02], 0.022, 5);
  }
  m.set(BAMBOO_DARK);
  // Nodes: a ring on each upright cane.
  for (let i = 1; i < 5; i++) for (const y of [0.75, 1.35]) m.cyl(i * 0.2, 0.02, y, y + 0.03, 0.026, 0.026, 5, false);
  m.set(ROPE);
  for (const x of [a, b]) for (const y of [0.45, 1.05, 1.6]) m.cyl(x, 0.02, y - 0.05, y + 0.05, 0.055, 0.055, 5, false);
  // Braces behind the posts.
  m.set(BAMBOO_DARK);
  for (const x of [a, b]) m.beam([x, 1.4, -0.03], [x, -0.05, -0.85], 0.03);
}

/** Sandbag run, 1 m along x: a breastwork five courses high, laid in bond, two rows thick at the base. */
function sandbags(m: Mesher): void {
  const bag = (x: number, y: number, z: number, len: number, c: RGB): void => {
    m.set(c).frustum(x, z, y, y + 0.2, len - 0.02, 0.3, len - 0.08, 0.24);
  };
  for (let c = 0; c < 5; c++) {
    const y = -0.04 + c * 0.2;
    for (const z of c < 3 ? [0.14, -0.16] : [0.1]) {
      if (c % 2 === 0) for (const x of [-0.25, 0.25]) bag(x, y, z, 0.5, (x > 0) === (z > 0) ? SAND : SAND_DARK);
      else {
        bag(0, y, z, 0.5, SAND);
        for (const x of [-0.375, 0.375]) bag(x, y, z, 0.25, SAND_DARK);
      }
    }
  }
}

/** Czech hedgehog: three steel beams crossed square to each other, standing on three ends. */
function hedgehog(m: Mesher): void {
  const L = 2.0;
  const c = L / (2 * Math.sqrt(3));
  const axes: P3[] = [
    [Math.sqrt(2 / 3), 1 / Math.sqrt(3), 0],
    [-1 / Math.sqrt(6), 1 / Math.sqrt(3), 1 / Math.sqrt(2)],
    [-1 / Math.sqrt(6), 1 / Math.sqrt(3), -1 / Math.sqrt(2)],
  ];
  m.set(STEEL);
  for (const a of axes) m.beam([-a[0] * (L / 2), c - a[1] * (L / 2) - 0.05, -a[2] * (L / 2)], [a[0] * (L / 2), c + a[1] * (L / 2) - 0.05, a[2] * (L / 2)], 0.1);
}

/** Deployable cover: an olive steel panel with a sight slot, two legs behind. */
function coverPanel(m: Mesher): void {
  m.set(OLIVE).box(-0.95, -0.08, 0.24, 0.95, 1.28, 0.3);
  m.set(OLIVE_DARK).box(-0.95, 1.28, 0.21, 0.95, 1.33, 0.3);
  m.set(BLACK).box(-0.2, 1.0, 0.3, 0.2, 1.05, 0.306);
  m.set(STEEL);
  for (const x of [-0.7, 0.7]) m.beam([x, 1.05, 0.22], [x, -0.05, -0.34], 0.06);
}

/** Ownership pennant: a pole with a swallow-tailed flag in the player colour that sways (a prop: it fades first). */
function pennant(m: Mesher): void {
  m.set(DARK_WOOD).rod([0, -0.25, 0], [0, 1.85, 0], 0.022, 5);
  m.set(GOLD).cyl(0, 0, 1.85, 1.95, 0.032, 0, 5, false);
  m.layer = Layer.Prop;
  // Flies diagonally inward over the work, so it shows from every side; it sways across its face.
  const k = Math.SQRT1_2;
  const at = (t: number, y: number): P3 => [-k * t, y, k * t + 0.02];
  m.sway = (x, _y, z) => -0.65 * Math.hypot(x, z);
  m.player();
  m.panel(at(0.02, 1.82), at(0.46, 1.8), at(0.36, 1.7), at(0.02, 1.58), [k, 0, k]);
  m.panelTri(at(0.02, 1.58), at(0.36, 1.7), at(0.46, 1.6), [k, 0, k]);
  m.sway = null;
  m.layer = Layer.Core;
}

/**
 * Dug earth under a work: about a unit square (scaled to the footprint) with an uneven trodden edge, dark in
 * the middle and paler outward, sunk into the ground so slopes show soil.
 */
function scar(m: Mesher): void {
  m.jitter = 0.1;
  const r = rng(431);
  const n = 18;
  const rim: number[] = [];
  for (let i = 0; i < n; i++) rim.push(0.78 + 0.21 * r());
  const at = (i: number, k: number, y: number): P3 => {
    const a = (i / n) * Math.PI * 2;
    // A square with rounded corners.
    const e = (rim[i % n]! * k * 0.5) / Math.pow(Math.pow(Math.abs(Math.sin(a)), 5) + Math.pow(Math.abs(Math.cos(a)), 5), 0.2);
    return [Math.sin(a) * e, y, Math.cos(a) * e];
  };
  const up: P3 = [0, 1, 0];
  const edge = mix(COMMON.soilLight, COMMON.lawn, 0.45);
  for (let i = 0; i < n; i++) {
    m.set(tone(COMMON.soilDark, 1.15)).tri([0, 0.045, 0], at(i, 0.72, 0.035), at(i + 1, 0.72, 0.035), up);
    m.set(edge).quad(at(i, 0.72, 0.035), at(i + 1, 0.72, 0.035), at(i + 1, 1, 0.012), at(i, 1, 0.012), up);
    m.quad(at(i, 1, 0.012), at(i + 1, 1, 0.012), at(i + 1, 1, -0.3), at(i, 1, -0.3), at(i, 1, 0));
  }
}

/** Scattered bits of a razed work, about 1.6 by 1.2 m: splinters, a broken plank, clods and char. */
function debris(m: Mesher): void {
  const r = rng(907);
  for (let i = 0; i < 9; i++) {
    const c = i % 3 === 0 ? COMMON.charred : i % 3 === 1 ? FRESH : WOOD;
    m.set(c).tbox((r() - 0.5) * 1.5, -0.02, (r() - 0.5) * 1.1, 0.25 + r() * 0.4, 0.05 + r() * 0.03, 0.05 + r() * 0.05, r() * Math.PI);
  }
  for (let i = 0; i < 6; i++) {
    const s = 0.12 + r() * 0.12;
    m.set(i % 2 ? COMMON.soil : COMMON.soilDark).frustum((r() - 0.5) * 1.4, (r() - 0.5) * 1.0, -0.04, s * 0.7, s * 1.4, s * 1.2, s * 0.6, s * 0.5);
  }
}

// ---------------------------------------------------------------- registry

interface PieceDef {
  build(m: Mesher): void;
  fall: Fall;
  lie: number;
}

const DEFS: Record<string, PieceDef> = {
  stake: { build: stake, fall: 'topple', lie: 0.05 },
  log: { build: (m) => log(m, false), fall: 'topple', lie: 0.12 },
  logBrace: { build: (m) => log(m, true), fall: 'topple', lie: 0.12 },
  gabion: { build: gabion, fall: 'slump', lie: 0 },
  abatis: { build: abatis, fall: 'slump', lie: 0 },
  trench: { build: trench, fall: 'slump', lie: 0 },
  wire: { build: wireBay, fall: 'slump', lie: 0 },
  bamboo: { build: bamboo, fall: 'topple', lie: 0.06 },
  sandbags: { build: sandbags, fall: 'slump', lie: 0 },
  hedgehog: { build: hedgehog, fall: 'topple', lie: 0.05 },
  cover: { build: coverPanel, fall: 'topple', lie: 0.04 },
  pennant: { build: pennant, fall: 'topple', lie: 0.02 },
  scar: { build: scar, fall: 'slump', lie: 0 },
  debris: { build: debris, fall: 'slump', lie: 0 },
};
for (const n of ['japan', 'egypt', 'england', 'rome'] as const) {
  DEFS[`shield:${n}`] = { build: (m) => shield(m, n), fall: 'topple', lie: 0.03 };
  DEFS[`pavise:${n}`] = { build: (m) => pavise(m, n), fall: 'topple', lie: 0.035 };
}

/** Every piece key (tests build them all). */
export const PIECE_KEYS: readonly string[] = Object.keys(DEFS);

/** Build one piece model. Throws on an unknown key. */
export function buildPiece(key: string): PieceModel {
  const def = DEFS[key];
  if (def === undefined) throw new Error(`fieldwork piece '${key}' is unknown`);
  const m = new Mesher(key.length * 131 + key.charCodeAt(0));
  m.jitter = 0.035;
  def.build(m);
  const out = m.build();
  out.geometry.name = `fieldwork:${key}`;
  return { key, geometry: out.geometry, triangles: out.triangles, min: out.min, max: out.max, fall: def.fall, lie: def.lie };
}
