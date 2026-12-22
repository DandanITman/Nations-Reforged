// Nation tack for the horse (docs/GDD.md sections 3 and 5): saddle, saddle cloth in the player
// colour, stirrups, bridle and reins, plus each nation's look:
// - Japan: red and black lacquer, big saddle flaps, slipper stirrups and the red tassel crupper.
// - Egypt: bright blue and gold, a large decorated saddle cloth with gold borders and tassels.
// - England: a long navy caparison with player colour trim, a red crinet and a steel chanfron.
// - Rome: a four-horned saddle (no stirrups), a saddle cloth in the player colour with a gold hem and
//   corner tassels, bronze phalerae on the breast and crupper straps, a bronze chanfron with eye guards.
// Model space, rest pose, on the horse rig.

import type { NationId } from '../../../data/nations';
import { NATIONS } from '../../../data/nations';
import { ball, box, cone, cyl, disc, ring, rod, slab, strip, type V3 } from '../visuals/shapes';
import { HB } from './horseRig';
import { cordPath, loft, ribbon, tube, type Ring } from './loft';
import type { RigidParts } from './rigidBuild';
import { RigidPaint } from './rigidMaterial';

const JP = NATIONS.japan;
const EG = NATIONS.egypt;
const EN = NATIONS.england;
const RO = NATIONS.rome;
const WHITE = 0xffffff;
const STEEL = 0xa9b0b7;
const LACQUER = 0x161314;
const LEATHER = 0x4a2e1c;
const GOLD = 0xd8a92c;
const BRONZE = 0xa8743a;
/** Roman red-brown harness leather. */
const RO_STRAP = 0x5a2a1a;

/** Barrel cross-section the cloths drape over: centre height and half-width at the saddle. */
const CLOTH_CY = 1.07;

interface DrapeSpec {
  /** Centre and length along z. */
  zc: number;
  len: number;
  /** Half-width and half-height of the ellipse the cloth follows (centre CLOTH_CY). */
  a: number;
  b: number;
  /** Angle range from the top (degrees): from -to to +to. `from` > 0 leaves the top open (two flaps). */
  from?: number;
  to: number;
  /** Straight hang below the ellipse (m), down to this height, or none. */
  hangTo?: number;
  seg?: number;
}

/** Cloth over the back: a strip around the barrel's top, optionally hanging straight down below it. */
function drape(p: RigidParts, paint: RigidPaint, color: number, d: DrapeSpec, opts: { shine?: number } = {}): void {
  const seg = d.seg ?? 8;
  const from = d.from ?? 0;
  for (const side of from > 0 ? [1, -1] : [0]) {
    const pts: V3[] = [];
    const a0 = from > 0 ? from : -d.to;
    const a1 = d.to;
    if (d.hangTo !== undefined && side >= 0 && from === 0) {
      const t = (-d.to * Math.PI) / 180;
      pts.push([d.a * Math.sin(t), d.hangTo, d.zc]);
    }
    for (let i = 0; i <= seg; i++) {
      const deg = a0 + ((a1 - a0) * i) / seg;
      const t = (deg * Math.PI) / 180;
      const x = d.a * Math.sin(t) * (side === 0 ? 1 : side);
      pts.push([x, CLOTH_CY + d.b * Math.cos(t), d.zc]);
    }
    if (d.hangTo !== undefined) {
      const t = (d.to * Math.PI) / 180;
      const x = d.a * Math.sin(t) * (side === 0 ? 1 : side);
      pts.push([x, d.hangTo, d.zc]);
    }
    const widths = pts.map(() => d.len);
    p.add(HB.Body, paint, color, ribbon(pts, widths, [0, 0, 1]), { shine: opts.shine, double: true });
  }
}

/** Hanging tassel: a cone pointing down from `at`. */
function tassel(p: RigidParts, bone: number, color: number, at: V3, len = 0.15, r = 0.035): void {
  p.fixed(bone, color, cone(r, len, 4, [at[0], at[1] - len / 2, at[2]], [180, 45, 0]));
}

