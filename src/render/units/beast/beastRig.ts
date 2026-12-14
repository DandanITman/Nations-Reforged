// Guard animal rig (play-test round 5): bones, rest joints and the body plan of each species. Model
// space: meters, y up, the animal faces +z, the ground is y = 0 and the body bone sits over the
// origin. Local +x is the animal's anatomical left. No three.js here: posing runs per animal per frame.

import type { BeastVisual } from '../../../data/units';
import type { V3 } from '../visuals/shapes';

export const BB = {
  Body: 0,
  Head: 1,
  Jaw: 2,
  Tail: 3,
  UpperFL: 4,
  LowerFL: 5,
  UpperFR: 6,
  LowerFR: 7,
  UpperHL: 8,
  LowerHL: 9,
  UpperHR: 10,
  LowerHR: 11,
} as const;

export const BEAST_BONES = 12;

/** Legs in pose order: front left, front right, hind left, hind right. Upper bone of leg i is 4 + 2i. */
export const LEGS = 4;

/** The body plan of one species (m). */
export interface BeastSpec {
  /** Spine height at the body joint, chest depth and body width. */
  bodyY: number;
  chest: number;
  width: number;
  /** Shoulder and hip z, the rump's back end and the chest's front. */
  frontZ: number;
  hindZ: number;
  rumpZ: number;
  chestZ: number;
  /** Front knee (wrist) and hind hock heights; leg spacing from the middle and leg thickness at the top. */
  kneeY: number;
  hockY: number;
  legX: number;
  legW: number;
  /** Neck base (the head bone's joint) and the skull's centre and size. */
  neckY: number;
  neckZ: number;
  headY: number;
  headZ: number;
  skullW: number;
  skullH: number;
  skullL: number;
  muzzleL: number;
  muzzleW: number;
  muzzleH: number;
  /** Gait cycle lengths (m per stride) walking and at a full run. */
  walkCycle: number;
  runCycle: number;
  /** Culling radius (m), shadow included. */
  radius: number;
}

export const SPECS: Record<BeastVisual, BeastSpec> = {
  // An English war mastiff: heavy, deep-chested, broad head and short muzzle.
  en_mastiff: {
    bodyY: 0.56,
    chest: 0.38,
    width: 0.34,
    frontZ: 0.3,
    hindZ: -0.32,
    rumpZ: -0.47,
    chestZ: 0.44,
    kneeY: 0.22,
    hockY: 0.25,
    legX: 0.12,
    legW: 0.12,
    neckY: 0.62,
    neckZ: 0.38,
    headY: 0.76,
    headZ: 0.6,
    skullW: 0.25,
    skullH: 0.21,
    skullL: 0.2,
    muzzleL: 0.12,
    muzzleW: 0.17,
    muzzleH: 0.13,
    walkCycle: 0.95,
    runCycle: 1.7,
    radius: 1.6,
  },
  // A war lion: long, low-waisted, big-pawed, with a full mane.
  eg_lion: {
    bodyY: 0.8,
    chest: 0.5,
    width: 0.44,
    frontZ: 0.55,
    hindZ: -0.58,
    rumpZ: -0.84,
    chestZ: 0.76,
    kneeY: 0.3,
    hockY: 0.36,
    legX: 0.17,
    legW: 0.21,
    neckY: 0.88,
    neckZ: 0.68,
    headY: 1.02,
    headZ: 0.98,
    skullW: 0.36,
    skullH: 0.32,
    skullL: 0.3,
    muzzleL: 0.17,
    muzzleW: 0.23,
    muzzleH: 0.18,
    walkCycle: 1.5,
    runCycle: 2.6,
    radius: 2.4,
  },
  // A Matagi hound (Akita type): lean, prick ears, tail curled over the back.
  jp_hound: {
    bodyY: 0.5,
    chest: 0.3,
    width: 0.26,
    frontZ: 0.28,
    hindZ: -0.3,
    rumpZ: -0.42,
    chestZ: 0.4,
    kneeY: 0.21,
    hockY: 0.23,
    legX: 0.1,
    legW: 0.09,
    neckY: 0.56,
    neckZ: 0.35,
    headY: 0.71,
    headZ: 0.54,
    skullW: 0.19,
    skullH: 0.16,
    skullL: 0.17,
    muzzleL: 0.14,
    muzzleW: 0.11,
    muzzleH: 0.09,
    walkCycle: 0.9,
    runCycle: 1.6,
    radius: 1.5,
  },
};

/** Rest joint of every bone (model space) for a species. */
export function beastJoints(s: BeastSpec): V3[] {
  const j: V3[] = [];
  j[BB.Body] = [0, s.bodyY, 0];
  j[BB.Head] = [0, s.neckY, s.neckZ];
  j[BB.Jaw] = [0, s.headY - s.skullH * 0.35, s.headZ + s.skullL * 0.15];
  j[BB.Tail] = [0, s.bodyY + 0.05, s.rumpZ + 0.03];
  for (const [side, up, lo] of [
    [1, BB.UpperFL, BB.LowerFL],
    [-1, BB.UpperFR, BB.LowerFR],
  ] as const) {
    j[up] = [s.legX * side, s.bodyY - 0.02, s.frontZ];
    j[lo] = [s.legX * side, s.kneeY, s.frontZ];
  }
  for (const [side, up, lo] of [
    [1, BB.UpperHL, BB.LowerHL],
    [-1, BB.UpperHR, BB.LowerHR],
  ] as const) {
    j[up] = [s.legX * side, s.bodyY, s.hindZ];
    j[lo] = [s.legX * side, s.hockY, s.hindZ + 0.05];
  }
  return j;
}
