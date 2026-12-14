// Squad health bars (play-test round 13, Rise of Nations style): the colour of a bar by health share and
// the rule for when the 3D bar shows (selected squads only). Shared by the bars over squads and under strategic badges
// (render/HealthBars.ts) and the squad cards (SelectionPanel). Plain functions, no DOM, no three.js.
// Health comes from squadHealth() only (sim/combat/health.ts), never from the squad's own fields.

/** Bar colours: the HUD's good, warn and bad colours (styles.css --rw-good, --rw-warn, --rw-bad). */
export const HEALTH_GOOD = 0x5fca6a;
export const HEALTH_WARN = 0xe8c547;
export const HEALTH_BAD = 0xec5a4f;

/** Share at or above which a bar is pure green; at or below HEALTH_RED it is pure red; yellow at HEALTH_MID. */
const HEALTH_GREEN = 0.85;
const HEALTH_MID = 0.5;
const HEALTH_RED = 0.15;

function mixHex(a: number, b: number, t: number): number {
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Bar colour (sRGB hex) at health share 0 to 1: green when near full, yellow at half, red near empty. */
export function healthColor(share: number): number {
  const s = share > 1 ? 1 : share > 0 ? share : 0;
  if (s >= HEALTH_GREEN) return HEALTH_GOOD;
  if (s <= HEALTH_RED) return HEALTH_BAD;
  if (s >= HEALTH_MID) return mixHex(HEALTH_WARN, HEALTH_GOOD, (s - HEALTH_MID) / (HEALTH_GREEN - HEALTH_MID));
  return mixHex(HEALTH_BAD, HEALTH_WARN, (s - HEALTH_RED) / (HEALTH_MID - HEALTH_RED));
}

/** healthColor as a CSS colour, for HUD bars. */
export function healthCss(share: number): string {
  return '#' + healthColor(share).toString(16).padStart(6, '0');
}

/**
 * The 3D bar shows only while the squad is selected (user, round 13: no bars over a battle, click a squad
 * to see its health). A dead squad (share 0) never shows one.
 */
export function healthBarShown(share: number, selected: boolean): boolean {
  return selected && share > 0;
}

/** Tooltip line of a squad's health: "Health 34 / 40". Whole numbers, never more than the max. */
export function healthLine(hp: number, max: number): string {
  const m = Math.max(0, Math.round(max));
  const h = Math.min(m, Math.max(0, Math.ceil(hp)));
  return `Health ${h} / ${m}`;
}
