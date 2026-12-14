// Objective owner changes (docs/TECH.md section 26.2): `objectiveCaptured` for the new holder and
// `objectiveLost` for the old one (an alert, GDD 11). The neutral side gets no alerts.

import type { Objective } from '../types';
import type { World } from '../World';
import type { ObjState } from './state';

/** Report that `o` went from `from` to `to` (either may be -1: nobody). The caller set o.owner. */
export function pushOwnerChange(world: World, st: ObjState, o: Objective, from: number, to: number): void {
  if (from === to) return;
  if (to >= 0) world.events.push({ kind: 'objectiveCaptured', objective: o.id, owner: to, from, x: o.x, z: o.z }, world.tick);
  if (from >= 0 && from !== st.neutral) {
    world.events.push({ kind: 'objectiveLost', objective: o.id, owner: from, by: to, x: o.x, z: o.z }, world.tick);
  }
}
