// Elephant Guard. The 19 joints fit the existing instanced mount palette. Each leg
// has its own foot, the two trunk joints and the ears inherit the head's motion.
import { ball, box, cone, cyl, rod, slab, taper, type V3 } from '../visuals/shapes';
import { loft, type Ring } from './loft';
import { buildRigid, RigidParts, type BuiltRigid } from './rigidBuild';
import { RigidPaint } from './rigidMaterial';

export const ELEPHANT_SEAT = 3.4;
/** The mahout of the work elephant sits on its neck: seat height, and metres before the middle. */
export const MAHOUT_SEAT = 2.74;
export const MAHOUT_AHEAD = 0.86;
export const ELEPHANT_JOINTS: readonly V3[] = [
  [0, 1.85, 0], [0, 2.05, 1.02],
  [0.42, 2.3, 1.41], [-0.42, 2.3, 1.41],
  [0, 2.09, 1.76], [0, 1.18, 1.98], [0, 2.15, -1.22],
  ...[0.83, -0.83].flatMap(z => [0.45, -0.45].flatMap(x =>
    [1.55, 0.79, 0.22].map((y): V3 => [x, y, z]))),
];

const skin = 0x777884, dark = 0x595965, gold = 0xf5b848, wine = 0x622839, rope = 0xd8b06a;
const metal = { shine: 0.52 };
const r = (y: number, z: number, w: number, h: number, x = 0): Ring => ({ c: [x, y, z], w, h });

function head(p: RigidParts, plain: boolean): void {
  p.fixed(1, skin, loft([
    r(2.03, 0.82, 0.86, 1.01), r(2.08, 1.13, 1.24, 1.25),
    r(2.14, 1.49, 1.12, 1.25), r(2.14, 1.76, 0.84, 1.01), r(2.12, 1.91, 0.55, 0.63),
  ], { seg: 10, phase: 90 }));
  for (const s of [1, -1]) {
    const ear = s === 1 ? 2 : 3;
    const fan = [[-0.38, 0.42], [0, 0.57], [0.32, 0.44], [0.42, 0.19],
      [0.32, -0.22], [-0.04, -0.57], [-0.32, -0.4]] as const;
    const rot: V3 = [0, 48 * s, 0];
    // Mirrored ears. The inset folds follow the outward-facing cheek.
    p.fixed(ear, dark, slab(fan, 0.13, [0.76 * s, 2.04, 1.11], rot, [s, 1, s]));
    p.fixed(ear, 0x987a7a, slab(fan, 0.03, [0.82 * s, 2.06, 1.16], rot, [0.76 * s, 0.76, s]));
    p.fixed(1, skin, ball(0.31, [0.23 * s, 2.48, 1.49], [1, 1.15, 1.13], 7, 4));
    p.fixed(1, 0x201b24, ball(0.066, [0.422 * s, 2.19, 1.762], [1, 0.85, 1], 6, 3));
    p.fixed(1, dark, rod([0.49 * s, 2.23, 1.68], [0.367 * s, 2.28, 1.84], 0.044, 5));
    p.fixed(1, 0xf3e3bd, loft([
      r(1.83, 1.55, 0.2, 0.2, 0.3 * s), r(1.65, 1.88, 0.175, 0.175, 0.36 * s),
      r(1.59, 2.19, 0.13, 0.13, 0.41 * s), r(1.65, 2.45, 0.08, 0.08, 0.44 * s),
      r(1.83, 2.69, 0, 0, 0.45 * s),
    ], { seg: 6 }));
    p.fixed(1, gold, rod([0.33 * s, 1.73, 1.75], [0.36 * s, 1.67, 1.86], 0.11, 7), metal);
  }
  p.fixed(4, skin, loft([
    r(2.27, 1.74, 0.51, 0.52), r(2, 1.9, 0.455, 0.46), r(1.66, 1.99, 0.36, 0.37),
    r(1.36, 2, 0.3, 0.32), r(1.11, 1.97, 0.265, 0.28),
  ]));
  p.fixed(5, skin, loft([
    r(1.26, 1.99, 0.279, 0.29), r(0.86, 1.92, 0.25, 0.26), r(0.58, 1.97, 0.21, 0.23),
    r(0.4, 2.11, 0.18, 0.2), r(0.38, 2.28, 0.158, 0.16), r(0.5, 2.42, 0.175, 0.17),
  ], { seg: 7 }));
  p.fixed(5, dark, rod([0, 0.48, 2.4], [0, 0.51, 2.43], 0.061, 7));
  if (plain) return;
  // A pointed cloth facepiece and stepped brass brow ornament.
  const bib = [[-0.43, 0.18], [0, 0.29], [0.43, 0.18], [0.23, -0.11], [0, -0.38], [-0.23, -0.11]] as const;
  p.fixed(1, gold, slab(bib, 0.057, [0, 2.49, 1.84], [-31, 0, 0]), metal);
  p.add(1, RigidPaint.Player, 0xffffff, slab(bib, 0.041, [0, 2.519, 1.88], [-31, 0, 0], [0.84, 0.84, 1]));
  p.fixed(1, gold, [
    box(0.17, 0.17, 0.07, [0, 2.54, 1.921], [-31, 0, 45]),
    cyl(0.135, 0.22, 0.17, 8, [0, 2.789, 1.43]), cone(0.115, 0.24, 7, [0, 2.985, 1.43]),
  ], metal);
}

