// Siege gear models (play-test round 16, siegelook): what the foot of a Conquer City order carry up to the
// walls. The sim gives them mantlets (sim/combat/siegeCover.ts), improvised ladders (combat/ladders.ts) and
// suppresses towers with arrows; these are the low poly parts the siege gear renderer draws for that:
//   - a mantlet in three looks by the owner's age: a wicker hurdle under a hide (Ancient), a plank wall on
//     two props (Classical and Medieval), and a plank wall on two wheels with a trail (Gunpowder and later),
//   - a scaling ladder (two rails, rungs, rope lashings), authored lying on the ground,
//   - an arrow stuck in a tower.
// Built with the buildings' Mesher, so they draw with the buildings material (player colour faces, the
// strategic fade). Model space: y up, the ground at y = 0, +z toward the wall, x along the line. A mantlet's
// board leans back on its props (MANTLET_LEAN is baked in); it is about MANTLET_W wide and MANTLET_H tall.

import * as THREE from 'three';
import { Mesher, type P3 } from '../buildings/kit/Mesher';
import { tone } from '../buildings/kit/style';
import { lin } from '../world/palette';

/** Width (m) and length up its face (m) of a mantlet's board, and its lean back from upright (rad). */
export const MANTLET_W = 1.6;
export const MANTLET_H = 1.7;
export const MANTLET_LEAN = 0.28;
/** A ladder is authored this long (m), lying along +z from its foot at the origin; the renderer scales z to fit the wall. */
export const LADDER_BASE = 7;
/** Half the width of a ladder (m). */
export const LADDER_HALF = 0.26;
/** A stuck arrow's shaft (m): the tip at the origin, the tail back along -z. */
export const STUCK_ARROW_LEN = 0.85;

export const SIEGE_GEAR_KEYS = ['mantlet:wicker', 'mantlet:plank', 'mantlet:wheeled', 'ladder', 'arrow'] as const;
export type SiegeGearKey = (typeof SIEGE_GEAR_KEYS)[number];

export interface SiegeGearModel {
  readonly key: SiegeGearKey;
  readonly geometry: THREE.BufferGeometry;
  readonly triangles: number;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
}

/** The mantlet look of a player in `age` (1 Ancient to 8). */
export function mantletKey(age: number): SiegeGearKey {
  return age <= 1 ? 'mantlet:wicker' : age <= 3 ? 'mantlet:plank' : 'mantlet:wheeled';
}

const WOOD = lin(0x7a5a3a);
const WOOD_PALE = lin(0x94714a);
const DARK_WOOD = lin(0x4a3524);
const BARK = lin(0x5e4630);
const WICKER = lin(0xa08454);
const WICKER_DARK = lin(0x6a5232);
const HIDE = lin(0x8c6a44);
const HIDE_DARK = lin(0x5a3a22);
const IRON = lin(0x45443f);
const ROPE = lin(0xc6ae80);
const LADDER_WOOD = lin(0x8a6a40);
const SHAFT = lin(0xb89a6a);
const FLETCH = lin(0xe6e0d0);

const LC = Math.cos(MANTLET_LEAN);
const LS = Math.sin(MANTLET_LEAN);
/** Outward normal of the leaning board's front face. */
const FRONT: P3 = [0, LS, LC];

/** A point of the leaning board: `x` along it, `u` m up its face from the ground line, `t` m out of its front. */
const at = (x: number, u: number, t: number): P3 => [x, u * LC + t * LS, -u * LS + t * LC];

/** A slab of the leaning board from x0 to x1 and u0 to u1, its front face `t1` out and its back `t0`. */
function board(m: Mesher, x0: number, x1: number, u0: number, u1: number, t0: number, t1: number): void {
  m.slab(at(x0, u0, t1), at(x1, u0, t1), at(x1, u1, t1), at(x0, u1, t1), t1 - t0, FRONT);
}

/** A prop behind the board: from its back `u` m up, down to the ground `back` m behind that point. */
function prop(m: Mesher, x: number, u: number, back: number, t = 0.07): void {
  const a = at(x, u, -0.07);
  m.set(DARK_WOOD).beam(a, [x, -0.05, a[2] - back], t);
}

