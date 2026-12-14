// Slot assignment: give each living soldier the formation slot that keeps paths from crossing.
// Allocation free after warm-up: it runs on every death in a battle.

import type { Squad } from '../types';
import { layoutInto } from './formation';

let cap = 0;
let order = new Int32Array(0);
let lxs = new Float64Array(0);
let lzs = new Float64Array(0);
let ids = new Int32Array(0);
let sox = new Float32Array(0);
let soz = new Float32Array(0);

function ensure(n: number): void {
  if (n <= cap) return;
  cap = Math.max(n, cap * 2, 32);
  order = new Int32Array(cap);
  lxs = new Float64Array(cap);
  lzs = new Float64Array(cap);
  ids = new Int32Array(cap);
  sox = new Float32Array(cap);
  soz = new Float32Array(cap);
}

/** Front to back, then left to right, then id: the formationLayout slot order. */
function before(a: number, b: number): boolean {
  const dz = lzs[b]! - lzs[a]!;
  if (dz !== 0) return dz < 0;
  const dx = lxs[a]! - lxs[b]!;
  if (dx !== 0) return dx < 0;
  return ids[a]! < ids[b]!;
}

/** Left to right, then id. */
function leftOf(a: number, b: number): boolean {
  const dx = lxs[a]! - lxs[b]!;
  if (dx !== 0) return dx < 0;
  return ids[a]! < ids[b]!;
}

function insertionSort(lo: number, hi: number, less: (a: number, b: number) => boolean): void {
  for (let i = lo + 1; i < hi; i++) {
    const v = order[i]!;
    let j = i - 1;
    while (j >= lo && less(v, order[j]!)) {
      order[j + 1] = order[j]!;
      j--;
    }
    order[j + 1] = v;
  }
}

/**
 * Reassign living soldiers to slots of a layout anchored at (ax, az) with `facing`, using the
 * squad's current files. Soldiers are ranked by how far forward they stand in that frame, cut into
 * ranks of `files`, and ordered left to right inside each rank, matching formationLayout's order.
 * A gun crew instead takes its slots around the gun, nearest soldier first.
 */
export function assignSlots(squad: Squad, ax: number, az: number, facing: number): void {
  const soldiers = squad.soldiers;
  ensure(soldiers.length);
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  let n = 0;
  for (let index = 0; index < soldiers.length; index++) {
    const so = soldiers[index]!;
    if (!so.alive) continue;
    const dx = so.pos.x - ax;
    const dz = so.pos.z - az;
    // right = (cos f, -sin f), forward = (sin f, cos f)
    lxs[index] = dx * c - dz * s;
    lzs[index] = dx * s + dz * c;
    ids[index] = so.id;
    order[n++] = index;
  }
  if (n === 0) return;

  if (squad.type.gun !== null) {
    assignCrew(squad, n);
    return;
  }

  const files = Math.max(1, Math.floor(squad.files));
  insertionSort(0, n, before);
  for (let r = 0; r * files < n; r++) {
    const lo = r * files;
    const hi = Math.min(n, lo + files);
    insertionSort(lo, hi, leftOf);
    for (let k = lo; k < hi; k++) soldiers[order[k]!]!.slot = k;
  }
}

/**
 * Play-test round 13: a volley squad lost men (`count` live now). Ranks stay as they are: each gap is
 * filled from the rear, by the man of the highest slot, so no rank but the last is reshuffled and a
 * loaded or aiming rank keeps its men (a full re-sort after every death left reloading men in a loaded
 * rank, which then held its volley for them). Slots stay packed (0..count-1).
 */
export function fillRanks(squad: Squad, count: number): void {
  const soldiers = squad.soldiers;
  ensure(soldiers.length);
  // Which slots below count are held, and by whom; men at or past count (or doubled up) move.
  let movers = 0;
  for (let k = 0; k < count; k++) order[k] = -1;
  for (let index = 0; index < soldiers.length; index++) {
    const so = soldiers[index]!;
    if (!so.alive) continue;
    if (so.slot >= 0 && so.slot < count && order[so.slot] === -1) order[so.slot] = index;
    else ids[movers++] = index;
  }
  // Movers from the rear first: the highest slot fills the first gap.
  for (let a = 1; a < movers; a++) {
    const v = ids[a]!;
    let b = a - 1;
    while (b >= 0 && soldiers[ids[b]!]!.slot < soldiers[v]!.slot) {
      ids[b + 1] = ids[b]!;
      b--;
    }
    ids[b + 1] = v;
  }
  // There are as many movers as gaps (count living men in all).
  let m = 0;
  for (let k = 0; k < count && m < movers; k++) {
    if (order[k] !== -1) continue;
    soldiers[ids[m++]!]!.slot = k;
  }
}

/** Crew slots in order, each to the nearest unassigned crewman (ties by id). */
function assignCrew(squad: Squad, n: number): void {
  layoutInto(squad.type, n, squad.files, squad.formation, sox, soz);
  const soldiers = squad.soldiers;
  for (let slot = 0; slot < n; slot++) {
    let best = slot;
    let bestD = Infinity;
    for (let k = slot; k < n; k++) {
      const i = order[k]!;
      const ex = lxs[i]! - sox[slot]!;
      const ez = lzs[i]! - soz[slot]!;
      const d = ex * ex + ez * ez;
      if (d < bestD || (d === bestD && ids[i]! < ids[order[best]!]!)) {
        bestD = d;
        best = k;
      }
    }
    const pick = order[best]!;
    order[best] = order[slot]!;
    order[slot] = pick;
    soldiers[pick]!.slot = slot;
  }
}
