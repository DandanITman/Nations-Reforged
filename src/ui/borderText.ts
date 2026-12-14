// Play-test round 13 (Rise of Nations borders): the city panel's border line. A city's territory radius
// and where it comes from (sim/cities/borders.ts): the level, the ages, research and the Temple,
// University and Wonder that stand in it.

import { borderSources } from '../sim/cities/borders';
import type { City } from '../sim/types';
import type { World } from '../sim/World';

/** The border radius shown on the city panel, for example "95 m". */
export function borderValue(city: City): string {
  return `${Math.round(city.radius)} m`;
}

/** The sources of a city's border radius, for example "City level 1 70 m, Ages +5 m, Temple +20 m". */
export function borderSourcesText(world: World, city: City): string {
  const parts = borderSources(world, city);
  return parts.map((s, i) => (i === 0 ? `${s.label} ${s.m} m` : `${s.label} +${s.m} m`)).join(', ');
}

/** Tooltip sentence for a building that pushes its city's border (BuildingDef.borderBonus), or ''. */
export function borderHint(m: number | undefined): string {
  return m !== undefined && m > 0 ? ` Pushes its city's border out ${m} m once finished.` : '';
}