/** Cord or strap through points. */
function cord(p: RigidParts, bone: number, color: number, pts: readonly V3[], r = 0.012, shine = 0): void {
  p.fixed(bone, color, cordPath(pts, r), { shine });
}

/** Mirror a point to the horse's right side. */
const mx = (v: V3): V3 => [-v[0], v[1], v[2]];

/** Bridle: cheek straps, browband, noseband, throatlatch, bit and reins. */
function bridle(p: RigidParts, strap: number, bit: number, r = 0.012): void {
  for (const s of [1, -1]) {
    cord(p, HB.Head, strap, [[0.074 * s, 1.46, 1.28], [0.092 * s, 1.62, 1.14], [0.088 * s, 1.81, 0.99]], r);
    cord(p, HB.Head, strap, [[0.088 * s, 1.81, 0.99], [0.04 * s, 1.67, 0.92], [0, 1.64, 0.93]], r);
    // Reins from the bit back to the withers, where the rider's hands are.
    cord(p, HB.Neck, strap, [[0.078 * s, 1.43, 1.3], [0.12 * s, 1.47, 0.86], [0.13 * s, 1.52, 0.5]], r * 0.9);
  }
  cord(p, HB.Head, strap, [[0.092, 1.81, 1.03], [0, 1.865, 1.08], [-0.092, 1.81, 1.03]], r);
  p.fixed(HB.Head, strap, ring(0.072, r, [0, 1.47, 1.29], [-47, 0, 0], [1, 1.15, 1], 3, 6));
  p.fixed(HB.Head, bit, tube([0.085, 1.43, 1.31], [-0.085, 1.43, 1.31], 0.01, 4), { shine: 0.9 });
}

/** Stirrup leathers from the saddle sides down to `foot` height. */
function leathers(p: RigidParts, color: number, footY: number): void {
  for (const s of [1, -1]) cord(p, HB.Body, color, [[0.24 * s, 1.37, 0.04], [0.315 * s, 1.15, 0.08], [0.315 * s, footY + 0.08, 0.1]], 0.016);
}

// ---------------------------------------------------------------- Japan

