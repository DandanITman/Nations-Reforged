// The places of an army that stands (Hold Area and the other stands, orders/field.ts). The line is dealt
// once (layout.ts) and every squad keeps its place: a newcomer takes one left empty, or a new one at the
// end of its row. All places are dealt again only when the point or the facing changes, when more than a
// third of them stand empty, while an enemy army is in sight (a battle line follows the fight), and once
// when it is gone.

import { frontageOf } from '../units/formation';
import type { Squad } from '../types';
import { roleOf, type Ctx } from './ctx';
import { boxSlots, lineSlots, slotX, slotZ } from './layout';
import type { Brain } from './state';

interface Place {
  squad: number;
  x: number;
  z: number;
  /** Half the width of the squad it was dealt for, with its gap (m), and that squad's role. */
  half: number;
  role: string;
}

interface Stand {
  serial: number;
  x: number;
  z: number;
  f: number;
  battle: boolean;
  places: Place[];
}

/** Dealt again when this share of the places is empty. */
const EMPTY = 1 / 3;
/** Places this close in depth are one row (m); a full row goes on in one this far behind it. */
const ROW = 6;
const ROW_BACK = 13;

const stands = new WeakMap<Brain, Stand>();

const halfOf = (sq: Squad): number => frontageOf(sq.files, sq.formation, sq.type.spacing) / 2 + 2;

/**
 * Write every squad's place at the stand (x, z), facing `f`, to slotX / slotZ. A line wider than `most`
 * becomes a box within `fit` m of the point (all of it must fit there: a new place never lies farther out).
 * `battle`: an enemy army is in sight, so the line is dealt afresh.
 */
export function standPlaces(c: Ctx, x: number, z: number, f: number, most = Infinity, fit = Infinity, battle = false): void {
  const box = lineSlots(c.squads, x, z, f) > most;
  if (box) boxSlots(c.squads, x, z, f, fit);
  let s = stands.get(c.b);
  let empty = 0;
  if (s !== undefined) for (const p of s.places) if (!c.army.squads.includes(p.squad)) empty++;
  if (battle || s === undefined || s.battle || s.serial !== c.b.serial || s.x !== x || s.z !== z || s.f !== f || empty > s.places.length * EMPTY) {
    s = { serial: c.b.serial, x, z, f, battle, places: c.squads.map((sq, i) => ({ squad: sq.id, x: slotX[i]!, z: slotZ[i]!, half: halfOf(sq), role: roleOf(sq) })) };
    stands.set(c.b, s);
    return;
  }
  for (let i = 0; i < c.squads.length; i++) {
    const sq = c.squads[i]!;
    let p = s.places.find((q) => q.squad === sq.id);
    if (p === undefined) {
      const role = roleOf(sq);
      p = s.places.find((q) => q.role === role && !c.army.squads.includes(q.squad));
      if (p !== undefined) p.squad = sq.id;
      else s.places.push((p = atEnd(s, sq, role, slotX[i]!, slotZ[i]!, fit)));
    }
    slotX[i] = p.x;
    slotZ[i] = p.z;
  }
}

/** A new place at the nearer end of the row the dealt place (dx, dz) lies in, or in a row behind when that end is out of `fit`. */
function atEnd(s: Stand, sq: Squad, role: string, dx: number, dz: number, fit: number): Place {
  const sf = Math.sin(s.f);
  const cf = Math.cos(s.f);
  const half = halfOf(sq);
  const depth = (dx - s.x) * sf + (dz - s.z) * cf;
  for (let back = depth; back > depth - 5 * ROW_BACK; back -= ROW_BACK) {
    let left = 0;
    let right = 0;
    let any = false;
    for (const p of s.places) {
      const lat = (p.x - s.x) * cf - (p.z - s.z) * sf;
      if (Math.abs((p.x - s.x) * sf + (p.z - s.z) * cf - back) > ROW) continue;
      left = any ? Math.min(left, lat - p.half) : lat - p.half;
      right = any ? Math.max(right, lat + p.half) : lat + p.half;
      any = true;
    }
    const lat = !any ? 0 : right <= -left ? right + half : left - half;
    if (Math.hypot(lat, back) <= fit) return { squad: sq.id, x: s.x + lat * cf + back * sf, z: s.z - lat * sf + back * cf, half, role };
  }
  return { squad: sq.id, x: dx, z: dz, half, role };
}
