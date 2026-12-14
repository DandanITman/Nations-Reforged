// The guard animal button of an own Town Hall (play-test round 5, sim/guards): its icon, label and
// tooltip, by the owner's nation.

import { GUARDS, KENNELS } from '../data/guards';
import type { NationId } from '../data/nations';
import { getUnitType } from '../data/units';

export { GUARDS };

/** A paw print (16 by 16 view box). */
export const PAW_ICON =
  '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g fill="currentColor">' +
  '<ellipse cx="8" cy="10.6" rx="3.4" ry="2.9"/><ellipse cx="3.3" cy="6.6" rx="1.4" ry="1.8"/><ellipse cx="6.2" cy="3.9" rx="1.4" ry="1.8"/>' +
  '<ellipse cx="9.8" cy="3.9" rx="1.4" ry="1.8"/><ellipse cx="12.7" cy="6.6" rx="1.4" ry="1.8"/></g></svg>';

/** Button label: the nation's kennel name. */
export const guardLabel = (nation: NationId): string => KENNELS[nation].name;

/** Tooltip: what it gives and how the pack behaves. */
export function guardTitle(nation: NationId): string {
  const k = KENNELS[nation];
  const type = getUnitType(k.unit);
  return (
    `${k.name}: ${type.squadSize} ${type.name.toLowerCase()} guard this city, free. ${k.blurb} ` +
    `They stay inside or close to the walls and set on enemies there. A lost animal comes back every ${GUARDS.respawn} s. No population.`
  );
}
