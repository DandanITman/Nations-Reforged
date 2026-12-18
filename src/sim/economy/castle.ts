// The one-night castle (docs/TECH.md section 23.2, GDD 8.9): a Japanese siege fort built in a forest
// stays hidden while it is a site (see concealedSite). The moment it is finished it shows itself, and
// the squads of the nearest enemy city within STANDALONE.revealRadius are worn out: fatigue at least
// STANDALONE.revealFatigue (`castleRevealed`). finishBuilding calls this; capture sweeps for any other way a hidden fort got done.

import { STANDALONE } from '../../data/forts';
import { hostile } from '../cities/sides';
import type { Building, City } from '../types';
import type { World } from '../World';
import { atPeace } from '../peace';

/** The non-ruined city hostile to `owner` nearest to (x, z), or undefined. */
function nearestEnemyCity(world: World, owner: number, x: number, z: number): City | undefined {
  let best: City | undefined;
  let bestD = Infinity;
  const cities = world.cities;
  for (let k = 0; k < cities.length; k++) {
    const c = cities[k]!;
    if (c.ruined || !hostile(world, owner, c.owner)) continue;
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** A hidden castle shows itself: the fatigue shock and `castleRevealed`. */
export function revealCastle(world: World, b: Building): void {
  if (!b.concealed) return;
  b.concealed = false;
  const city = atPeace(world) ? undefined : nearestEnemyCity(world, b.owner, b.x, b.z);
  if (city !== undefined) {
    const r2 = STANDALONE.revealRadius * STANDALONE.revealRadius;
    const squads = world.squads;
    for (let q = 0; q < squads.length; q++) {
      const sq = squads[q]!;
      if (sq.destroyed || sq.owner !== city.owner) continue;
      const dx = sq.anchor.x - b.x;
      const dz = sq.anchor.z - b.z;
      if (dx * dx + dz * dz > r2) continue;
      for (let i = 0; i < sq.soldiers.length; i++) {
        const so = sq.soldiers[i]!;
        if (so.alive) so.fatigue = Math.max(so.fatigue, STANDALONE.revealFatigue);
      }
    }
  }
  world.events.push({ kind: 'castleRevealed', building: b.id, owner: b.owner, city: city !== undefined ? city.id : -1 }, world.tick);
}

/** Finished siege forts that are still hidden show themselves now (a sweep for forts finished elsewhere). */
export function revealFinishedCastles(world: World): void {
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.concealed && b.state === 'done' && b.type === 'siege_fort') revealCastle(world, b);
  }
}
