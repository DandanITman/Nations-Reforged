// Low poly horse (docs/GDD.md section 3): body, neck, head with ears, mane, tail, four legs with
// two segments and a hoof each. Authored in the rest pose (standing square) on the horse rig, in
// model space. Coat, points (mane, tail, lower legs) and player colour are painted per instance.
// Nation tack (and the light tack of scouts) lives in horseTack.ts.

import { nationKit, type NationId } from '../../../data/nations';
import { box, cone, unit, type V3 } from '../visuals/shapes';
import { CONTACT_F, CONTACT_H, FETLOCK_H, FETLOCK_Y, FRONT_X, FRONT_Z, HB, HIND_X, HORSE_JOINTS } from './horseRig';
import { addChariotTack, addLightTack, addTack } from './horseTack';
import { loft, ribbon, type Ring } from './loft';
import { buildRigid, RigidParts, type BuiltRigid } from './rigidBuild';
import { RigidPaint } from './rigidMaterial';

const HOOF = 0x2e2924;
const EYE = 0x120f0d;
const WHITE = 0xffffff;

const r = (y: number, z: number, w: number, h: number, x = 0): Ring => ({ c: [x, y, z], w, h });

/** Coat part (body colour per horse). `shade` darkens it (white = pure coat). */
function coat(p: RigidParts, bone: number, geo: ReturnType<typeof loft> | ReturnType<typeof loft>[], shade = WHITE): void {
  p.add(bone, RigidPaint.Coat, shade, geo);
}

/** Points part (mane, tail, lower legs per horse). */
function points(p: RigidParts, bone: number, geo: ReturnType<typeof loft> | ReturnType<typeof loft>[], shade = WHITE): void {
  p.add(bone, RigidPaint.Points, shade, geo);
}

