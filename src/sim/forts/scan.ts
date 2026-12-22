// Cheap squad bounds for traps and watch towers: each squad's living centroid and radius, worked out
// at most once per tick and only when something looks. No allocation after warm-up.

import { hostile } from '../cities/sides';
import type { World } from '../World';
import { fortsOf, type FortState } from './state';

/** Bounds of world.squads[q] in st.bx, st.bz, st.br (br < 0 when nobody is alive), fresh for this tick. */
export function squadBounds(world: World): FortState {
  const st = fortsOf(world);
  if (st.boundsTick === world.tick) return st;
  st.boundsTick = world.tick;
  const squads = world.squads;
  if (st.bx.length < squads.length) {
    const n = Math.max(squads.length, st.bx.length * 2);
    st.bx = new Float64Array(n);
    st.bz = new Float64Array(n);
    st.br = new Float64Array(n);
  }
  for (let q = 0; q < squads.length; q++) {
    const sq = squads[q]!;
    const soldiers = sq.soldiers;
    let n = 0;
    let sx = 0;
    let sz = 0;
    if (!sq.destroyed) {
      for (let i = 0; i < soldiers.length; i++) {
        const so = soldiers[i]!;
        if (!so.alive) continue;
        n++;
        sx += so.pos.x;
        sz += so.pos.z;
      }
    }
    if (n === 0) {
      st.br[q] = -1;
      continue;
    }
    const cx = sx / n;
    const cz = sz / n;
    let r2 = 0;
    for (let i = 0; i < soldiers.length; i++) {
      const so = soldiers[i]!;
      if (!so.alive) continue;
      const dx = so.pos.x - cx;
      const dz = so.pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 > r2) r2 = d2;
    }
    st.bx[q] = cx;
    st.bz[q] = cz;
    st.br[q] = Math.sqrt(r2) + 0.5;
  }
  return st;
}

/** Bit mask of the players hostile to each player (index = player id), cached per world. */
const masks = new WeakMap<World, Int32Array>();

export function hostileMasks(world: World): Int32Array {
  let m = masks.get(world);
  if (m === undefined) {
    const n = world.playerStates.length;
    m = new Int32Array(Math.max(1, n));
    for (let a = 0; a < n; a++) for (let b = 0; b < n && b < 31; b++) if (hostile(world, a, b)) m[a] = m[a]! | (1 << b);
    masks.set(world, m);
  }
  return m;
}
