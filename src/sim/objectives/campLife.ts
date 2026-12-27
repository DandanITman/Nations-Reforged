// A quiet evening at the thieves' camp (thieves.ts): the men stand round their fire and one of them, with the
// banner, walks his rounds about the tents. At the first alarm they run to their ranks. The squad's anchor stays
// at its post all the while, so what they notice and how they fight is the same.

import type { Squad } from '../types';

/** The fire in the camp's own frame (the front is +z): render/objectives/kit.ts THIEF_FIRE. */
const FIRE = { x: -0.4, z: 0.4 };
/** How far from the fire men on foot and riders stand (m), and the arc they fill, clear of the tents and the cart. */
const FOOT_RING = 2.6;
const HORSE_RING = 5.8;
const ARC_FROM = -1.8;
const ARC_TO = 1.2;
/** The sentry's round (m) and his pace (m/s). */
const BEAT = 8.2;
const BEAT_PACE = 1.1;

interface Evening {
  x: number;
  z: number;
  sin: number;
  cos: number;
}
const calm = new WeakMap<Squad, Evening>();

/** The thieves of the camp at (x, z), open toward `facing`, are at ease, or on their guard (null). */
export function atEase(sq: Squad, camp: { x: number; z: number } | null, facing: number): void {
  if (camp === null) calm.delete(sq);
  else if (!calm.has(sq)) calm.set(sq, { x: camp.x, z: camp.z, sin: Math.sin(facing), cos: Math.cos(facing) });
}

/** Where man `i` stands at his ease, into `out` (x, z and the facing f), or false: he keeps his place in the ranks. */
export function campSpot(sq: Squad, i: number, now: number, out: { x: number; z: number; f: number }): boolean {
  const c = calm.get(sq);
  if (c === undefined || sq.engaged || sq.moving) return false;
  const men = sq.soldiers;
  let sentry = 0;
  while (sentry < i && !men[sentry]!.alive) sentry++;
  let x: number, z: number, f: number;
  if (i === sentry) {
    const a = (now * BEAT_PACE) / BEAT;
    x = BEAT * Math.sin(a);
    z = BEAT * Math.cos(a);
    f = a + Math.PI / 2;
  } else {
    const a = ARC_FROM + ((ARC_TO - ARC_FROM) * (i - 1)) / Math.max(1, men.length - 2);
    const r = sq.type.mount === 'none' ? FOOT_RING + 0.35 * (i % 2) : HORSE_RING;
    x = FIRE.x + r * Math.sin(a);
    z = FIRE.z + r * Math.cos(a);
    f = a + Math.PI;
  }
  out.x = c.x + x * c.cos + z * c.sin;
  out.z = c.z - x * c.sin + z * c.cos;
  out.f = f + Math.atan2(c.sin, c.cos);
  return true;
}
