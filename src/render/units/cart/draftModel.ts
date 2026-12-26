// Low poly draft animals (docs/GDD.md section 3): a mule (Japan, Egypt) with long ears, an upright
// mane and a tufted tail, and an ox (England) with a deep barrel, a hump, a dewlap and horns. Each
// stands square on the cart rig (cartRig.ts), in the cart frame, in its harness. Coat and points
// (mane, tail switch, lower legs) are painted per instance like horses. The llama of the Inca (round 18) has
// no cart: it carries two bags under a cloth in the player's colour.

import { nationKit, type NationId } from '../../../data/nations';
import { loft, ribbon, type Ring } from '../mount/loft';
import type { RigidParts } from '../mount/rigidBuild';
import { RigidPaint } from '../mount/rigidMaterial';
import { box, chain, cone, ring, rod, type V3 } from '../visuals/shapes';
import { CB, LEG_LOWER, LEG_UPPER, legPair, legSide, LLAMA, MULE, OX, type Draft } from './cartRig';

const WHITE = 0xffffff;
const HOOF = 0x2b2622;
const EYE = 0x120f0d;
const LEATHER = 0x4a3020;
const PAD = 0x8a6a44;

type Geo = ReturnType<typeof loft>;

const coat = (p: RigidParts, bone: number, g: Geo | Geo[], shade = WHITE): void => p.add(bone, RigidPaint.Coat, shade, g);
const points = (p: RigidParts, bone: number, g: Geo | Geo[], shade = WHITE): void => p.add(bone, RigidPaint.Points, shade, g);

/** A ring at height y and z (relative to the barrel centre `az`). */
const at = (d: Draft) => (y: number, z: number, w: number, h: number, x = 0): Ring => ({ c: [x, y, d.az + z], w, h });

/** Four legs: upper (forearm or thigh, coat) and lower (cannon and hoof, points), standing straight. */
function legs(p: RigidParts, d: Draft, thick: number, cloven: boolean): void {
  const r = at(d);
  for (let leg = 0; leg < 4; leg++) {
    const lp = legPair(d, leg);
    const x = lp.x * legSide(leg);
    const z = lp.z;
    const front = leg < 2;
    const up = LEG_UPPER[leg]!;
    const lo = LEG_LOWER[leg]!;
    const k = lp.knee;
    if (front) {
      coat(p, up, loft([r(lp.top + 0.08, z, 0.14 * thick, 0.22 * thick, x), r(lp.top - 0.2, z, 0.11 * thick, 0.14 * thick, x), r(k - 0.02, z, 0.075 * thick, 0.09 * thick, x)], { seg: 6, caps: false }));
    } else {
      const xo = x + 0.01 * legSide(leg);
      coat(p, up, loft([r(lp.top + 0.12, z + 0.06, 0.17 * thick, 0.38 * thick, xo), r(lp.top - 0.18, z, 0.13 * thick, 0.2 * thick, x), r(k - 0.02, z - 0.02, 0.08 * thick, 0.11 * thick, x)], { seg: 6, caps: false }));
      points(p, lo, box(0.06 * thick, 0.08, 0.08, [x, k, d.az + z - 0.06], [20, 0, 0]));
    }
    points(p, lo, loft([r(k + 0.02, z, 0.08 * thick, 0.095 * thick, x), r(0.2, z, 0.06 * thick, 0.07 * thick, x), r(0.1, z, 0.075 * thick, 0.09 * thick, x)], { seg: 6 }));
    if (cloven) {
      for (const s of [1, -1]) p.fixed(lo, HOOF, box(0.045 * thick, 0.09, 0.11, [x + 0.026 * s * thick, 0.045, d.az + z + 0.012]), { shine: 0.3 });
    } else {
      p.fixed(lo, HOOF, loft([r(0.09, z + 0.005, 0.085, 0.1, x), r(0, z + 0.015, 0.1, 0.12, x)], { seg: 6, side: [1, 0, 0] }), { shine: 0.3 });
    }
  }
}

