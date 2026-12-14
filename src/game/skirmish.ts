// Skirmish start (GDD 13, docs/TECH.md section 22.3): every player gets a capital Town Hall at their
// start area, a few citizens and a scout. `?battle=1` keeps the milestone 2 battle sandbox instead.
// The neutral side gets no start (sim/objectives places its city-states and forts).

import { setupSkirmishPlayer } from '../sim/economy';
import type { World } from '../sim/World';

export function setupSkirmish(world: World): void {
  for (const p of world.players) if (p.neutral !== true) setupSkirmishPlayer(world, p.id);
}