/** Classical and Medieval: five planks on two battens, a painted band in the player colour, two props. */
function plank(m: Mesher, wheeled: boolean): void {
  const n = 5;
  const w = MANTLET_W / n;
  // Wheeled, the board rides clear of the ground on its axle.
  const u0 = wheeled ? 0.2 : -0.1;
  const tops = [0.0, 0.05, 0.02, 0.07, 0.01];
  for (let i = 0; i < n; i++) {
    const x0 = -MANTLET_W / 2 + i * w;
    m.set(i % 2 === 0 ? WOOD : i % 3 === 0 ? WOOD_PALE : tone(WOOD, 0.9));
    board(m, x0 + 0.008, x0 + w - 0.008, u0, MANTLET_H - tops[i]!, -0.03, 0.03);
  }
  m.set(DARK_WOOD);
  for (const u of [0.42, 1.28]) board(m, -MANTLET_W / 2 + 0.04, MANTLET_W / 2 - 0.04, u, u + 0.11, -0.085, -0.03);
  m.player();
  board(m, -MANTLET_W / 2 + 0.03, MANTLET_W / 2 - 0.03, 1.18, 1.4, 0.03, 0.042);
  if (!wheeled) {
    for (const x of [-0.5, 0.5]) prop(m, x, 1.3, 0.95);
    return;
  }
  // Gunpowder and later: iron straps, two solid wheels on an axle and a trail to push it by.
  m.set(IRON);
  for (const u of [0.3, 1.55]) board(m, -MANTLET_W / 2, MANTLET_W / 2, u, u + 0.06, 0.03, 0.04);
  const r = 0.27;
  const ax = at(0, 0.24, -0.12);
  m.set(DARK_WOOD).beam([-MANTLET_W / 2 - 0.1, r, ax[2]], [MANTLET_W / 2 + 0.1, r, ax[2]], 0.09);
  for (const s of [-1, 1]) {
    const x = s * (MANTLET_W / 2 + 0.07);
    m.set(WOOD_PALE).rod([x - 0.045, r, ax[2]], [x + 0.045, r, ax[2]], r, 10);
    m.set(IRON).rod([x - 0.06, r, ax[2]], [x + 0.06, r, ax[2]], 0.06, 6);
  }
  const hold = at(0, 1.25, -0.085);
  m.set(DARK_WOOD).beam(hold, [0, -0.04, hold[2] - 1.25], 0.09);
  for (const x of [-0.55, 0.55]) m.beam(at(x, 0.9, -0.085), [x * 0.2, r + 0.05, hold[2] - 0.75], 0.06);
}

/** Ancient: a hurdle of woven wicker on three stakes, a hide hung over its upper face, a cloth in the player colour. */
function wicker(m: Mesher): void {
  m.set(WICKER);
  board(m, -MANTLET_W / 2 + 0.04, MANTLET_W / 2 - 0.04, -0.05, MANTLET_H - 0.08, -0.025, 0.025);
  m.set(WICKER_DARK);
  for (const u of [0.12, 0.42, 0.72, 1.02, 1.32]) board(m, -MANTLET_W / 2 + 0.03, MANTLET_W / 2 - 0.03, u, u + 0.07, -0.032, 0.034);
  m.set(BARK);
  for (const x of [-MANTLET_W / 2 + 0.05, 0, MANTLET_W / 2 - 0.05]) m.rod(at(x, -0.3, 0), at(x, MANTLET_H + (x === 0 ? 0.02 : 0.1), 0), 0.04, 5);
  // The hide: hung from the top over the upper two thirds, a darker patch on it.
  m.set(HIDE);
  board(m, -0.62, 0.6, 0.62, MANTLET_H - 0.04, 0.034, 0.05);
  m.set(HIDE_DARK);
  board(m, -0.3, 0.12, 0.8, 1.12, 0.05, 0.057);
  m.player();
  board(m, 0.22, 0.56, 1.14, 1.5, 0.05, 0.06);
  for (const x of [-0.45, 0.45]) prop(m, x, 1.25, 0.95, 0.055);
}

/** A scaling ladder lying along +z from its foot: two rails, rungs, rope lashings and a rag in the player colour at its top. */
function ladder(m: Mesher): void {
  const x = LADDER_HALF - 0.05;
  m.set(LADDER_WOOD);
  for (const s of [-1, 1]) m.box(s * x - 0.05, -0.06, -0.05, s * x + 0.05, 0.06, LADDER_BASE, true);
  m.set(tone(LADDER_WOOD, 0.88));
  for (let z = 0.3; z < LADDER_BASE - 0.15; z += 0.36) m.box(-x, -0.022, z - 0.028, x, 0.022, z + 0.028, true);
  m.set(ROPE);
  for (const z of [0.3, LADDER_BASE - 0.24]) for (const s of [-1, 1]) m.box(s * x - 0.062, -0.072, z - 0.05, s * x + 0.062, 0.072, z + 0.05, true);
  m.player();
  m.box(-x + 0.02, 0.022, LADDER_BASE - 0.58, x - 0.02, 0.04, LADDER_BASE - 0.3);
}

/** An arrow stuck in a face: the tip at the origin (in the face), the shaft and its feathers back along -z. */
function arrow(m: Mesher): void {
  m.jitter = 0;
  // A little stouter than a real shaft, so it reads from the play view.
  m.set(SHAFT).rod([0, 0, -STUCK_ARROW_LEN], [0, 0, 0], 0.02, 4, false);
  m.set(FLETCH);
  const z0 = -STUCK_ARROW_LEN;
  const z1 = z0 + 0.2;
  m.panel([0, -0.07, z0], [0, 0.07, z0], [0, 0.045, z1], [0, -0.045, z1], [1, 0, 0]);
  m.panel([-0.07, 0, z0], [0.07, 0, z0], [0.045, 0, z1], [-0.045, 0, z1], [0, 1, 0]);
}

const BUILD: Readonly<Record<SiegeGearKey, (m: Mesher) => void>> = {
  'mantlet:wicker': wicker,
  'mantlet:plank': (m) => plank(m, false),
  'mantlet:wheeled': (m) => plank(m, true),
  ladder,
  arrow,
};

/** Build one siege gear model. */
export function buildSiegeGear(key: SiegeGearKey): SiegeGearModel {
  const m = new Mesher(key.length * 173 + key.charCodeAt(key.length - 1));
  m.jitter = 0.05;
  BUILD[key](m);
  const out = m.build();
  out.geometry.name = `siegeGear:${key}`;
  return { key, geometry: out.geometry, triangles: out.triangles, min: out.min, max: out.max };
}