function saddle(p: RigidParts): void {
  // Saddlecloth over the shoulders, with a gold hem, lozenges and pendant fringe.
  p.fixed(0, wine, taper(1.66, 1.44, 1.04, 1.3, 0.54, [0, 2.37, -0.06]));
  for (const s of [1, -1]) {
    const rot: V3 = [0, 0, 31 * s];
    p.add(0, RigidPaint.Player, 0xffffff, [
      box(0.065, 0.62, 1.36, [s * 0.701, 2.383, -0.06], rot),
      box(0.07, 0.72, 1.36, [s * 0.855, 1.77, -0.06]),
    ]);
    p.fixed(0, gold, [
      box(0.08, 0.067, 1.385, [s * 0.862, 1.435, -0.06]),
      box(0.081, 0.049, 1.385, [s * 0.865, 2.11, -0.06]),
    ], metal);
    for (const z of [-0.51, -0.06, 0.39]) {
      p.fixed(0, gold, [
        box(0.045, 0.235, 0.235, [s * 0.895, 1.79, z], [45, 0, 0]),
        cone(0.057, 0.18, 5, [s * 0.859, 1.329, z]),
      ], metal);
      p.fixed(0, wine, box(0.05, 0.126, 0.126, [s * 0.9, 1.79, z], [45, 0, 0]));
    }
  }
  p.fixed(0, 0x583227, [
    taper(1.09, 1.32, 1.13, 1.35, 0.14, [0, 2.7, -0.06]),
    taper(0.89, 0.71, 0.79, 0.63, 0.33, [0, 2.936, -0.115]),
    box(0.928, 0.7, 0.095, [0, 3.238, -0.44]),
  ]);
  p.fixed(0, gold, [
    box(1.16, 0.048, 1.375, [0, 2.762, -0.06]), box(0.99, 0.059, 0.125, [0, 3.6, -0.44]),
    box(0.924, 0.042, 0.705, [0, 3.106, -0.115]),
    box(0.24, 0.24, 0.045, [0, 3.296, -0.495], [0, 0, 45]),
  ], metal);
  p.fixed(0, wine, taper(0.854, 0.62, 0.742, 0.59, 0.16, [0, 3.2, -0.079]));
  for (const s of [1, -1]) {
    p.fixed(0, gold, [
      box(0.06, 0.779, 0.115, [0.441 * s, 3.209, -0.44]),
      cone(0.07, 0.145, 6, [0.438 * s, 3.697, -0.44]),
    ], metal);
  }
}

