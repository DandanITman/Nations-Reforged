// Cart rig (docs/TECH.md section 22.4): a two-wheeled cart pulled by a mule or an ox, as one rigid
// model with bones. Model space: meters, y up, the cart faces +z, the ground is y = 0 and the
// driver's seat is over the origin, so a driver drawn at the soldier's (x, z) sits on the bench.
// Local +x is the cart's left. No three.js here: posing runs per cart per frame on plain arrays.

import type { NationId } from '../../../data/nations';
import type { UnitTypeDef } from '../../../data/units';
import type { V3 } from '../visuals/shapes';

export const CB = {
  Cart: 0,
  WheelL: 1,
  WheelR: 2,
  Body: 3,
  Head: 4,
  Tail: 5,
  UpperFL: 6,
  LowerFL: 7,
  UpperFR: 8,
  LowerFR: 9,
  UpperHL: 10,
  LowerHL: 11,
  UpperHR: 12,
  LowerHR: 13,
} as const;
export type CB = (typeof CB)[keyof typeof CB];

export const CART_BONES = 14;

/** Wheel radius, half the track (hub to hub) and the axle's z (m). The bed balances on the axle. */
export const WHEEL_R = 0.55;
export const TRACK = 0.72;
export const AXLE_Z = -0.45;
/** Bed floor height and its z extent; the bench the driver sits on (top surface height, z). */
export const BED_Y = 0.74;
export const BED_BACK = -1.25;
export const BED_FRONT = 0.25;
export const BED_HALF = 0.55;
export const BENCH_Y = 0.91;
/** The driver's hip joint over the ground when seated (the seat height handed to the renderer). */
export const SEAT_HIP = 1.0;

/** A draft animal's leg pair: x offset, z from the barrel centre, joint height at the top of the leg, knee (or hock) height. */
export interface LegPair {
  x: number;
  z: number;
  top: number;
  knee: number;
}

/** A draft animal (mule or ox): placement, body, legs and its walk. */
export interface Draft {
  /** Barrel centre z in the cart frame, and its height standing. */
  az: number;
  bodyY: number;
  front: LegPair;
  hind: LegPair;
  /** Neck base and tail root (height, z from the barrel centre). */
  neck: readonly [number, number];
  tail: readonly [number, number];
  /** Walk: cycle length (m) = cycle0 + cycle1 x speed; stance share = duty0 - duty1 x speed. */
  cycle0: number;
  cycle1: number;
  duty0: number;
  duty1: number;
  /** Hoof lift at mid swing (m), front and hind; body bob (m) and head nod (rad) per step. */
  liftF: number;
  liftH: number;
  bob: number;
  nod: number;
  /** Barrel half height when lying on its side (m): a fallen animal rests its barrel on the ground. */
  lieY: number;
  /** The shafts' x at the animal's shoulders. */
  shaftX: number;
}

export const MULE: Draft = {
  az: 1.55,
  bodyY: 1.02,
  front: { x: 0.13, z: 0.44, top: 0.92, knee: 0.45 },
  hind: { x: 0.14, z: -0.46, top: 0.96, knee: 0.47 },
  neck: [1.08, 0.48],
  tail: [1.1, -0.64],
  cycle0: 0.88,
  cycle1: 0.26,
  duty0: 0.58,
  duty1: 0.035,
  liftF: 0.12,
  liftH: 0.1,
  bob: 0.014,
  nod: 0.07,
  lieY: 0.26,
  shaftX: 0.29,
};

export const OX: Draft = {
  az: 1.72,
  bodyY: 0.96,
  front: { x: 0.19, z: 0.56, top: 0.82, knee: 0.42 },
  hind: { x: 0.2, z: -0.6, top: 0.9, knee: 0.46 },
  neck: [1.0, 0.7],
  tail: [1.14, -0.82],
  cycle0: 0.8,
  cycle1: 0.25,
  duty0: 0.58,
  duty1: 0.035,
  liftF: 0.1,
  liftH: 0.09,
  bob: 0.012,
  nod: 0.05,
  lieY: 0.36,
  shaftX: 0.42,
};

/** A pack llama, ahead of the man who drives it on foot. */
export const LLAMA: Draft = {
  az: 1.3,
  bodyY: 0.95,
  front: { x: 0.11, z: 0.34, top: 0.82, knee: 0.42 },
  hind: { x: 0.12, z: -0.36, top: 0.86, knee: 0.45 },
  neck: [1.06, 0.4],
  tail: [1.1, -0.5],
  cycle0: 0.78,
  cycle1: 0.24,
  duty0: 0.58,
  duty1: 0.035,
  liftF: 0.11,
  liftH: 0.1,
  bob: 0.016,
  nod: 0.05,
  lieY: 0.24,
  shaftX: 0.2,
};

/** A bearer's back frame: no animal, the load rides where its barrel would be. */
export const BEARER: Draft = { ...LLAMA, az: -0.24, bodyY: 1.3, bob: 0.012, lieY: 0.26 };

/**
 * Goods without a cart (round 18): these nations had no wheels, so an Inca caravan is a llama and its driver,
 * a Mexica or Haudenosaunee one a bearer with a load on his back. All walk.
 */
export type PackKind = 'llama' | 'bearer';
const PACKS: Partial<Record<NationId, PackKind>> = { inca: 'llama', mexica: 'bearer', haudenosaunee: 'bearer' };
export const packOf = (type: Pick<UnitTypeDef, 'role' | 'nation'>): PackKind | undefined =>
  type.role === 'caravan' ? PACKS[type.nation] : undefined;

/** Legs in pose order: front left, front right, hind left, hind right. */
export const LEG_UPPER: readonly number[] = [CB.UpperFL, CB.UpperFR, CB.UpperHL, CB.UpperHR];
export const LEG_LOWER: readonly number[] = [CB.LowerFL, CB.LowerFR, CB.LowerHL, CB.LowerHR];
export const legSide = (leg: number): number => (leg % 2 === 0 ? 1 : -1);
export const legPair = (d: Draft, leg: number): LegPair => (leg < 2 ? d.front : d.hind);

/** Rest joint of every bone (model space) for a cart drawn by `d`. */
export function cartJoints(d: Draft): V3[] {
  const j: V3[] = [];
  j[CB.Cart] = [0, WHEEL_R, AXLE_Z];
  j[CB.WheelL] = [TRACK, WHEEL_R, AXLE_Z];
  j[CB.WheelR] = [-TRACK, WHEEL_R, AXLE_Z];
  j[CB.Body] = [0, d.bodyY, d.az];
  j[CB.Head] = [0, d.neck[0], d.az + d.neck[1]];
  j[CB.Tail] = [0, d.tail[0], d.az + d.tail[1]];
  for (let leg = 0; leg < 4; leg++) {
    const p = legPair(d, leg);
    const x = p.x * legSide(leg);
    j[LEG_UPPER[leg]!] = [x, p.top, d.az + p.z];
    j[LEG_LOWER[leg]!] = [x, p.knee, d.az + p.z];
  }
  return j;
}