function japan(p: RigidParts): void {
  const red = JP.primary;
  // Aori: big saddle flaps in the player colour with a red lacquered border.
  drape(p, RigidPaint.Player, WHITE, { zc: -0.02, len: 0.66, a: 0.3, b: 0.31, from: 48, to: 116, seg: 3 });
  drape(p, RigidPaint.Fixed, red, { zc: -0.02, len: 0.68, a: 0.306, b: 0.316, from: 109, to: 119, seg: 1 }, { shine: 0.5 });
  // Kura: black lacquer seat, tall front and back arches with red rims.
  p.fixed(HB.Body, LACQUER, box(0.3, 0.07, 0.5, [0, 1.375, -0.02]), { shine: 0.6 });
  const arch: [number, number][] = [
    [-0.12, 0],
    [0.12, 0],
    [0.13, 0.08],
    [0.09, 0.15],
    [0, 0.17],
    [-0.09, 0.15],
    [-0.13, 0.08],
  ];
  p.fixed(HB.Body, LACQUER, slab(arch, 0.045, [0, 1.36, 0.22], [8, 0, 0]), { shine: 0.6 });
  p.fixed(HB.Body, red, slab(arch, 0.05, [0, 1.36, 0.22], [8, 0, 0], [1.08, 1.08, 0.6]), { shine: 0.5 });
  p.fixed(HB.Body, LACQUER, slab(arch, 0.045, [0, 1.36, -0.25], [-18, 0, 0], [1.35, 1.1, 1]), { shine: 0.6 });
  p.fixed(HB.Body, red, slab(arch, 0.05, [0, 1.36, -0.25], [-18, 0, 0], [1.42, 1.17, 0.6]), { shine: 0.5 });
  // Abumi: lacquered slipper stirrups, red inside.
  leathers(p, LACQUER, 0.72);
  for (const s of [1, -1]) {
    const x = 0.31 * s;
    p.fixed(HB.Body, LACQUER, box(0.085, 0.02, 0.3, [x, 0.72, 0.17]), { shine: 0.6 });
    p.fixed(HB.Body, LACQUER, box(0.085, 0.1, 0.03, [x, 0.77, 0.31], [-20, 0, 0]), { shine: 0.6 });
    p.fixed(HB.Body, red, box(0.07, 0.006, 0.26, [x, 0.733, 0.17]));
    p.fixed(HB.Body, LACQUER, box(0.03, 0.12, 0.03, [x, 0.79, 0.06]), { shine: 0.6 });
  }
  // Red cord bridle with small tassels at the bit.
  bridle(p, red, GOLD);
  for (const s of [1, -1]) tassel(p, HB.Head, red, [0.085 * s, 1.41, 1.29], 0.09, 0.022);
  // Munagai: breast cord with three tassels.
  cord(p, HB.Body, red, [[0.25, 1.28, 0.24], [0.21, 1.18, 0.62], [0.08, 1.15, 0.84], [-0.08, 1.15, 0.84], [-0.21, 1.18, 0.62], [-0.25, 1.28, 0.24]], 0.016);
  tassel(p, HB.Body, red, [0, 1.14, 0.86]);
  tassel(p, HB.Body, red, [0.15, 1.16, 0.75]);
  tassel(p, HB.Body, red, [-0.15, 1.16, 0.75]);
  // Shirigai: crupper cords along the spine and round the haunches, hung with red tassels.
  cord(p, HB.Body, red, [[0, 1.4, -0.26], [0, 1.445, -0.55], [0, 1.43, -0.8], [0, 1.33, -0.93]], 0.016);
  const loop: V3[] = [[0.2, 1.36, -0.27], [0.27, 1.27, -0.48], [0.285, 1.23, -0.68], [0.22, 1.2, -0.86], [0, 1.3, -0.945]];
  cord(p, HB.Body, red, loop, 0.016);
  cord(p, HB.Body, red, loop.map(mx), 0.016);
  for (const s of [1, -1]) {
    cord(p, HB.Body, red, [[0, 1.44, -0.6], [0.2 * s, 1.36, -0.62], [0.285 * s, 1.24, -0.62]], 0.012);
    for (const at of [
      [0.285, 1.25, -0.46],
      [0.3, 1.22, -0.62],
      [0.295, 1.2, -0.77],
      [0.235, 1.18, -0.88],
    ] as V3[]) {
      tassel(p, HB.Body, red, [at[0] * s, at[1], at[2]]);
    }
  }
  tassel(p, HB.Body, red, [0, 1.33, -0.96], 0.2, 0.045);
}

// ---------------------------------------------------------------- Egypt