/** Hauling harness: a quilted pad with the owner's colour, breast strap, girth, rope coils and a drag chain. */
function harness(p: RigidParts): void {
  p.fixed(0, 0xb98a4e, taper(1.5, 1.3, 0.98, 1.16, 0.3, [0, 2.56, -0.12]));
  p.add(0, RigidPaint.Player, 0xffffff, [
    taper(1.12, 1.36, 0.7, 1.2, 0.09, [0, 2.74, -0.12]),
    ...[1, -1].map((s) => box(0.07, 0.5, 1.22, [s * 0.83, 2.05, -0.12], [0, 0, 8 * s])),
  ]);
  for (const s of [1, -1]) {
    p.fixed(0, rope, [
      // Breast strap, girth and the trace to the crupper.
      rod([s * 0.86, 1.95, 0.5], [s * 0.5, 1.62, 1.36], 0.055, 5),
      rod([s * 0.86, 2.1, -0.62], [s * 0.86, 1.4, -0.62], 0.05, 5),
      rod([s * 0.86, 1.95, 0.5], [s * 0.84, 1.8, -0.9], 0.055, 5),
      rod([s * 0.84, 1.8, -0.9], [s * 0.3, 1.95, -1.42], 0.05, 5),
    ]);
    p.fixed(0, 0x3d3a40, rod([s * 0.9, 1.78, -0.88], [s * 0.86, 1.02, -1], 0.045, 5), metal);
    p.fixed(0, 0x3d3a40, rod([s * 0.86, 1.02, -1], [s * 0.8, 0.92, -0.88], 0.05, 5), metal);
  }
  p.fixed(0, rope, [
    rod([0.5, 1.62, 1.36], [-0.5, 1.62, 1.36], 0.06, 5),
    // Coils of hauling rope on the pad.
    cyl(0.3, 0.32, 0.13, 9, [0.26, 2.9, -0.36]), cyl(0.27, 0.29, 0.12, 9, [-0.3, 2.89, -0.3]),
  ]);
  p.fixed(0, 0x704827, [cyl(0.13, 0.13, 0.15, 7, [0.26, 2.91, -0.36]), cyl(0.11, 0.11, 0.14, 7, [-0.3, 2.9, -0.3])]);
  // The wooden bell of a tame elephant.
  p.fixed(0, 0x8a5a2c, taper(0.2, 0.16, 0.14, 0.12, 0.22, [0, 1.46, 1.4]));
}

/** A tame one's blanket in the owner's colour, tied under the belly. */
function blanket(p: RigidParts): void {
  p.add(0, RigidPaint.Player, 0xffffff, [
    taper(1.52, 1.2, 0.84, 1.1, 0.26, [0, 2.56, -0.1]),
    ...[1, -1].map((s) => box(0.07, 0.62, 1.2, [s * 0.83, 2.1, -0.1], [0, 0, 9 * s])),
  ]);
  for (const s of [1, -1]) p.fixed(0, gold, box(0.08, 0.07, 1.22, [s * 0.885, 1.8, -0.1]));
  p.fixed(0, rope, [0.42, -0.62].flatMap((z) => [1, -1].map((s) => rod([s * 0.87, 1.85, z], [s * 0.6, 1.2, z], 0.05, 5))));
}

/** The Elephant Guard's with its howdah, the old one of the Khmer start in hauling harness, or a tame one of the Elephant Yard. */
export type ElephantKit = 'war' | 'work' | 'tame';

export function buildElephant(kit: ElephantKit = 'war'): BuiltRigid {
  const p = new RigidParts();
  p.fixed(0, skin, loft([
    r(1.88, -1.36, 0.69, 0.88), r(1.89, -1.12, 1.29, 1.41),
    r(1.87, -0.65, 1.55, 1.63), r(1.83, 0.02, 1.65, 1.69),
    r(1.83, 0.7, 1.56, 1.57), r(1.88, 1.04, 1.23, 1.27), r(1.94, 1.24, 0.67, 0.89),
  ], { seg: 12, phase: 90 }));
  head(p, kit !== 'war');
  if (kit === 'work') harness(p);
  else if (kit === 'tame') blanket(p);
  else saddle(p);
  p.fixed(6, dark, [
    rod([0, 2.21, -1.26], [0, 1.74, -1.53], 0.075, 6, 0.044),
    rod([0, 1.76, -1.53], [0, 0.92, -1.57], 0.044, 5, 0.024),
  ]);
  p.fixed(6, 0x302838, cone(0.083, 0.41, 6, [0, 0.869, -1.57]));
  for (let b = 7; b < ELEPHANT_JOINTS.length; b += 3) {
    const [x, , z] = ELEPHANT_JOINTS[b]!;
    p.fixed(b, skin, loft([
      r(1.83, z, 0.58, 0.75, x), r(1.33, z, 0.635, 0.735, x),
      r(0.98, z, 0.48, 0.53, x), r(0.69, z, 0.425, 0.475, x),
    ]));
    p.fixed(b + 1, skin, loft([
      r(0.89, z, 0.421, 0.476, x), r(0.59, z, 0.43, 0.44, x),
      r(0.35, z, 0.394, 0.396, x), r(0.15, z, 0.45, 0.436, x),
    ]));
    p.fixed(b + 2, dark, cyl(0.213, 0.266, 0.25, 8, [x, 0.125, z], undefined, [1, 1, 1.13]));
    for (const k of [-1, 0, 1]) {
      p.fixed(b + 2, 0xb1a298, box(0.091, 0.082, 0.07, [x + k * 0.115, 0.069, z + 0.258 - Math.abs(k) * 0.038], [-10, 31 * k, 0]));
    }
  }
  return buildRigid(p.list, ELEPHANT_JOINTS);
}
