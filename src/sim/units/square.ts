// The hollow square (England's Hollow Square ability, play-test round 10b, data/abilities.ts HOLLOW_SQUARE):
// the squad's men on the four faces of a square round an empty middle, each face looking outward. Two
// rows a face once the squad has 8 men (the outer row kneels to fire, the inner row stands behind it),
// one row below that. Slot order: the outer row of every face first (round the faces in turn, so a short
// row stays even), then the inner row. Each slot's code tells its face (0 front, 1 right, 2 back, 3 left)
// and row (code < 4: the outer row): `code = face + 4 * row`. The front face's outer row stands at
// lz = 0 like a block's front rank, so the anchor stays the centre of the front. units/motion.ts lays it
// out and assigns the slots when the square forms or loses men (not per tick). Allocation free after warm-up.

import type { Squad } from '../types';

/** Local facing (radians from the squad's facing) of each face: front, right, back, left. */
export const SQUARE_FACE_ANGLE: readonly number[] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

/** The square takes two rows a face from this many men. */
const TWO_ROWS = 8;

/** Face (0 front, 1 right, 2 back, 3 left) of a slot code. */
export const squareFaceOf = (code: number): number => code & 3;

/** True for a slot code of the outer row (the kneeling one). -1 (no square) is not. */
export const outerRow = (code: number): boolean => code >= 0 && code < 4;

/**
 * Hollow square slot offsets for `count` men (lx right, lz forward; the front face's outer row at
 * lz = 0), with `fileGap` between men along a face and `rankGap` between its rows. Writes each slot's
 * code (face + 4 x row) into `face`.
 */
export function squareInto(count: number, fileGap: number, rankGap: number, ox: Float32Array, oz: Float32Array, face: Uint8Array): void {
  const rows = count >= TWO_ROWS ? 2 : 1;
  // Men a face in its outer row.
  const w = Math.max(1, Math.ceil(count / (4 * rows)));
  const half = ((w - 1) / 2) * fileGap;
  // Distance from the centre to a face's outer row: the inner rows of two faces meet a file gap apart at the corners.
  const h = half + (rows - 1) * rankGap + fileGap;
  const ring = 4 * w;
  for (let i = 0; i < count; i++) {
    const row = i < ring ? 0 : 1;
    const j = i - row * ring;
    // Men of this row (a short inner row is shared round the faces in turn), and of this face in it.
    const inRow = Math.min(ring, count - row * ring);
    const k = j & 3;
    const onFace = (inRow >> 2) + (k < (inRow & 3) ? 1 : 0);
    const t = ((j >> 2) - (onFace - 1) / 2) * fileGap;
    const n = h - row * rankGap;
    // Face k: outward normal (sin a, cos a), the row along its right (cos a, -sin a).
    const a = SQUARE_FACE_ANGLE[k]!;
    const sa = Math.sin(a);
    const ca = Math.cos(a);
    ox[i] = t * ca + n * sa;
    oz[i] = -t * sa + n * ca - h;
    face[i] = k + 4 * row;
  }
}

let cap = 0;
let sx = new Float64Array(0);
let sz = new Float64Array(0);
let taken = new Uint8Array(0);

/**
 * Give each living man a square slot: slot by slot (the outer rows first), the nearest man not yet
 * placed (ties by id), so the men walk the shortest way into the square. Run when the square forms or
 * loses men.
 */
export function assignSquare(squad: Squad, ox: Float32Array, oz: Float32Array, count: number): void {
  const soldiers = squad.soldiers;
  if (soldiers.length > cap) {
    cap = Math.max(soldiers.length, cap * 2, 32);
    sx = new Float64Array(cap);
    sz = new Float64Array(cap);
    taken = new Uint8Array(cap);
  }
  const c = Math.cos(squad.facing);
  const s = Math.sin(squad.facing);
  const ax = squad.anchor.x;
  const az = squad.anchor.z;
  for (let i = 0; i < soldiers.length; i++) {
    const so = soldiers[i]!;
    taken[i] = so.alive ? 0 : 1;
    if (!so.alive) continue;
    // In the squad's frame: right = (cos f, -sin f), forward = (sin f, cos f).
    const dx = so.pos.x - ax;
    const dz = so.pos.z - az;
    sx[i] = dx * c - dz * s;
    sz[i] = dx * s + dz * c;
  }
  for (let slot = 0; slot < count; slot++) {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < soldiers.length; i++) {
      if (taken[i] !== 0) continue;
      const ex = sx[i]! - ox[slot]!;
      const ez = sz[i]! - oz[slot]!;
      const d = ex * ex + ez * ez;
      if (d < bestD || (d === bestD && soldiers[i]!.id < soldiers[best]!.id)) {
        bestD = d;
        best = i;
      }
    }
    if (best === -1) return;
    taken[best] = 1;
    soldiers[best]!.slot = slot;
  }
}