function egypt(p: RigidParts): void {
  const blue = EG.secondary;
  // Shabraque: large decorated cloth in the player colour, gold border, lapis inner band.
  const cloth = { zc: -0.16, len: 0.92, a: 0.3, b: 0.32, to: 112, seg: 8 };
  drape(p, RigidPaint.Player, WHITE, cloth);
  drape(p, RigidPaint.Fixed, GOLD, { ...cloth, len: 0.94, a: 0.306, b: 0.326, from: 100, to: 113, seg: 1 }, { shine: 0.7 });
  drape(p, RigidPaint.Fixed, blue, { ...cloth, len: 0.86, a: 0.305, b: 0.325, from: 88, to: 95, seg: 1 });
  for (const s of [1, -1]) {
    for (const z of [cloth.zc - cloth.len / 2 - 0.005, cloth.zc + cloth.len / 2 + 0.005]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = ((112 * i) / 4) * (Math.PI / 180);
        pts.push([0.307 * Math.sin(t) * s, CLOTH_CY + 0.327 * Math.cos(t), z]);
      }
      cord(p, HB.Body, GOLD, pts, 0.014, 0.7);
      tassel(p, HB.Body, GOLD, [pts[4]![0], pts[4]![1] - 0.01, z], 0.14, 0.032);
    }
  }
  // Saddle: blue leather seat, gold pommel and low gold-rimmed cantle.
  p.fixed(HB.Body, blue, box(0.3, 0.06, 0.46, [0, 1.38, -0.02]));
  p.fixed(HB.Body, GOLD, cyl(0.035, 0.05, 0.12, 6, [0, 1.45, 0.2]), { shine: 0.8 });
  p.fixed(HB.Body, GOLD, disc(0.05, 0.03, 8, [0, 1.52, 0.2], [-90, 0, 0]), { shine: 0.8 });
  const cantle: [number, number][] = [
    [-0.15, 0],
    [0.15, 0],
    [0.12, 0.09],
    [0, 0.12],
    [-0.12, 0.09],
  ];
  p.fixed(HB.Body, blue, slab(cantle, 0.04, [0, 1.37, -0.24], [16, 0, 0]));
  p.fixed(HB.Body, GOLD, slab(cantle, 0.045, [0, 1.37, -0.24], [16, 0, 0], [1.08, 1.08, 0.5]), { shine: 0.8 });
  // Box stirrups with a wide tread.
  leathers(p, blue, 0.74);
  for (const s of [1, -1]) {
    const x = 0.31 * s;
    p.fixed(HB.Body, GOLD, box(0.1, 0.015, 0.14, [x, 0.74, 0.12]), { shine: 0.8 });
    p.fixed(HB.Body, GOLD, ring(0.06, 0.009, [x, 0.79, 0.12], [0, 0, 90], [1, 0.85, 1], 3, 6), { shine: 0.8 });
  }
  // Blue bridle with gold studs, a gold crescent on the brow and a throat tassel.
  bridle(p, blue, GOLD, 0.013);
  for (const s of [1, -1]) {
    for (const at of [
      [0.096, 1.55, 1.2],
      [0.094, 1.7, 1.08],
    ] as V3[]) {
      p.fixed(HB.Head, GOLD, box(0.02, 0.03, 0.03, [at[0] * s, at[1], at[2]]), { shine: 0.9 });
    }
  }
  p.fixed(
    HB.Head,
    GOLD,
    strip(
      [
        [-0.05, 1.84, 1.09],
        [0, 1.875, 1.1],
        [0.05, 1.84, 1.09],
      ],
      [0.025, 0.035, 0.025],
      0.012,
      [0, 1, 0],
    ),
    { shine: 0.9 },
  );
  tassel(p, HB.Head, blue, [0, 1.62, 0.93], 0.13, 0.03);
  // Breast strap with a gold medallion, crupper strap.
  cord(p, HB.Body, blue, [[0.25, 1.27, 0.24], [0.21, 1.17, 0.62], [0.08, 1.14, 0.84], [-0.08, 1.14, 0.84], [-0.21, 1.17, 0.62], [-0.25, 1.27, 0.24]], 0.02);
  p.fixed(HB.Body, GOLD, disc(0.06, 0.02, 10, [0, 1.13, 0.86]), { shine: 0.9 });
  cord(p, HB.Body, blue, [[0, 1.44, -0.62], [0, 1.43, -0.8], [0, 1.33, -0.93]], 0.018);
}

// ---------------------------------------------------------------- England

/** Caparison, and its crinet and trim, per nation that rides in the English war tack. */
const CAPARISON: Partial<Record<NationId, readonly [number, number]>> = {
  byzantines: [0x4f2358, 0xc79a3e],
  kievan_rus: [0x1c4a44, 0xc9b48a],
};

