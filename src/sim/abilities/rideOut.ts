// Riding out of a fight (Wheel Away, Feigned Retreat, the far side of a Stampede): the squad leaves its
// duels and rides `distance` m along (ux, uz), first through a side step so the block wheels round in an
// arc instead of turning about on the spot (`side` 0: straight on).

import { releaseCombat } from '../combat';
import type { Squad, SquadOrder } from '../types';
import { moveSquadTo } from '../units/orders';
import type { World } from '../World';

const tmp = { x: 0, z: 0 };

/** Unit vector from squad `t` (undefined: the way `sq` faces) to `sq`, into `out`. */
export function awayFrom(sq: Squad, t: Squad | undefined, out: { x: number; z: number }): void {
  out.x = -Math.sin(sq.facing);
  out.z = -Math.cos(sq.facing);
  if (t === undefined || t.destroyed) return;
  const dx = sq.anchor.x - t.anchor.x;
  const dz = sq.anchor.z - t.anchor.z;
  const d = Math.hypot(dx, dz);
  if (d <= 1e-3) return;
  out.x = dx / d;
  out.z = dz / d;
}

/** Ride out, facing `facing` at the end. Returns the move order it rides on, or null when there is no way. */
export function rideOut(world: World, sq: Squad, ux: number, uz: number, distance: number, side: number, facing: number): SquadOrder | null {
  releaseCombat(world, [sq], true);
  const nav = world.map.nav;
  nav.mover = sq.owner;
  const found = nav.nearestWalkableInto(sq.anchor.x + ux * distance, sq.anchor.z + uz * distance, 20, tmp);
  nav.mover = -1;
  if (!found || !moveSquadTo(nav, sq, tmp, facing, sq.files, null)) return null;
  const a = sq.anchor;
  const first = sq.path[0];
  if (first === undefined || side === 0) return sq.order;
  nav.mover = sq.owner;
  // To the riders' right, or left when that is blocked.
  for (let s = 1; s >= -1; s -= 2) {
    const sx = a.x + uz * s * side + ux * side * 0.6;
    const sz = a.z - ux * s * side + uz * side * 0.6;
    if (nav.lineWalkableXZ(a.x, a.z, sx, sz) && nav.lineWalkableXZ(sx, sz, first.x, first.z)) {
      sq.path.unshift({ x: sx, z: sz });
      break;
    }
  }
  nav.mover = -1;
  return sq.order;
}