/** Mule: compact barrel, long neck, big head with a pale muzzle and long ears, an upright mane. */
export function addMule(p: RigidParts): void {
  const d = MULE;
  const r = at(d);
  coat(
    p,
    CB.Body,
    loft([r(1.04, -0.66, 0.16, 0.2), r(1.05, -0.58, 0.36, 0.44), r(1.03, -0.4, 0.44, 0.5), r(1.0, -0.05, 0.44, 0.48), r(1.02, 0.28, 0.42, 0.52), r(1.06, 0.48, 0.36, 0.48), r(1.05, 0.6, 0.16, 0.2)], { seg: 10, phase: 90 }),
  );
  coat(p, CB.Head, loft([r(1.04, 0.42, 0.26, 0.42), r(1.24, 0.64, 0.2, 0.32), r(1.44, 0.79, 0.15, 0.24)], { seg: 8, phase: 90 }));
  coat(p, CB.Head, loft([r(1.53, 0.78, 0.15, 0.18), r(1.47, 0.9, 0.17, 0.25), r(1.32, 1.03, 0.14, 0.19)], { seg: 8, phase: 90 }));
  p.fixed(CB.Head, 0xb5a896, loft([r(1.32, 1.03, 0.14, 0.19), r(1.24, 1.1, 0.12, 0.14), r(1.2, 1.13, 0.08, 0.08)], { seg: 8, phase: 90 }));
  for (const s of [1, -1]) {
    coat(p, CB.Head, cone(0.036, 0.3, 4, [0.065 * s, 1.72, d.az + 0.78], [-28, 0, -14 * s], [1, 1, 0.65]));
    p.fixed(CB.Head, EYE, box(0.02, 0.035, 0.05, [0.084 * s, 1.5, d.az + 0.94], [40, 0, 0]));
  }
  const crest: V3[] = [
    [0, 1.24, d.az + 0.4],
    [0, 1.38, d.az + 0.56],
    [0, 1.52, d.az + 0.7],
    [0, 1.6, d.az + 0.79],
  ];
  p.add(CB.Head, RigidPaint.Points, WHITE, ribbon(crest, [0.07, 0.09, 0.09, 0.06], [0, 1, -0.8]), { double: true });
  // Tail: a thin dock and a dark switch.
  coat(p, CB.Tail, rod([0, 1.1, d.az - 0.64], [0, 0.86, d.az - 0.72], 0.034, 5, 0.026));
  points(p, CB.Tail, loft([r(0.88, -0.72, 0.06, 0.06), r(0.68, -0.76, 0.1, 0.09), r(0.5, -0.76, 0.03, 0.03)], { seg: 5 }));
  legs(p, d, 1, false);
  // Harness: collar round the neck base, saddle pad with a girth, the shaft loops.
  p.fixed(CB.Body, LEATHER, ring(0.17, 0.045, [0, 1.13, d.az + 0.5], [43, 0, 0], [1, 1.25, 1], 4, 12), { shine: 0.2 });
  p.fixed(CB.Body, PAD, box(0.5, 0.06, 0.34, [0, 1.28, d.az + 0.18]));
  p.fixed(CB.Body, LEATHER, ring(0.255, 0.02, [0, 1.02, d.az + 0.18], [-90, 0, 0], [0.92, 1.05, 1], 3, 12));
}

/** Ox: deep wide barrel, a hump at the withers, short thick legs, a dewlap and curved horns. */
export function addOx(p: RigidParts): void {
  const d = OX;
  const r = at(d);
  coat(
    p,
    CB.Body,
    loft(
      [r(1.02, -0.86, 0.28, 0.36), r(1.02, -0.76, 0.56, 0.62), r(0.97, -0.44, 0.64, 0.74), r(0.94, 0, 0.66, 0.76), r(0.98, 0.42, 0.64, 0.8), r(1.03, 0.66, 0.54, 0.72), r(1.02, 0.8, 0.28, 0.38)],
      { seg: 10, phase: 90 },
    ),
  );
  coat(p, CB.Body, loft([r(1.3, 0.28, 0.2, 0.1), r(1.36, 0.46, 0.3, 0.18), r(1.32, 0.62, 0.18, 0.1)], { seg: 6, phase: 90 }));
  // Neck and head carried low and forward, the dewlap under the throat.
  coat(p, CB.Head, loft([r(1.02, 0.66, 0.44, 0.56), r(1.0, 0.86, 0.38, 0.46), r(0.98, 0.98, 0.3, 0.38)], { seg: 8, phase: 90 }));
  coat(p, CB.Head, loft([r(1.02, 1.0, 0.28, 0.34), r(0.92, 1.16, 0.26, 0.32), r(0.8, 1.3, 0.22, 0.24)], { seg: 8, phase: 90 }));
  p.fixed(CB.Head, 0x3a302a, loft([r(0.8, 1.3, 0.22, 0.24), r(0.74, 1.36, 0.2, 0.18), r(0.72, 1.38, 0.14, 0.1)], { seg: 8, phase: 90 }));
  p.add(CB.Head, RigidPaint.Coat, 0xd8d8d8, ribbon([[0, 0.82, d.az + 0.62], [0, 0.72, d.az + 0.86], [0, 0.78, d.az + 1.04]], [0.22, 0.3, 0.1], [0, 1, 0]), { double: true });
  for (const s of [1, -1]) {
    const base: V3 = [0.12 * s, 1.12, d.az + 1.0];
    const horn: V3[] = [base, [0.26 * s, 1.16, d.az + 1.02], [0.36 * s, 1.24, d.az + 1.08], [0.38 * s, 1.36, d.az + 1.14]];
    p.fixed(CB.Head, 0xd8ccb0, chain(horn, 0.034, 0.01, 5), { shine: 0.3 });
    coat(p, CB.Head, box(0.16, 0.05, 0.08, [0.2 * s, 1.06, d.az + 0.96], [0, 0, -18 * s]));
    p.fixed(CB.Head, EYE, box(0.02, 0.035, 0.05, [0.135 * s, 1.08, d.az + 1.12], [30, 0, 0]));
  }
  coat(p, CB.Tail, rod([0, 1.14, d.az - 0.82], [0, 0.56, d.az - 0.9], 0.026, 5, 0.018));
  points(p, CB.Tail, loft([r(0.6, -0.9, 0.06, 0.06), r(0.46, -0.91, 0.09, 0.08), r(0.36, -0.91, 0.03, 0.03)], { seg: 5 }));
  legs(p, d, 1.35, true);
  // Harness: a padded collar round the neck and a wooden bar over it for the shafts.
  p.fixed(CB.Body, 0x6a4a2e, ring(0.26, 0.06, [0, 1.06, d.az + 0.7], [70, 0, 0], [1, 1.15, 1], 4, 12), { shine: 0.2 });
  p.fixed(CB.Body, 0x7a5a38, box(0.84, 0.08, 0.1, [0, 1.3, d.az + 0.66]));
}

