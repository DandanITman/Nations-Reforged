// Shared numbers of map generation (docs/TECH.md sections 7 and 26.5).

/** Water surface height (y). Ground below this is water. */
export const WATER_LEVEL = 1.5;
/** Water up to this depth is wadeable (Shallow kind, nav speed 0.5). Deeper water is Deep. */
export const SHALLOW_MAX = 0.6;
/** Bridge deck width in meters. */
export const BRIDGE_WIDTH = 6;

/** Height grid spacing (m) and nav cell size (m). */
export const HEIGHT_RES = 4;
export const NAV_CELL = 2;

/** River channel depth below the water, and ford depth. */
export const RIVER_DEPTH = 2.4;
export const FORD_DEPTH = 0.35;
/** Bank top height above the water, and the width of the slope from water edge to bank top. */
export const BANK_RISE = 0.5;
export const BANK_W = 4;
/** Width over which hills ease down into a river valley (classic map). */
export const VALLEY_W = 85;

export const TAN25 = Math.tan((25 * Math.PI) / 180);
export const TAN28 = Math.tan((28 * Math.PI) / 180);
export const TAN35 = Math.tan((35 * Math.PI) / 180);
export const TWO_PI = Math.PI * 2;
