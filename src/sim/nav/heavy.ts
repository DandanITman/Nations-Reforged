// Heavy movers for castle ditches (docs/TECH.md section 33.x, play-test round 3): mounted, wheeled and
// crewed squads (cavalry, generals, carts and wagons, rams, ladders, siege towers, guns) cannot cross a
// ditch and must use a causeway. Code that plans or steers a squad sets NavGrid.heavy from here, next
// to NavGrid.mover, and puts it back to false after.

import type { UnitTypeDef } from '../../data/units';

/** True when squads of this type cannot cross a ditch: on a horse, chariot or cart, or crewing a piece. */
export const isHeavy = (t: UnitTypeDef): boolean => t.mount !== 'none' || t.gun !== null;