function england(p: RigidParts, faction: NationId): void {
  const [navy, red] = CAPARISON[faction] ?? [EN.secondary, EN.primary];
  const hem = 0.53;
  // Caparison: front and rear covers hang to the hem and stand higher than the pad under the saddle,
  // which is short: the rider's leg, the stirrup and the lance butt hang in the gap, clear of the cloth.
  const covers: [number, number][] = [
    [0.625, 0.37],
    [-0.565, 0.83],
  ];
  // Dark cloth (navy for England, its second colour): every player colour shows on it, red included.
  for (const [zc, len] of covers) drape(p, RigidPaint.Fixed, navy, { zc, len, a: 0.31, b: 0.37, to: 112, hangTo: hem, seg: 6 });
  drape(p, RigidPaint.Fixed, navy, { zc: 0.145, len: 0.62, a: 0.3, b: 0.29, to: 88, seg: 5 });
  // Trim: player colour hem with a red band above it, and player colour front and back edges.
  const side = 0.31 * Math.sin((112 * Math.PI) / 180);
  for (const s of [1, -1]) {
    const x = (side + 0.016) * s;
    for (const [zc, len] of covers) {
      p.add(HB.Body, RigidPaint.Player, WHITE, box(0.014, 0.09, len, [x, hem + 0.045, zc]));
      p.fixed(HB.Body, red, box(0.012, 0.035, len, [x, hem + 0.108, zc]));
    }
    for (const z of [0.81, -0.98]) p.add(HB.Body, RigidPaint.Player, WHITE, box(0.034, 0.42, 0.04, [side * s, hem + 0.21, z]));
    // Player colour arms on each flank.
    const shield: [number, number][] = [
      [-0.13, 0.14],
      [0.13, 0.14],
      [0.13, 0.0],
      [0.09, -0.1],
      [0, -0.17],
      [-0.09, -0.1],
      [-0.13, 0],
    ];
    p.add(HB.Body, RigidPaint.Player, WHITE, slab(shield, 0.012, [(side + 0.02) * s, 0.8, -0.5], [0, 90 * s, 0]));
  }
  // Crinet: cloth over the neck.
  const neck: Ring[] = [
    { c: [0, 1.12, 0.48], w: 0.37, h: 0.59 },
    { c: [0, 1.3, 0.72], w: 0.31, h: 0.51 },
    { c: [0, 1.52, 0.86], w: 0.24, h: 0.39 },
    { c: [0, 1.72, 0.96], w: 0.19, h: 0.29 },
  ];
  p.fixed(HB.Neck, red, loft(neck, { seg: 8, phase: 90 }));
  p.add(HB.Neck, RigidPaint.Player, WHITE, loft([{ ...neck[3]!, w: 0.2, h: 0.3 }, { c: [0, 1.75, 0.975], w: 0.2, h: 0.3 }], { seg: 8, phase: 90 }));
  // War saddle: dark leather seat, high wrapping cantle, pommel, steel stirrups.
  p.fixed(HB.Body, LEATHER, box(0.32, 0.07, 0.48, [0, 1.375, -0.02]));
  const cantle: [number, number][] = [
    [-0.17, 0],
    [0.17, 0],
    [0.15, 0.12],
    [0.08, 0.19],
    [-0.08, 0.19],
    [-0.15, 0.12],
  ];
  p.fixed(HB.Body, LEATHER, slab(cantle, 0.05, [0, 1.36, -0.25], [14, 0, 0]));
  p.add(HB.Body, RigidPaint.Player, WHITE, slab(cantle, 0.052, [0, 1.36, -0.25], [14, 0, 0], [0.8, 0.8, 1.04]));
  p.fixed(HB.Body, LEATHER, slab(cantle, 0.05, [0, 1.35, 0.22], [-8, 0, 0], [0.8, 0.85, 1]));
  leathers(p, LEATHER, 0.75);
  for (const s of [1, -1]) p.fixed(HB.Body, STEEL, ring(0.06, 0.01, [0.32 * s, 0.81, 0.1], [0, 0, 90], [1, 1.1, 1], 3, 6), { shine: 0.9 });
  // Chanfron: steel face plate with a short spike.
  const plate: [number, number][] = [
    [-0.09, 0.2],
    [0.09, 0.2],
    [0.1, 0.02],
    [0.06, -0.22],
    [-0.06, -0.22],
    [-0.1, 0.02],
  ];
  p.fixed(HB.Head, STEEL, slab(plate, 0.02, [0, 1.692, 1.249], [-38, 0, 0]), { shine: 0.9 });
  p.fixed(HB.Head, STEEL, cone(0.022, 0.12, 5, [0, 1.84, 1.19], [38, 0, 0]), { shine: 0.9 });
  bridle(p, LEATHER, STEEL);
}

// ---------------------------------------------------------------- Rome