/** The bare horse. `mane` is false under a neck cover. */
export function addHorse(p: RigidParts, mane = true): void {
  // Barrel from the rump to the chest: croup, loin, barrel, withers, shoulder, breast.
  coat(
    p,
    HB.Body,
    loft(
      [
        r(1.15, -0.97, 0.16, 0.2),
        r(1.14, -0.88, 0.4, 0.5),
        r(1.13, -0.66, 0.52, 0.58),
        r(1.1, -0.35, 0.52, 0.55),
        r(1.07, 0, 0.54, 0.55),
        r(1.1, 0.34, 0.5, 0.62),
        r(1.13, 0.6, 0.44, 0.58),
        r(1.1, 0.78, 0.32, 0.42),
        r(1.07, 0.87, 0.14, 0.18),
      ],
      { seg: 10, phase: 90 },
    ),
  );

  // Neck: deep at the base, thin at the throat, crest on top.
  coat(
    p,
    HB.Neck,
    loft([r(1.12, 0.48, 0.34, 0.56), r(1.3, 0.72, 0.28, 0.48), r(1.52, 0.86, 0.21, 0.36), r(1.72, 0.96, 0.16, 0.26)], { seg: 8, phase: 90 }),
  );
  // Mane along the crest, falling to the right, and the forelock.
  const maneSide = unit(-0.5, 0.65, -0.62);
  if (mane) {
    const crest: V3[] = [
      [0, 1.41, 0.47],
      [0, 1.5, 0.58],
      [0, 1.64, 0.73],
      [0, 1.8, 0.87],
      [0, 1.87, 0.94],
    ];
    p.add(HB.Neck, RigidPaint.Points, WHITE, ribbon(crest, [0.06, 0.13, 0.14, 0.12, 0.05], maneSide), { double: true });
    p.add(HB.Neck, RigidPaint.Points, WHITE, ribbon(crest.map((c): V3 => [c[0] - 0.02, c[1] - 0.01, c[2] + 0.01]), [0.05, 0.11, 0.12, 0.1, 0.04], unit(0.5, 0.65, -0.62)), { double: true });
  }

  // Head: jowl, cheek, nose and muzzle, pointing down and forward.
  coat(
    p,
    HB.Head,
    loft([r(1.78, 0.93, 0.15, 0.2), r(1.72, 1.04, 0.19, 0.28), r(1.6, 1.18, 0.17, 0.22), r(1.47, 1.31, 0.13, 0.16)], { seg: 8, phase: 90 }),
  );
  points(p, HB.Head, loft([r(1.47, 1.31, 0.13, 0.16), r(1.405, 1.38, 0.125, 0.15), r(1.37, 1.41, 0.08, 0.09)], { seg: 8, phase: 90 }), 0x8c8782);
  for (const s of [1, -1]) {
    coat(p, HB.Head, cone(0.034, 0.14, 4, [0.056 * s, 1.885, 0.975], [8, 0, -16 * s], [1, 1, 0.7]));
    p.fixed(HB.Head, EYE, box(0.02, 0.035, 0.05, [0.083 * s, 1.72, 1.1], [40, 0, 0]));
  }
  p.add(
    HB.Head,
    RigidPaint.Points,
    WHITE,
    ribbon(
      [
        [0, 1.89, 0.99],
        [0, 1.81, 1.11],
        [0, 1.73, 1.17],
      ],
      [0.05, 0.08, 0.03],
      [1, 0, 0],
    ),
    { double: true },
  );

  // Tail: dock, then the hair (its own bone, for secondary motion).
  coat(p, HB.Tail, loft([r(1.33, -0.9, 0.1, 0.1), r(1.26, -0.97, 0.09, 0.09), r(1.15, -1.03, 0.07, 0.07)], { seg: 6, caps: false }));
  points(p, HB.TailHair, loft([r(1.2, -1.01, 0.08, 0.09), r(1.0, -1.08, 0.15, 0.13), r(0.72, -1.125, 0.13, 0.1), r(0.5, -1.12, 0.03, 0.03)], { seg: 6 }));

  // Front legs: forearm (with the muscle cap that hides the elbow in the chest), cannon, hoof.
  // Tube ends hidden inside the next part stay open.
  for (const [s, fa, ca, ho] of [
    [1, HB.ForearmFL, HB.CannonFL, HB.HoofFL],
    [-1, HB.ForearmFR, HB.CannonFR, HB.HoofFR],
  ] as const) {
    const x = FRONT_X * s;
    const z = FRONT_Z;
    coat(p, fa, loft([r(1.02, z + 0.01, 0.15, 0.22, x), r(0.84, z + 0.01, 0.15, 0.21, x), r(0.68, z, 0.11, 0.13, x), r(0.51, z, 0.085, 0.1, x)], { seg: 6, caps: false }));
    points(p, ca, loft([r(0.53, z, 0.095, 0.11, x), r(0.43, z, 0.08, 0.09, x), r(0.24, z, 0.065, 0.075, x), r(0.195, z - 0.005, 0.085, 0.1, x)], { seg: 6 }));
    hoof(p, ho, x, FETLOCK_Y, z, CONTACT_F, 1);
  }

  // Hind legs: thigh, gaskin, cannon (with the point of the hock), hoof.
  for (const [s, th, ga, ca, ho] of [
    [1, HB.ThighHL, HB.GaskinHL, HB.CannonHL, HB.HoofHL],
    [-1, HB.ThighHR, HB.GaskinHR, HB.CannonHR, HB.HoofHR],
  ] as const) {
    const x = HIND_X * s;
    const xo = (HIND_X + 0.01) * s;
    coat(p, th, loft([r(1.14, -0.68, 0.22, 0.58, xo), r(0.99, -0.58, 0.22, 0.46, xo), r(0.86, -0.46, 0.16, 0.22, xo)], { seg: 6, caps: false }));
    coat(p, ga, loft([r(0.85, -0.44, 0.14, 0.2, x), r(0.68, -0.56, 0.11, 0.15, x), r(0.55, -0.67, 0.09, 0.12, x)], { seg: 6, caps: false }));
    points(p, ca, loft([r(0.56, -0.705, 0.09, 0.12, x), r(0.25, -0.665, 0.065, 0.075, x), r(0.195, -0.66, 0.085, 0.1, x)], { seg: 6 }));
    points(p, ca, box(0.06, 0.09, 0.08, [x, 0.585, -0.765], [20, 0, 0]));
    hoof(p, ho, x, FETLOCK_H[0], FETLOCK_H[1], CONTACT_H, 0.94);
  }
}

/** Pastern and hoof below a fetlock at (y, z); the hoof's sole centre is at `contact`. */
function hoof(p: RigidParts, bone: number, x: number, y: number, z: number, contact: number, k: number): void {
  points(p, bone, loft([r(y + 0.01, z - 0.004, 0.08 * k, 0.095 * k, x), r(0.085, contact - 0.008, 0.08 * k, 0.08 * k, x)], { seg: 6, caps: false }));
  p.fixed(bone, HOOF, loft([r(0.086, contact - 0.006, 0.1 * k, 0.11 * k, x), r(0, contact, 0.136 * k, 0.152 * k, x)], { seg: 6, side: [1, 0, 0] }), { shine: 0.3 });
}

export type HorseVariant = NationId;

/**
 * Bare horse plus the tack of `nation`, merged into one geometry. `light`: the plain tack of a
 * scout's horse instead of the nation's war tack.
 */
export function buildHorse(faction: HorseVariant, light = false): BuiltRigid {
  const nation = nationKit(faction);
  const p = new RigidParts();
  addHorse(p, light || nation !== 'england');
  if (light) addLightTack(p, nation);
  else addTack(p, nation, faction);
  return buildRigid(p.list, HORSE_JOINTS);
}

/** A chariot horse of `nation`: the bare horse in chariot harness (yoke saddle, breast band, plumes). */
export function buildChariotHorse(nation: HorseVariant): BuiltRigid {
  const p = new RigidParts();
  addHorse(p, true);
  addChariotTack(p, nationKit(nation));
  return buildRigid(p.list, HORSE_JOINTS);
}

/** Rest joints, re-exported for tests and previews. */
export const HORSE_REST: readonly V3[] = HORSE_JOINTS;
