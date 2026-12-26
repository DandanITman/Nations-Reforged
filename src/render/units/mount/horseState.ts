// Per-horse render state (docs/TECH.md section 15.8), keyed by the rider's soldier id. Render only:
// the sim never sees it. Posed by HorsePoser, drawn by MountRenderer.

import { hash01 } from '../../../core/rng';
import { HORSE_BONES, RIDER_HIP, SEAT_Y } from './horseRig';
import { M34 } from './mat34';

/** Per-horse render state, keyed by the rider's soldier id. The sim never sees it. */
export class HorseState {
  readonly id: number;
  /** Model-space bone matrices of the last pose. */
  readonly bones = new Float32Array(HORSE_BONES * M34);
  /**
   * Paint texels as the shader reads them: player rgb and variation, coat rgb, points rgb (linear).
   * Coat and points are chosen at creation; the player colour is set each frame.
   */
  readonly paint = new Float32Array(12);
  /** Renderer frame of the last update. */
  frame = -1;
  /** Index of the nation (coats and batch) this horse draws in. */
  nation = -1;
  /** A scout's horse in light tack (its own batch) rather than the nation's war tack. */
  light = false;
  /** Uses the Elephant Guard rig in the same 19-bone palette. */
  elephant = false;
  /** The Khmer start's work elephant: harness and mahout, no howdah. Its trunk (elephantHaul.ts): stretched into a tree, down at the ground, round a log. */
  work = false;
  pull = 0;
  reach = 0;
  hold = 0;
  /** An elephant of the Elephant Yard (buildings/ElephantYard.ts): how far it rears (0 to 1), and where each foot is, so none slides in a turn:
   * x, z, lift and turn of the four, in the body's own frame. Null: it walks straight on by its stride. */
  rear = 0;
  feet: Float32Array | null = null;

  // Per-horse variation: size and colour variation tone.
  readonly scale: number;
  readonly tone: number;

  // Root last frame.
  seen = false;
  x = 0;
  y = 0;
  z = 0;
  facing = 0;

  // Motion.
  stride = Number.NaN;
  /** Fraction of the gait cycle [0, 1). */
  phase = 0;
  /** Smoothed speed in model units per second (m/s over the horse's scale). */
  speed = 0;
  /** Smoothed share of moving versus standing (0 to 1). */
  move = 0;
  /** 1 forward, -1 backing up. */
  dir = 1;
  /** Smoothed turn rate (rad/s, positive turns left). */
  turn = 0;
  /** Ground slope under the horse: rise per meter sideways (+x) and forward (+z). */
  gx = 0;
  gz = 0;

  // Idle behaviour.
  clock = 0;
  rnd: number;
  readonly seedA: number;
  readonly seedB: number;
  breath = 0;
  look = 0;
  dipAt = -1;
  dipNext: number;
  dipW = 0;
  swishAt = -1;
  swishNext: number;
  swish = 0;
  /** Resting hind leg: +1 left, -1 right; its weight and the next swap time. */
  restSide: number;
  restW = 0;
  restNext: number;
  restSwap = false;

  // Tail springs: dock pitch and side angle, hair pitch and side, with velocities.
  tp = 0;
  tpv = 0;
  ts = 0;
  tsv = 0;
  hp = 0;
  hpv = 0;
  hs = 0;
  hsv = 0;

  /** A pawing front right hoof (0 to 1): the general's rally point (TECH 33.x). Set each frame by the caller. */
  paw = 0;

  // Seat this frame (model units).
  seatY = SEAT_Y + RIDER_HIP;
  pitch = 0;
  roll = 0;
  gallop = 0;

  // Death.
  dead = false;
  /** Seconds since death. */
  age = 0;
  /** Side the horse falls to: +1 its left (+x), -1 its right. */
  side = 1;
  /** Speed at death (m/s) and the fall duration (s). */
  v0 = 0;
  fallT = 1;
  /** Distance slid forward while falling (m, world). */
  slide = 0;
  /** True once the fall has finished and `bones` holds the final pose. */
  settled = false;
  /** Pose at the moment of death, blended out over the first frames of the fall. */
  last: Float32Array | null = null;

  constructor(id: number) {
    this.id = id;
    this.scale = 0.97 + 0.06 * hash01(id * 5 + 1);
    this.tone = hash01(id * 5 + 2);
    this.seedA = hash01(id * 5 + 3);
    this.seedB = hash01(id * 5 + 4);
    this.rnd = ((id * 2654435761) >>> 0) % 2147483647 || 1;
    this.dipNext = 3 + 10 * this.seedA;
    this.swishNext = 1 + 6 * this.seedB;
    this.restSide = this.seedA < 0.5 ? 1 : -1;
    this.restNext = 8 + 12 * this.seedB;
    this.phase = this.seedB;
    this.paint[3] = this.tone;
  }
}

/** Next pseudo-random float in [0, 1) from a horse's own generator (Park-Miller, stays a small int). */
export function rand(st: HorseState): number {
  st.rnd = (st.rnd * 48271) % 2147483647;
  return st.rnd / 2147483647;
}
