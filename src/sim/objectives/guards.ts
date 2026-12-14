// Neutral garrisons (docs/TECH.md section 26.2): city-state and pass fort squads stand guard at their
// posts in a defensive stance, fight what comes and walk back when a fight drew them too far away.

import type { World } from '../World';
import { recOf, type ObjState } from './state';
import { GUARD_LEASH } from './tuning';
import { dist2, walk } from './util';

/** Once a second: drop fallen guards and send strays back to their posts. */
export function thinkGuards(world: World, st: ObjState): void {
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const rec = recOf(world, st, objectives[i]!);
    const guards = rec.guards;
    if (guards.length === 0) continue;
    let n = 0;
    for (let k = 0; k < guards.length; k++) {
      const g = guards[k]!;
      const sq = world.getSquad(g.squad);
      // Fallen, or lent to a questing player: not ours to move (lent ones come back to their posts).
      if (sq === undefined || sq.destroyed) continue;
      guards[n++] = g;
      if (sq.owner !== st.neutral) continue;
      if (sq.engaged || sq.retreating || sq.order.kind === 'attack' || sq.path.length > 0) continue;
      if (dist2(sq, g.x, g.z) > GUARD_LEASH * GUARD_LEASH) walk(world, st, sq, g.x, g.z, g.facing);
    }
    guards.length = n;
  }
}
