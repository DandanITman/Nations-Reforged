// Distance and mixing rules for positional sound. Pure functions (unit tested).

/** Share of the camera height that counts as distance: the ear is up with the camera. */
const HEIGHT_AS_DISTANCE = 0.45;
/** Above this camera height (m) everything gets quieter, halving about every HEIGHT_FALL meters. */
const HEIGHT_QUIET_FROM = 70;
const HEIGHT_FALL = 110;
/** Air absorption: the low pass falls from 20 kHz with distance (m). */
const AIR_DIST = 320;
const AIR_MIN = 900;
const AIR_MAX = 20000;
/** Merged events never get louder than this many times the loudest single one. */
const MERGE_CAP = 2.5;

/** Effective listening distance to a sound (dx, dz) meters away on the ground, camera `height` m up. */
export function listenerDistance(dx: number, dz: number, height: number): number {
  const h = Math.max(0, height) * HEIGHT_AS_DISTANCE;
  return Math.sqrt(dx * dx + dz * dz + h * h);
}

/** Level at distance `d` for a sound whose reference distance is `ref`: flat near, inverse far. */
export function distanceGain(d: number, ref: number): number {
  const k = d / ref;
  return 1 / Math.sqrt(1 + k * k);
}

/** Overall level for a camera `height` m above the target: far views are quieter. */
export function heightGain(height: number): number {
  return 1 / (1 + Math.max(0, height - HEIGHT_QUIET_FROM) / HEIGHT_FALL);
}

/** Low pass cutoff (Hz) for a sound `d` meters away: far sounds lose their top end. */
export function airCutoff(d: number): number {
  return Math.min(AIR_MAX, Math.max(AIR_MIN, AIR_MAX * Math.exp(-d / AIR_DIST)));
}

/** Reverb send for distance `d`, scaled by the sound's own factor: far sounds are wetter. */
export function reverbSend(d: number, factor: number): number {
  return Math.min(0.7, 0.08 + d / 450) * factor;
}

/**
 * Level of `count` merged events whose levels' squares sum to `sumSq` (they add as power), capped
 * relative to the loudest one (`best`).
 */
export function mergedLevel(sumSq: number, best: number): number {
  return Math.min(Math.sqrt(sumSq), best * MERGE_CAP);
}

/** Stereo pan (-1 left to 1 right) of a sound at (dx, dz) from a listener looking along yaw `yaw`. */
export function panFor(dx: number, dz: number, yaw: number): number {
  // Screen right for a camera looking along (sin yaw, cos yaw) is (-cos yaw, sin yaw).
  const r = -dx * Math.cos(yaw) + dz * Math.sin(yaw);
  const d = Math.sqrt(dx * dx + dz * dz);
  return Math.max(-0.8, Math.min(0.8, r / (d + 12)));
}

/** Ambient work sounds (axes, picks, hammers) are close-up detail: they fade faster as the camera rises. */
const AMBIENT_FROM = 35;
const AMBIENT_FALL = 45;

/** Extra level factor for ambient work sounds heard from a camera `height` m above the target. */
export function ambientGain(height: number): number {
  return 1 / (1 + Math.max(0, height - AMBIENT_FROM) / AMBIENT_FALL);
}

/**
 * Reach of world sounds (play-test round 4): a sound placed in the world is heard only within this
 * ground distance (m) of the camera's ground focus point, so the far side of the map is silent. It
 * grows with the camera height (about two screen widths at the start zoom), capped well under a map
 * width (520 to 800 m). Alarms with a floor, such as the player's town bell, are heard anywhere.
 */
const REACH_BASE = 150;
const REACH_PER_HEIGHT = 1.3;
const REACH_MIN = 160;
const REACH_MAX = 340;
/** Share of the reach heard at the plain distance level; beyond it the level fades to nothing at the reach. */
const REACH_FADE_FROM = 0.55;

/** Ground distance (m) past which world sounds are silent, for a camera `height` m above its target. */
export function hearRange(height: number): number {
  const r = REACH_BASE + REACH_PER_HEIGHT * Math.max(0, height);
  return r < REACH_MIN ? REACH_MIN : r > REACH_MAX ? REACH_MAX : r;
}

/** Level factor for a world sound `ground` m from the focus point: 1 near, a smooth fade, 0 at `range` and past it. */
export function reachGain(ground: number, range: number): number {
  const from = range * REACH_FADE_FROM;
  if (!(ground > from)) return 1;
  if (ground >= range) return 0;
  const u = (ground - from) / (range - from);
  return 1 - u * u * (3 - 2 * u);
}