/** Breast strap round the chest, from the saddle's front on one side to the other. */
const BREAST: readonly V3[] = [[0.25, 1.27, 0.24], [0.21, 1.17, 0.62], [0.08, 1.14, 0.84], [-0.08, 1.14, 0.84], [-0.21, 1.17, 0.62], [-0.25, 1.27, 0.24]];

/**
 * Four-horned saddle: a leather seat with two horns at the front that lean out over the rider's
 * thighs and two at the back that hold his hips, each with a bronze tip. Romans rode without stirrups.
 */
function hornedSaddle(p: RigidParts, seat: number, k = 1): void {
  p.fixed(HB.Body, seat, box(0.29, 0.07, 0.46, [0, 1.38, -0.02]));
  for (const s of [1, -1]) {
    const front: V3 = [0.15 * s, 1.49 * k + 1.41 * (1 - k), 0.25];
    const back: V3 = [0.13 * s, 1.52 * k + 1.41 * (1 - k), -0.3];
    p.fixed(HB.Body, seat, rod([0.08 * s, 1.4, 0.17], front, 0.034, 4, 0.02));
    p.fixed(HB.Body, seat, rod([0.08 * s, 1.4, -0.2], back, 0.036, 4, 0.022));
    p.fixed(HB.Body, BRONZE, ball(0.026, front, [1, 1, 1], 4, 2), { shine: 0.85 });
    p.fixed(HB.Body, BRONZE, ball(0.028, back, [1, 1, 1], 4, 2), { shine: 0.85 });
  }
}

/** A bronze phalera disc facing out at `at` (yaw in degrees), with a small crescent pendant hanging under it. */
function phalera(p: RigidParts, at: V3, r: number, yaw: number, pendant = true): void {
  p.fixed(HB.Body, BRONZE, disc(r, 0.018, 8, at, [0, yaw, 0]), { shine: 0.9 });
  if (pendant) p.fixed(HB.Body, BRONZE, cone(r * 0.45, r * 1.3, 4, [at[0], at[1] - r * 1.5, at[2]], [180, 45, 0]), { shine: 0.9 });
}

/** Phalerae along the breast strap: one on the breast, one on each shoulder. */
function breastPhalerae(p: RigidParts, r: number): void {
  phalera(p, [0, 1.13, 0.86], r, 0);
  for (const s of [1, -1]) phalera(p, [0.17 * s, 1.16, 0.73], r * 0.85, 48 * s);
}

/**
 * War tack of a Roman commander (generals and Caesar): a large saddle cloth in the player colour with
 * a gold hem and gold tassels at its corners, the four-horned saddle, red-brown straps hung with bronze
 * phalerae on the breast and the crupper, a bronze bridle and a bronze chanfron with domed eye guards.
 */
function rome(p: RigidParts): void {
  const cloth = { zc: -0.12, len: 0.88, a: 0.3, b: 0.32, to: 110, seg: 7 };
  drape(p, RigidPaint.Player, WHITE, cloth);
  drape(p, RigidPaint.Fixed, RO.secondary, { ...cloth, len: 0.9, a: 0.306, b: 0.326, from: 100, to: 111, seg: 1 }, { shine: 0.6 });
  const side = 0.307 * Math.sin((110 * Math.PI) / 180);
  const low = CLOTH_CY + 0.327 * Math.cos((110 * Math.PI) / 180);
  for (const s of [1, -1]) for (const z of [cloth.zc - cloth.len / 2, cloth.zc + cloth.len / 2]) tassel(p, HB.Body, RO.secondary, [side * s, low, z], 0.16, 0.035);
  hornedSaddle(p, RO_STRAP);
  // Breast strap and crupper hung with phalerae.
  cord(p, HB.Body, RO_STRAP, BREAST, 0.02);
  breastPhalerae(p, 0.06);
  cord(p, HB.Body, RO_STRAP, [[0, 1.44, -0.56], [0, 1.43, -0.8], [0, 1.33, -0.93]], 0.018);
  const loop: V3[] = [[0.22, 1.33, -0.42], [0.28, 1.25, -0.62], [0.22, 1.2, -0.86], [0, 1.3, -0.945]];
  cord(p, HB.Body, RO_STRAP, loop, 0.018);
  cord(p, HB.Body, RO_STRAP, loop.map(mx), 0.018);
  for (const s of [1, -1]) phalera(p, [0.29 * s, 1.24, -0.64], 0.05, 90 * s);
  // Bronze bridle with studs on the cheek straps, a bronze chanfron with domed eye guards.
  bridle(p, RO_STRAP, BRONZE, 0.013);
  for (const s of [1, -1]) p.fixed(HB.Head, BRONZE, disc(0.022, 0.012, 6, [0.097 * s, 1.56, 1.2], [0, 90 * s, 0]), { shine: 0.9 });
  const plate: [number, number][] = [
    [-0.08, 0.2],
    [0.08, 0.2],
    [0.09, 0.04],
    [0.05, -0.24],
    [-0.05, -0.24],
    [-0.09, 0.04],
  ];
  p.fixed(HB.Head, BRONZE, slab(plate, 0.02, [0, 1.692, 1.249], [-38, 0, 0]), { shine: 0.85 });
  for (const s of [1, -1]) p.fixed(HB.Head, BRONZE, ball(0.048, [0.094 * s, 1.725, 1.1], [0.5, 0.9, 1.1], 6, 4), { shine: 0.9 });
}

