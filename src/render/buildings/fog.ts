// Fog of war for buildings (docs/TECH.md 24.5 and 24.7): the viewer sees enemy buildings and wall
// pieces only once seen (world.vision.buildingSeen), and while their footprint is out of sight they stay
// drawn as last seen. Renderers cache the "in sight now" answer per building and re-check it only
// when the viewer's vision version moves.

import type { Vision } from '../../sim/vision';
import { hostile } from '../../sim/cities/sides';
import type { World } from '../../sim/World';

/** Footprint samples are at most this far apart (m), so long dams and walls are not missed. */
const SAMPLE = 8;

/**
 * True when `player` sees any part of a w by d footprint at (x, z) facing `rot` now: its centre or a
 * point on its rim (corners included).
 */
export function footprintVisible(v: Vision, player: number, x: number, z: number, rot: number, w: number, d: number): boolean {
  if (v.visible(player, x, z)) return true;
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const nx = Math.max(1, Math.ceil(w / SAMPLE));
  const nz = Math.max(1, Math.ceil(d / SAMPLE));
  for (let i = 0; i <= nx; i++) {
    for (let k = 0; k <= nz; k++) {
      if (i > 0 && i < nx && k > 0 && k < nz) continue;
      const lx = (i / nx - 0.5) * w * 0.98;
      const lz = (k / nz - 0.5) * d * 0.98;
      if (v.visible(player, x + lx * c + lz * s, z - lx * s + lz * c)) return true;
    }
  }
  return false;
}

/** Per owner: is the owner hostile to the viewer (its buildings are fogged)? Teams do not change in a match. */
export class HostileTable {
  private viewer = -2;
  private readonly table: Int8Array = new Int8Array(64);

  constructor(private readonly world: World) {}

  /** True when buildings of `owner` are under fog for `viewer` (-1: no viewer, nothing is fogged). */
  fogged(viewer: number, owner: number): boolean {
    if (viewer < 0) return false;
    if (viewer !== this.viewer) {
      this.viewer = viewer;
      this.table.fill(0);
    }
    if (owner < 0 || owner >= this.table.length) return hostile(this.world, viewer, owner);
    let v = this.table[owner]!;
    if (v === 0) {
      v = hostile(this.world, viewer, owner) ? 1 : 2;
      this.table[owner] = v;
    }
    return v === 1;
  }
}
