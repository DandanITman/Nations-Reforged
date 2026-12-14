// Render state of one crewed piece (field gun or siege engine), keyed by its squad id. Holds what
// the renderer carries between frames: interpolated position and ground slope, wheel angles, the
// limber blend, barrel elevation, the shot clock and reload cycle of the last shot, and the ram and
// ladder blends.

import { hash01 } from '../../../core/rng';

export class PieceState {
  readonly squad: number;
  readonly model: number;
  /** Paint texels: player rgb and variation, coat (a multiplier, dark for wrecks), points (unused). */
  readonly paint = new Float32Array(12);
  frame = -1;
  seen = false;
  x = 0;
  y = 0;
  z = 0;
  facing = 0;
  /** Ground slope along (gz) and across (gx) the piece. */
  gx = 0;
  gz = 0;
  wheelL = 0;
  wheelR = 0;
  /** 0 deployed (trail down, engine ready) to 1 limbered (moving). */
  limb = 1;
  /** Barrel or stock elevation relative to the carriage (rad, muzzle up). */
  elev = 0;
  /** Sim time of the last shot (or blow), or -1. */
  firedAt = -1;
  /**
   * Shot clock. The motion of the last shot (a swing, a snap, a kick) began at render time `at`
   * (`shot` false before the first). An engine whose shot leaves partway into its motion (a
   * trebuchet's release, a ram's strike) starts it early when the crew's clips tell when the shot is
   * due (`due`, sim time, or -1): `pre` is that motion under way at `preAt` before the sim confirms
   * it. `rel` is how far into the motion the shot leaves (0 when it was not foreseen).
   */
  shot = false;
  at = 0;
  pre = false;
  preAt = 0;
  due = -1;
  rel = 0;
  /** A foreseen shot that never came: the arm or log eases back from `blendFrom` since `blendAt`. */
  blendAt = -1e9;
  blendFrom = 0;
  /** Reload progress of that shot (0 just fired, 1 loaded), and whether the crew's reload was seen. */
  p = 1;
  reloadSeen = false;
  /** Ram: readiness to strike (0 hanging, 1 drawn back), the log's swing, where the blow began, and the swing that reaches the target. */
  ready = 0;
  log = 0;
  logFrom = 0;
  strike = 0;
  /** Ladder: raise blend (0 lying, 1 against the wall) and its lean (rad above horizontal). */
  raise = 0;
  lean = 0;
  wreck = false;
  age = 0;
  /** Side the wreck fell to (+1 left). */
  readonly side: number;

  constructor(squad: number, model: number, elev: number) {
    this.squad = squad;
    this.model = model;
    this.elev = elev;
    this.side = hash01(squad * 3 + 1) < 0.5 ? 1 : -1;
    this.paint[3] = hash01(squad * 3 + 2);
    this.paint[4] = 1;
    this.paint[5] = 1;
    this.paint[6] = 1;
  }

  /** Seconds into the motion of the last shot at render time `time`, or -1 before the first. */
  motion(time: number): number {
    if (this.pre) return time - this.preAt;
    return this.shot ? time - this.at : -1;
  }
}