/**
 * Light tack of the Roman Equites and the Exploratores: a smaller saddle cloth in the player colour with
 * a gold hem, the four-horned saddle (no stirrups), a red-brown bridle and a breast strap with three
 * bronze phalerae.
 */
function romeLight(p: RigidParts): void {
  const cloth = { zc: -0.04, len: 0.62, a: 0.3, b: 0.31, to: 102, seg: 5 };
  drape(p, RigidPaint.Player, WHITE, cloth);
  drape(p, RigidPaint.Fixed, RO.secondary, { ...cloth, len: 0.63, a: 0.305, b: 0.315, from: 94, to: 103, seg: 1 }, { shine: 0.5 });
  hornedSaddle(p, RO_STRAP, 0.8);
  bridle(p, RO_STRAP, BRONZE);
  cord(p, HB.Body, RO_STRAP, BREAST, 0.016);
  breastPhalerae(p, 0.05);
}

// ---------------------------------------------------------------- light riders (scouts)

/**
 * Light tack for scouts (GDD 5.8): a plain saddle on a small player colour pad, iron stirrups, a
 * bridle and breast strap in the nation's strap colour. No drapes, armour or tassels, so a scout
 * never reads as heavy cavalry at RTS distance.
 */
export function addLightTack(p: RigidParts, nation: NationId): void {
  if (nation === 'rome') {
    romeLight(p);
    return;
  }
  const strap = nation === 'japan' ? JP.primary : nation === 'egypt' ? EG.secondary : LEATHER;
  const seat = nation === 'japan' ? LACQUER : LEATHER;
  const shine = nation === 'japan' ? 0.6 : 0;
  drape(p, RigidPaint.Player, WHITE, { zc: -0.04, len: 0.6, a: 0.3, b: 0.31, to: 100, seg: 5 });
  p.fixed(HB.Body, seat, box(0.28, 0.06, 0.44, [0, 1.38, -0.02]), { shine });
  p.fixed(HB.Body, seat, box(0.18, 0.08, 0.05, [0, 1.42, 0.19], [-10, 0, 0]), { shine });
  p.fixed(HB.Body, seat, box(0.24, 0.1, 0.05, [0, 1.43, -0.22], [14, 0, 0]), { shine });
  leathers(p, LEATHER, 0.75);
  for (const s of [1, -1]) p.fixed(HB.Body, STEEL, ring(0.055, 0.009, [0.32 * s, 0.81, 0.1], [0, 0, 90], [1, 1.1, 1], 3, 6), { shine: 0.8 });
  bridle(p, strap, STEEL);
  cord(p, HB.Body, strap, [[0.25, 1.27, 0.24], [0.21, 1.17, 0.62], [0.08, 1.14, 0.84], [-0.08, 1.14, 0.84], [-0.21, 1.17, 0.62], [-0.25, 1.27, 0.24]], 0.016);
}

