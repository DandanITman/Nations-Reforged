// What the music reads from the world (docs/TECH.md section 28.3): battle while the viewer's squads
// fight or their land is under attack, tension while enemy squads the viewer can see are near their
// land. Read a couple of times a second; no allocations.

import { hostile } from '../../sim/cities/sides';
import type { World } from '../../sim/World';
import type { Situation } from './theory';

/** Enemies this far outside a city's territory radius (m) still count as near the viewer's land. */
export const TENSION_MARGIN = 60;
/** An attack spot hit within this many seconds means the viewer's land is under attack. */
export const ATTACK_RECENT = 4;

/** Fill `out` with the viewer's situation now. */
export function readSituation(world: World, viewer: number, out: Situation): Situation {
  out.battle = false;
  out.tension = false;
  const squads = world.squads;
  for (let i = 0; i < squads.length; i++) {
    const sq = squads[i]!;
    if (sq.owner === viewer && sq.engaged && !sq.destroyed) {
      out.battle = true;
      break;
    }
  }
  if (!out.battle) {
    const spots = world.attackSpots;
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]!;
      if (s.owner === viewer && world.time - s.last <= ATTACK_RECENT) {
        out.battle = true;
        break;
      }
    }
  }
  const territory = world.territory;
  const cities = world.cities;
  for (let i = 0; i < squads.length && !out.tension; i++) {
    const sq = squads[i]!;
    if (sq.destroyed || sq.type.role !== 'military' || !hostile(world, viewer, sq.owner)) continue;
    if (!world.vision.squadVisible(viewer, sq)) continue;
    const x = sq.anchor.x;
    const z = sq.anchor.z;
    if (territory.ownerAt(x, z) === viewer) {
      out.tension = true;
      break;
    }
    for (let c = 0; c < cities.length; c++) {
      const city = cities[c]!;
      if (city.owner !== viewer || city.ruined) continue;
      const r = city.radius + TENSION_MARGIN;
      const dx = x - city.x;
      const dz = z - city.z;
      if (dx * dx + dz * dz <= r * r) {
        out.tension = true;
        break;
      }
    }
  }
  return out;
}
