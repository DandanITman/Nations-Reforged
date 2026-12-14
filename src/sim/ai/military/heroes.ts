// The AI's hero (play-test round 4, sim/heroes): the war cry goes out as soon as it is ready while
// the hero, or at least HERO_CRY_SQUADS of its own squads within the cry's radius, are in a fight.
// Training the hero is the Strategist's (wantUnits). Like every AI action it is a command (heroAbility),
// so a replayed save does the same.

import { heroAbilityOf } from '../../../data/heroes';
import { heroAbilityProblem, isHero } from '../../heroes';
import type { Squad } from '../../types';
import type { Mil } from './ctx';

/** Own squads in a fight near the hero that call for the cry when he is not fighting himself. */
export const HERO_CRY_SQUADS = 2;

/** One think: cast each own hero's war cry when it is ready and the fight is on. */
export function useHeroes(m: Mil): void {
  const military = m.forces.military;
  for (let i = 0; i < military.length; i++) {
    const h = military[i]!;
    if (!isHero(h) || heroAbilityProblem(m.world, h) !== null) continue;
    if (!inFight(m, h)) continue;
    m.issue({ kind: 'heroAbility', player: m.me, squad: h.id });
  }
}

/** The hero fights, or enough own squads within the cry's radius do. */
function inFight(m: Mil, h: Squad): boolean {
  if (h.engaged || h.charging) return true;
  const def = heroAbilityOf(h.type.id);
  if (def === undefined) return false;
  const r2 = def.radius * def.radius;
  let n = 0;
  const military = m.forces.military;
  for (let i = 0; i < military.length; i++) {
    const s = military[i]!;
    if (s === h || !s.engaged) continue;
    const dx = s.anchor.x - h.anchor.x;
    const dz = s.anchor.z - h.anchor.z;
    if (dx * dx + dz * dz <= r2 && ++n >= HERO_CRY_SQUADS) return true;
  }
  return false;
}