/** Add the tack of `nation` to the horse parts. */
export function addTack(p: RigidParts, nation: NationId, faction: NationId = nation): void {
  switch (nation) {
    case 'japan':
      japan(p);
      break;
    case 'egypt':
      egypt(p);
      break;
    case 'england':
      england(p, faction);
      break;
    case 'rome':
      rome(p);
      break;
  }
}

// ---------------------------------------------------------------- chariot harness

/**
 * Harness of a chariot horse (yoked in pairs to a pole): a wooden yoke saddle on the withers (the
 * chariot's yoke rests on it), a breast band and a girth strap, the bridle with its reins back to the
 * withers, and each nation's dress:
 * - Egypt: a tall plume in the player colour on the poll, a blue saddle cloth with a gold border.
 * - England (Britons): bronze terrets on the saddle, a player colour breast band.
 * - Japan: red cords and tassels.
 */
export function addChariotTack(p: RigidParts, nation: NationId): void {
  const strap = nation === 'japan' ? JP.primary : nation === 'egypt' ? EG.secondary : LEATHER;
  const wood = nation === 'japan' ? LACQUER : 0x8a6236;
  // Yoke saddle: a saddle block on the withers with two legs down the shoulders.
  p.fixed(HB.Body, wood, box(0.16, 0.06, 0.12, [0, 1.47, 0.4]), { shine: nation === 'japan' ? 0.6 : 0 });
  for (const s of [1, -1]) p.fixed(HB.Body, wood, tube([0.06 * s, 1.46, 0.4], [0.2 * s, 1.24, 0.44], 0.022, 4));
  // Breast band round the chest, girth behind the forelegs.
  const band = nation === 'england' ? RigidPaint.Player : RigidPaint.Fixed;
  const breast: V3[] = [[0.2, 1.26, 0.44], [0.24, 1.2, 0.72], [0.1, 1.14, 0.86], [-0.1, 1.14, 0.86], [-0.24, 1.2, 0.72], [-0.2, 1.26, 0.44]];
  p.add(HB.Body, band, nation === 'england' ? WHITE : strap, cordPath(breast, 0.024));
  cord(p, HB.Body, strap, [[0.25, 1.36, 0.3], [0.31, 1.06, 0.3], [0.17, 0.82, 0.3], [-0.17, 0.82, 0.3], [-0.31, 1.06, 0.3], [-0.25, 1.36, 0.3]], 0.02);
  bridle(p, strap, nation === 'england' ? 0xb08d57 : STEEL);
  switch (nation) {
    case 'egypt': {
      drape(p, RigidPaint.Fixed, EG.secondary, { zc: -0.2, len: 0.7, a: 0.3, b: 0.31, to: 96, seg: 5 });
      drape(p, RigidPaint.Fixed, GOLD, { zc: -0.2, len: 0.72, a: 0.306, b: 0.316, from: 88, to: 97, seg: 1 }, { shine: 0.7 });
      // A tall plume on the poll in the player colour, in a gold socket.
      p.fixed(HB.Head, GOLD, cyl(0.025, 0.03, 0.08, 5, [0, 1.9, 0.95]), { shine: 0.8 });
      p.add(HB.Head, RigidPaint.Player, WHITE, cone(0.06, 0.34, 5, [0, 2.1, 0.92], [-12, 0, 0], [1, 1, 0.5]));
      p.add(HB.Head, RigidPaint.Player, 0xd0d0d0, cone(0.045, 0.26, 5, [0, 2.22, 0.88], [-22, 0, 0], [1, 1, 0.5]));
      break;
    }
    case 'england':
      for (const s of [1, -1]) p.fixed(HB.Body, 0xb08d57, ring(0.035, 0.008, [0.08 * s, 1.53, 0.4], [0, 0, 0], undefined, 3, 6), { shine: 0.8 });
      break;
    case 'japan':
      tassel(p, HB.Body, JP.primary, [0, 1.14, 0.87]);
      for (const s of [1, -1]) tassel(p, HB.Head, JP.primary, [0.085 * s, 1.41, 1.29], 0.09, 0.022);
      break;
  }
}