/** Llama: a woolly barrel, a long upright neck, a small head with banana ears, and its pack. */
export function addLlama(p: RigidParts): void {
  const d = LLAMA;
  const r = at(d);
  coat(p, CB.Body, loft([r(0.98, -0.54, 0.2, 0.24), r(0.98, -0.46, 0.36, 0.44), r(0.92, -0.2, 0.46, 0.56), r(0.91, 0.12, 0.46, 0.58), r(0.95, 0.36, 0.38, 0.52), r(1.0, 0.46, 0.16, 0.22)], { seg: 9, phase: 90 }));
  coat(p, CB.Head, loft([r(0.98, 0.32, 0.34, 0.42), r(1.18, 0.43, 0.27, 0.32), r(1.42, 0.48, 0.23, 0.26), r(1.6, 0.52, 0.17, 0.2)], { seg: 8, phase: 90 }));
  coat(p, CB.Head, loft([r(1.67, 0.5, 0.13, 0.15), r(1.67, 0.6, 0.16, 0.19), r(1.62, 0.72, 0.11, 0.13), r(1.59, 0.82, 0.08, 0.09)], { seg: 8, phase: 90 }));
  p.fixed(CB.Head, 0x4a3a30, box(0.07, 0.05, 0.03, [0, 1.59, d.az + 0.83]));
  for (const s of [1, -1]) {
    coat(p, CB.Head, cone(0.03, 0.19, 4, [0.055 * s, 1.83, d.az + 0.54], [6, 0, -10 * s], [1, 1, 0.6]));
    p.fixed(CB.Head, EYE, box(0.02, 0.03, 0.035, [0.072 * s, 1.69, d.az + 0.67]));
    // Tassels of coloured wool in the ears, as on a train's lead animal.
    p.add(CB.Head, RigidPaint.Player, WHITE, box(0.025, 0.07, 0.03, [0.095 * s, 1.72, d.az + 0.55]));
  }
  coat(p, CB.Tail, loft([r(1.1, -0.5, 0.1, 0.12), r(1.0, -0.6, 0.12, 0.12), r(0.86, -0.61, 0.05, 0.05)], { seg: 5 }));
  legs(p, d, 0.85, true);
  // The pack: a cloth over the back, a bag on each side and the rope round it all.
  p.add(CB.Body, RigidPaint.Player, WHITE, box(0.46, 0.035, 0.5, [0, 1.2, d.az - 0.06]));
  for (const s of [1, -1]) {
    p.fixed(CB.Body, 0xc8a870, loft([r(1.22, -0.06, 0.12, 0.4, 0.25 * s), r(1.06, -0.06, 0.24, 0.52, 0.31 * s), r(0.86, -0.06, 0.22, 0.48, 0.31 * s), r(0.78, -0.06, 0.1, 0.34, 0.29 * s)], { seg: 7 }));
    p.add(CB.Body, RigidPaint.Player, WHITE, box(0.02, 0.08, 0.5, [0.43 * s, 1.0, d.az - 0.06]));
  }
  p.fixed(CB.Body, LEATHER, box(0.68, 0.03, 0.035, [0, 1.235, d.az - 0.06]));
}

/** The draft animal of a nation's carts. */
export function draftFor(nation: NationId): Draft {
  const kit = nationKit(nation);
  return kit === 'england' || kit === 'rome' ? OX : MULE;
}
