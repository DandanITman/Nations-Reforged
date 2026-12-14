// Horse rig (docs/TECH.md sections 11 and 15.8): bones, rest joints and leg dimensions. Model space:
// meters, y up, the horse faces +z, the ground is y = 0 and the saddle seat sits over the origin, so
// a rider placed at the horse's (x, z) sits in the saddle. Local +x is the horse's anatomical left.
// No three.js here: posing runs per horse per frame on plain arrays.

import type { V3 } from '../visuals/shapes';

export const HB = {
  Body: 0,
  Neck: 1,
  Head: 2,
  Tail: 3,
  TailHair: 4,
  ForearmFL: 5,
  CannonFL: 6,
  HoofFL: 7,
  ForearmFR: 8,
  CannonFR: 9,
  HoofFR: 10,
  ThighHL: 11,
  GaskinHL: 12,
  CannonHL: 13,
  HoofHL: 14,
  ThighHR: 15,
  GaskinHR: 16,
  CannonHR: 17,
  HoofHR: 18,
} as const;
export type HB = (typeof HB)[keyof typeof HB];

export const HORSE_BONES = 19;

/** Saddle seat surface height over the ground, standing (m). The body bone pivots here. */
export const SEAT_Y = 1.41;
/** A seated rider's hip joint above the seat surface (m). */
export const RIDER_HIP = 0.09;

/** Front legs: x offset, the pendulum pivot (withers height, above the standing fetlock) and joints. */
export const FRONT_X = 0.15;
export const FRONT_PIVOT_Y = 1.4;
export const FRONT_Z = 0.42;
export const ELBOW_Y = 0.85;
export const KNEE_Y = 0.47;
export const FETLOCK_Y = 0.19;
/** Forearm (elbow to knee) and front cannon (knee to fetlock) lengths. */
export const FOREARM = ELBOW_Y - KNEE_Y;
export const CANNON_F = KNEE_Y - FETLOCK_Y;

/** Hind legs: x offset and the standing joints (y, z) from the hip down to the fetlock. */
export const HIND_X = 0.16;
export const HIP: readonly [number, number] = [1.2, -0.58];
export const STIFLE: readonly [number, number] = [0.82, -0.4];
export const HOCK: readonly [number, number] = [0.52, -0.7];
export const FETLOCK_H: readonly [number, number] = [FETLOCK_Y, -0.66];

const len2 = (a: readonly [number, number], b: readonly [number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Hanging angle of the segment a to b: 0 straight down, positive with the lower end forward (+z). */
export const hang = (a: readonly [number, number], b: readonly [number, number]): number => Math.atan2(b[1] - a[1], a[0] - b[0]);

export const FEMUR = len2(HIP, STIFLE);
export const TIBIA = len2(STIFLE, HOCK);
export const CANNON_H = len2(HOCK, FETLOCK_H);
/** Rest hanging angles of the hind femur, tibia and cannon. */
export const FEMUR_REST = hang(HIP, STIFLE);
export const TIBIA_REST = hang(STIFLE, HOCK);
export const CANNON_H_REST = hang(HOCK, FETLOCK_H);

/** Hoof: the fetlock over the ground contact (centre under the hoof), toe and heel ahead and behind it. */
export const PASTERN_DY = FETLOCK_Y;
export const PASTERN_DZ = -0.065;
export const TOE_DZ = 0.07;
export const HEEL_DZ = -0.06;

/** Standing ground contact z of the front and hind hooves. */
export const CONTACT_F = FRONT_Z - PASTERN_DZ;
export const CONTACT_H = FETLOCK_H[1] - PASTERN_DZ;

/** Rest joint of every bone (model space). */
export const HORSE_JOINTS: readonly V3[] = (() => {
  const j: V3[] = [];
  j[HB.Body] = [0, SEAT_Y, 0];
  j[HB.Neck] = [0, 1.22, 0.62];
  j[HB.Head] = [0, 1.76, 0.98];
  j[HB.Tail] = [0, 1.3, -0.92];
  j[HB.TailHair] = [0, 1.15, -1.03];
  for (const [side, fa, ca, ho] of [
    [1, HB.ForearmFL, HB.CannonFL, HB.HoofFL],
    [-1, HB.ForearmFR, HB.CannonFR, HB.HoofFR],
  ] as const) {
    const x = FRONT_X * side;
    j[fa] = [x, ELBOW_Y, FRONT_Z];
    j[ca] = [x, KNEE_Y, FRONT_Z];
    j[ho] = [x, FETLOCK_Y, FRONT_Z];
  }
  for (const [side, th, ga, ca, ho] of [
    [1, HB.ThighHL, HB.GaskinHL, HB.CannonHL, HB.HoofHL],
    [-1, HB.ThighHR, HB.GaskinHR, HB.CannonHR, HB.HoofHR],
  ] as const) {
    const x = HIND_X * side;
    j[th] = [x, HIP[0], HIP[1]];
    j[ga] = [x, STIFLE[0], STIFLE[1]];
    j[ca] = [x, HOCK[0], HOCK[1]];
    j[ho] = [x, FETLOCK_H[0], FETLOCK_H[1]];
  }
  return j;
})();

/** Legs in pose order: front left, front right, hind left, hind right. */
export const LEG_COUNT = 4;
export const isFront = (leg: number): boolean => leg < 2;
/** Side of a leg: +1 left (+x), -1 right. */
export const legSide = (leg: number): number => (leg % 2 === 0 ? 1 : -1);
