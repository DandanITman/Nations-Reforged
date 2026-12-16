// Chariot rig (docs/TECH.md section 23.4, GDD 5.6 and 5.7): a two-wheeled car with its pole, yoke and
// driver as one rigid model with bones; the two horses are drawn apart (chariot horses on the horse
// rig). Model space: meters, y up, the chariot faces +z, the ground is y = 0 and the axle's middle is
// over the origin, so a chariot drawn at the fighter's (x, z) turns on the spot about its axle.
// Local +x is the chariot's left. No three.js here: posing runs per chariot per frame on plain arrays.

import { fromKits } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import type { V3 } from '../visuals/shapes';

export const CHB = {
  Car: 0,
  WheelL: 1,
  WheelR: 2,
  /** The driver standing on the car: body and legs, head, and each arm with its reins. */
  Driver: 3,
  Head: 4,
  ArmL: 5,
  ArmR: 6,
} as const;
export type CHB = (typeof CHB)[keyof typeof CHB];

export const CHARIOT_BONES = 7;

/** Size and layout of one nation's chariot. */
export interface ChariotDims {
  /** Wheel radius and half the track (hub to hub) (m). */
  wheelR: number;
  track: number;
  /** Spokes per wheel. */
  spokes: number;
  /** Floor height and its extent: front and back edge (z) and half width (m). */
  floorY: number;
  floorFront: number;
  floorBack: number;
  floorHalf: number;
  /** Rail height over the floor (m). */
  rail: number;
  /** Where the fighter stands (the squad's soldier) and where the driver stands, on the floor (x, z). */
  stand: readonly [number, number];
  driver: readonly [number, number];
  /** The horses: half their spacing (x) and their seat point (z), and the yoke's height and z. */
  horseX: number;
  horseZ: number;
  yokeY: number;
  yokeZ: number;
}

/**
 * Egypt: the light New Kingdom chariot, axle at the very back of a D-shaped car, wide track, six spokes.
 * Britons: a wicker-sided car over a central axle, iron tyres, eight spokes. Japan never fields
 * chariots; a lacquered car on the Egyptian frame stands in should one appear.
 */
export const CHARIOT_DIMS: Record<NationId, ChariotDims> = fromKits<ChariotDims>({
  // Rome never fields chariots: the British car stands in should one appear.
  get rome(): ChariotDims {
    return this.england;
  },
  egypt: {
    wheelR: 0.47,
    track: 0.8,
    spokes: 6,
    floorY: 0.56,
    floorFront: 0.56,
    floorBack: -0.06,
    floorHalf: 0.5,
    rail: 0.42,
    stand: [-0.22, 0.2],
    driver: [0.22, 0.24],
    horseX: 0.42,
    horseZ: 2.1,
    yokeY: 1.5,
    yokeZ: 2.52,
  },
  england: {
    wheelR: 0.45,
    track: 0.74,
    spokes: 8,
    floorY: 0.56,
    floorFront: 0.56,
    floorBack: -0.54,
    floorHalf: 0.46,
    rail: 0.36,
    stand: [-0.2, -0.16],
    driver: [0.2, 0.2],
    horseX: 0.42,
    horseZ: 2.2,
    yokeY: 1.5,
    yokeZ: 2.62,
  },
  japan: {
    wheelR: 0.47,
    track: 0.8,
    spokes: 8,
    floorY: 0.56,
    floorFront: 0.56,
    floorBack: -0.06,
    floorHalf: 0.5,
    rail: 0.42,
    stand: [-0.22, 0.2],
    driver: [0.22, 0.24],
    horseX: 0.42,
    horseZ: 2.1,
    yokeY: 1.5,
    yokeZ: 2.52,
  },
});

/** The driver's pelvis, neck and shoulder joints over his floor point (m). */
export const DRIVER_HIP = 0.92;
export const DRIVER_NECK = 1.4;
export const DRIVER_SHOULDER = 1.36;
export const DRIVER_SHOULDER_X = 0.19;

/** Rest joint of every bone (model space) for a chariot of `d`. */
export function chariotJoints(d: ChariotDims): V3[] {
  const j: V3[] = [];
  const [dx, dz] = d.driver;
  j[CHB.Car] = [0, d.wheelR, 0];
  j[CHB.WheelL] = [d.track, d.wheelR, 0];
  j[CHB.WheelR] = [-d.track, d.wheelR, 0];
  j[CHB.Driver] = [dx, d.floorY + DRIVER_HIP, dz];
  j[CHB.Head] = [dx, d.floorY + DRIVER_NECK, dz];
  j[CHB.ArmL] = [dx + DRIVER_SHOULDER_X, d.floorY + DRIVER_SHOULDER, dz];
  j[CHB.ArmR] = [dx - DRIVER_SHOULDER_X, d.floorY + DRIVER_SHOULDER, dz];
  return j;
}
