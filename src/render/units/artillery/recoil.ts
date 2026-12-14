// Gun recoil curves (docs/TECH.md section 15.8): `e` is the time in seconds since the shot (negative
// before it). A sharp kick back of about 0.6 m in 0.08 s, then the crew runs the gun back into
// battery over 1.2 s; the carriage rocks nose up and the barrel jumps and settles.

/** Recoil distance (m), back along the gun. */
export const RECOIL_DIST = 0.6;
/** Kick time and run-back time (s). */
export const KICK_TIME = 0.08;
export const RETURN_TIME = 1.2;

/** How far the gun has rolled back (m). */
export function recoilKick(e: number): number {
  if (!(e >= 0)) return 0;
  if (e < KICK_TIME) {
    const q = 1 - e / KICK_TIME;
    return RECOIL_DIST * (1 - q * q);
  }
  const q = (e - KICK_TIME) / RETURN_TIME;
  if (q >= 1) return 0;
  return RECOIL_DIST * (1 - q * q * q * (q * (6 * q - 15) + 10));
}

/** Carriage rock (rad, nose up): snaps up in 0.03 s, settles in about half a second. */
export function recoilRock(e: number): number {
  if (!(e >= 0) || e > 1.5) return 0;
  return 0.07 * (e < 0.03 ? e / 0.03 : Math.exp(-(e - 0.03) / 0.15));
}

/** Barrel jump (rad, muzzle up): flips up, dips once and settles. */
export function recoilJump(e: number): number {
  if (!(e >= 0) || e > 1.5) return 0;
  if (e < 0.04) return (0.09 * e) / 0.04;
  const t = e - 0.04;
  return 0.09 * Math.exp(-t / 0.16) * Math.cos(t * 14);
}
