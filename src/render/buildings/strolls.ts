// People who walk a fixed round on their own business: out of a door, along a passage, a stop to do something, and
// in at another door. Render only: a pure function of time, so nothing is stored, saved or path-searched. Someone
// inside a door is not drawn (they turn the corner there), so nobody pops up in the open.

import type { NationId } from '../../data/nations';
import type { TownRole, Townspeople } from './townspeople';

/** A point of a round, in world metres. */
export interface StrollPoint {
  x: number;
  y: number;
  z: number;
  /** Seconds they stop here (0: walk on). */
  wait?: number;
  /** What they do while they wait, and which way they turn for it (radians; default: the way they came). */
  role?: TownRole;
  face?: number;
  /** Indoors: not drawn while they wait here. */
  inside?: true;
}

/** Length of a leg (m). A climb steeper than 45 degrees takes its height: nobody races up temple steps. */
export function legOf(a: StrollPoint, b: StrollPoint): number {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const up = Math.abs(b.y - a.y);
  return up > d ? Math.hypot(d, up) : d;
}

/** What they carry from point `leg` to the next one. */
export type StrollLoad = (leg: number) => TownRole;

/** Seconds a round of `points` takes at `pace` m/s, back to the first point. */
export function strollTime(points: readonly StrollPoint[], pace: number): number {
  let t = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    t += (a.wait ?? 0) + legOf(a, b) / pace;
  }
  return t;
}

/** Seconds of turning on the spot, and of starting and stopping. */
const TURN = 0.45;

/**
 * Draw one walker on the closed round `points` at sim time `now`. Several people on one round: give each its
 * own `offset` in seconds. Returns false when they are indoors now (nothing drawn).
 */
export function stroll(people: Townspeople, points: readonly StrollPoint[], now: number, offset: number, pace: number,
                       nation: NationId, color: number, seed: number, load: StrollLoad, distanceSq = 0): boolean {
  const total = strollTime(points, pace);
  if (points.length < 2 || !(total > 0)) return false;
  let t = (((now + offset) % total) + total) % total;
  let walked = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const wait = a.wait ?? 0;
    const length = legOf(a, b);
    const out = length > 0.01 ? Math.atan2(b.x - a.x, b.z - a.z) : 0;
    if (t < wait) {
      if (a.inside) return false;
      const p = points[(i + points.length - 1) % points.length]!;
      const came = Math.atan2(a.x - p.x, a.z - p.z);
      const face = a.face ?? came;
      // Turn to the work, do it, then turn to the way out.
      const f = t < TURN ? turn(came, face, t / TURN) : t > wait - TURN ? turn(face, out, 1 - (wait - t) / TURN) : face;
      people.add(a.x, a.y, a.z, f, nation, color, seed, a.role ?? 'walker', walked, 0, distanceSq);
      return true;
    }
    t -= wait;
    const time = length / pace;
    if (t < time) {
      const k = t / time;
      const step = Math.min(1, t / TURN + (wait > 0 ? 0 : 1), (time - t) / TURN + ((b.wait ?? 0) > 0 ? 0 : 1));
      people.add(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, out, nation, color, seed,
        load(i), walked + length * k, Math.max(0.15, step), distanceSq);
      return true;
    }
    t -= time;
    walked += length;
  }
  return false;
}

function turn(from: number, to: number, k: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + d * Math.min(1, Math.max(0, k));
}
