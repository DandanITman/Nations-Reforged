// Low poly chariots (docs/GDD.md sections 3, 5.6 and 5.7, TECH 23.4): a two-wheeled car per nation
// with its pole, yoke, reins and driver, merged into one rigid model; the two horses are drawn apart.
// - Egypt: the light New Kingdom chariot: a D-shaped car with low siding on a rear axle, six-spoked
//   wheels, a bow case and a quiver slung on the sides, gold trim; the driver in a white kilt with a
//   broad collar and a black wig.
// - Britons: a car with arched wicker sides over a central axle, iron-tyred eight-spoked wheels; the
//   driver in a checked tunic and trousers, long hair and a torc.
// The player colour shows on the siding (Egypt), the wicker hoops (Britons) and the driver's sash.

import { fromKits, nationKit } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import { cordPath } from '../mount/loft';
import { buildRigid, RigidParts, type BuiltRigid } from '../mount/rigidBuild';
import { RigidPaint } from '../mount/rigidMaterial';
import { ball, box, cone, cyl, dome, ring, rod, sheet, slab, taper, type V3 } from '../visuals/shapes';
import {
  CHARIOT_DIMS,
  chariotJoints,
  CHB,
  DRIVER_HIP,
  DRIVER_NECK,
  DRIVER_SHOULDER,
  DRIVER_SHOULDER_X,
  type ChariotDims,
} from './chariotRig';

export interface ChariotModel {
  nation: NationId;
  dims: ChariotDims;
  built: BuiltRigid;
  /** Culling sphere of the whole chariot with its horses: centre z and radius (m). */
  centerZ: number;
  radius: number;
  /** Highest point of the car and driver (m), for sinking wrecks out of sight. */
  top: number;
}

interface Style {
  wood: number;
  trim: number;
  metal: number;
  leather: number;
  skin: number;
  hair: number;
  cloth: number;
  cloth2: number;
}

const STYLES: Record<NationId, Style> = fromKits<Style>({
  egypt: { wood: 0xb08850, trim: 0xd8a92c, metal: 0xc89a3a, leather: 0x8a3a24, skin: 0xa8704a, hair: 0x141210, cloth: 0xf0ead8, cloth2: 0x1f4e9c },
  england: { wood: 0x6a4a2c, trim: 0x3a3c40, metal: 0x3a3c40, leather: 0x5a3a22, skin: 0xe2b896, hair: 0x7a3a1c, cloth: 0x4e6a3a, cloth2: 0x8a6a3a },
  rome: { wood: 0x6a4a2c, trim: 0x7d1a1a, metal: 0xa8743a, leather: 0x5a3a22, skin: 0xd8a882, hair: 0x2a1c14, cloth: 0xe8dcc0, cloth2: 0x7d1a1a },
  japan: { wood: 0x1d1a1a, trim: 0xb02a20, metal: 0x34363a, leather: 0x6a2018, skin: 0xdcb089, hair: 0x17130f, cloth: 0x2a3654, cloth2: 0xb02a20 },
});

const WHITE = 0xffffff;
const WICKER = 0xa58450;
const TORC = 0xd8a92c;
const REIN = 0x2e2018;

/** Spoked wheel turning about x at (x, r, 0): tyre, felloe, spokes, hub. */
function wheel(p: RigidParts, bone: number, x: number, d: ChariotDims, s: Style, iron: boolean): void {
  const r = d.wheelR;
  const c: V3 = [x, r, 0];
  p.fixed(bone, iron ? s.metal : s.wood, ring(r - 0.02, 0.026, c, [-90, 90, 0], undefined, 3, 16), { shine: iron ? 0.4 : 0 });
  p.fixed(bone, s.wood, ring(r - 0.06, 0.028, c, [-90, 90, 0], undefined, 3, 16));
  for (let k = 0; k < d.spokes; k++) {
    const a = (k / d.spokes) * Math.PI * 2;
    const tip: V3 = [x, r + Math.cos(a) * (r - 0.06), Math.sin(a) * (r - 0.06)];
    // Seat spokes in the hub instead of stacking eight end caps on the axle.
    const root: V3 = [x, r + Math.cos(a) * .044, Math.sin(a) * .044];
    p.fixed(bone, s.wood, rod(root, tip, 0.016, 4));
  }
  p.fixed(bone, s.trim, cyl(0.06, 0.07, 0.18, 6, c, [0, 0, 90]), { shine: 0.5 });
}

/** Axle, pole curving up to the yoke, the yoke across both horses, reins from the yoke to the driver's hands. */
function running(p: RigidParts, d: ChariotDims, s: Style): void {
  const C = CHB.Car;
  const r = d.wheelR;
  p.fixed(C, s.wood, rod([-d.track - 0.08, r, 0], [d.track + 0.08, r, 0], 0.035, 6));
  const pole: V3[] = [
    [0, r - 0.02, d.floorBack + 0.04],
    [0, d.floorY - 0.06, d.floorFront],
    [0, d.floorY + 0.1, d.floorFront + 0.7],
    [0, d.yokeY - 0.12, d.yokeZ - 0.45],
    [0, d.yokeY - 0.04, d.yokeZ],
  ];
  for (let i = 0; i + 1 < pole.length; i++) p.fixed(C, s.wood, rod(pole[i]!, pole[i + 1]!, 0.034, 5, 0.03));
  // Yoke: bowed over the two necks, with the saddle pegs.
  const y = d.yokeY;
  const z = d.yokeZ;
  const yoke: V3[] = [
    [-0.66, y - 0.06, z],
    [-0.42, y + 0.02, z],
    [0, y - 0.02, z],
    [0.42, y + 0.02, z],
    [0.66, y - 0.06, z],
  ];
  for (let i = 0; i + 1 < yoke.length; i++) p.fixed(C, s.wood, rod(yoke[i]!, yoke[i + 1]!, 0.03, 5));
  p.fixed(C, s.trim, cyl(0.04, 0.04, 0.08, 6, [0, y - 0.02, z]), { shine: 0.5 });
}

/**
 * The driver's reins from his fists forward to the yoke. They hang on the car, not the arms: the
 * hands only give and take a little, while the far end must stay at the yoke.
 */
function reins(p: RigidParts, d: ChariotDims, side: number, fist: V3): void {
  const a: V3 = [d.horseX * side * 0.75, d.yokeY - 0.02, d.yokeZ - 0.05];
  p.fixed(CHB.Car, REIN, cordPath([fist, [fist[0] + (a[0] - fist[0]) * 0.4, fist[1] - 0.06, fist[2] + (a[2] - fist[2]) * 0.4], a], 0.009));
}

// ---------------------------------------------------------------- cars

function egyptCar(p: RigidParts, d: ChariotDims, s: Style): void {
  const C = CHB.Car;
  const f = d.floorY;
  const zc = d.floorBack + 0.26;
  const rz = d.floorFront - zc;
  const half = d.floorHalf;
  // D-shaped floor: flat at the back over the axle, round at the front.
  const outline: [number, number][] = [[-half, d.floorBack]];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI - (i / 8) * Math.PI;
    outline.push([Math.cos(a) * half, zc + Math.sin(a) * rz]);
  }
  outline.push([half, d.floorBack]);
  p.fixed(C, s.wood, slab(outline, 0.05, [0, f - 0.025, 0], [90, 0, 0]));
  // Siding round the front and sides: a player colour panel framed in gold, and the top rail on posts.
  const scaleZ = rz / half;
  p.add(C, RigidPaint.Player, WHITE, sheet(half, half, 0.26, 10, -90, 180, [0, f + 0.14, zc], undefined, [1, 1, scaleZ]), { double: true });
  p.fixed(C, s.trim, sheet(half + 0.006, half + 0.006, 0.04, 10, -90, 180, [0, f + 0.28, zc], undefined, [1, 1, scaleZ]), { double: true, shine: 0.7 });
  p.fixed(C, s.leather, sheet(half - 0.004, half - 0.004, 0.1, 10, -90, 180, [0, f + 0.03, zc], undefined, [1, 1, scaleZ]), { double: true });
  const top = f + d.rail;
  const rail: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    const a = Math.PI - (i / 8) * Math.PI;
    rail.push([Math.cos(a) * half, top - 0.04 * Math.abs(Math.cos(a)), zc + Math.sin(a) * rz]);
  }
  p.fixed(C, s.wood, cordPath(rail, 0.018, 4));
  for (const i of [0, 2, 4, 6, 8]) {
    const q = rail[i]!;
    p.fixed(C, s.wood, rod([q[0], f, q[2]], q, 0.015, 4));
  }
  for (const sd of [1, -1]) p.fixed(C, s.wood, rod([half * sd, f, d.floorBack + 0.02], [half * sd, top - 0.04, zc], 0.015, 4));
  // Bow case slung on the right side, a quiver crossing it; gold caps.
  p.fixed(C, s.leather, rod([-half - 0.06, f + 0.05, d.floorBack + 0.02], [-half - 0.03, f + 0.62, d.floorFront - 0.02], 0.05, 6, 0.075));
  p.fixed(C, s.trim, cone(0.075, 0.1, 6, [-half - 0.03, f + 0.68, d.floorFront], [32, 0, 0]), { shine: 0.7 });
  p.fixed(C, s.cloth2, rod([-half - 0.07, f + 0.1, zc + 0.16], [-half - 0.04, f + 0.5, d.floorBack + 0.12], 0.04, 6));
  running(p, d, s);
}

function britonCar(p: RigidParts, d: ChariotDims, s: Style): void {
  const C = CHB.Car;
  const f = d.floorY;
  const len = d.floorFront - d.floorBack;
  const mid = (d.floorFront + d.floorBack) / 2;
  p.fixed(C, s.wood, box(2 * d.floorHalf, 0.05, len, [0, f - 0.025, mid]));
  // Arched wicker sides: a hoop over each side, a wicker panel inside it, a player colour wrap on top.
  for (const sd of [1, -1]) {
    const x = d.floorHalf * sd;
    const arch: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      arch.push([x, f + Math.sin(a) * d.rail, mid - Math.cos(a) * (len / 2 - 0.04)]);
    }
    p.fixed(C, s.wood, cordPath(arch, 0.022, 4));
    p.add(C, RigidPaint.Player, WHITE, cordPath(arch.slice(3, 6), 0.03, 4));
    const panel: [number, number][] = arch.map((q): [number, number] => [q[2], q[1] - f]);
    p.fixed(C, WICKER, slab(panel, 0.025, [x, f, 0], [0, -90, 0]));
    for (let i = 1; i < 8; i++) {
      const q = arch[i]!;
      p.fixed(C, s.wood, rod([x, f, q[2]], q, 0.008, 3));
    }
  }
  // A low front board and a rail to hold.
  p.fixed(C, s.wood, box(2 * d.floorHalf, 0.16, 0.03, [0, f + 0.08, d.floorFront - 0.01]));
  p.fixed(C, s.wood, rod([-d.floorHalf, f + d.rail * 0.7, d.floorFront - 0.03], [d.floorHalf, f + d.rail * 0.7, d.floorFront - 0.03], 0.016, 4));
  running(p, d, s);
}

// ---------------------------------------------------------------- driver

/** The driver standing on the left of the car, leaning to the reins: body, head, arms and their reins. */
function driver(p: RigidParts, nation: NationId, d: ChariotDims, s: Style): void {
  const [dx, dz] = d.driver;
  const f = d.floorY;
  const hip = f + DRIVER_HIP;
  const D = CHB.Driver;
  // Legs, braced a little apart.
  for (const sd of [1, -1]) {
    const x = dx + 0.09 * sd;
    p.fixed(D, nation === 'egypt' ? s.skin : s.cloth2, rod([x, hip - 0.04, dz], [x + 0.02 * sd, f + 0.08, dz + 0.03 * sd], 0.055, 5, 0.045));
    p.fixed(D, nation === 'egypt' ? s.skin : s.leather, box(0.09, 0.07, 0.22, [x + 0.02 * sd, f + 0.035, dz + 0.05 + 0.03 * sd]));
  }
  // Torso and dress.
  const chest = nation === 'egypt' ? s.skin : s.cloth;
  p.fixed(D, chest, taper(0.3, 0.19, 0.36, 0.22, DRIVER_SHOULDER - DRIVER_HIP + 0.04, [dx, hip + (DRIVER_SHOULDER - DRIVER_HIP) / 2 + 0.02, dz]));
  if (nation === 'egypt') {
    p.fixed(D, s.cloth, taper(0.34, 0.24, 0.3, 0.2, 0.36, [dx, hip - 0.12, dz]));
    p.fixed(D, s.trim, cyl(0.2, 0.17, 0.05, 10, [dx, f + DRIVER_SHOULDER - 0.04, dz], undefined, [1, 1, 0.75]), { shine: 0.6 });
    p.fixed(D, s.cloth2, cyl(0.21, 0.18, 0.025, 10, [dx, f + DRIVER_SHOULDER - 0.09, dz], undefined, [1, 1, 0.75]));
  } else {
    p.fixed(D, s.cloth, taper(0.34, 0.24, 0.32, 0.22, 0.24, [dx, hip - 0.06, dz]));
  }
  p.add(D, RigidPaint.Player, WHITE, box(0.33, 0.06, 0.23, [dx, hip + 0.04, dz]));
  // Head: wig and fillet (Egypt), long hair (Britons), a top knot (Japan).
  const H = CHB.Head;
  const hy = f + DRIVER_NECK + 0.15;
  p.fixed(H, s.skin, cyl(0.05, 0.055, 0.1, 6, [dx, f + DRIVER_NECK + 0.03, dz]));
  p.fixed(H, s.skin, ball(0.11, [dx, hy, dz + 0.01], [1, 1.1, 1], 7, 5));
  if (nation === 'egypt') {
    p.fixed(H, s.hair, dome(0.125, [dx, hy - 0.01, dz - 0.01], [1, 1.25, 1.05], 8, 3));
    p.fixed(H, s.hair, box(0.24, 0.12, 0.08, [dx, hy - 0.08, dz - 0.07]));
    p.fixed(H, s.trim, cyl(0.128, 0.128, 0.025, 8, [dx, hy + 0.04, dz]), { shine: 0.7 });
  } else if (nation === 'england') {
    p.fixed(H, s.hair, dome(0.122, [dx, hy - 0.005, dz - 0.01], [1, 1.2, 1.05], 8, 3));
    p.fixed(H, s.hair, box(0.22, 0.24, 0.07, [dx, hy - 0.12, dz - 0.08]));
    p.fixed(H, s.hair, box(0.12, 0.025, 0.03, [dx, hy - 0.05, dz + 0.105]));
    p.fixed(H, TORC, ring(0.075, 0.012, [dx, f + DRIVER_NECK - 0.01, dz], [0, 0, 0], undefined, 3, 8), { shine: 0.8 });
  } else {
    p.fixed(H, s.hair, dome(0.118, [dx, hy, dz - 0.01], [1, 1.05, 1.05], 8, 3));
    p.fixed(H, s.hair, cyl(0.03, 0.03, 0.09, 5, [dx, hy + 0.14, dz - 0.03]));
  }
  // Arms reaching forward to the reins, elbows bent.
  for (const sd of [1, -1]) {
    const bone = sd > 0 ? CHB.ArmL : CHB.ArmR;
    const sh: V3 = [dx + DRIVER_SHOULDER_X * sd, f + DRIVER_SHOULDER, dz];
    const el: V3 = [dx + 0.22 * sd, f + DRIVER_SHOULDER - 0.26, dz + 0.1];
    const fist: V3 = [dx + 0.11 * sd, f + DRIVER_SHOULDER - 0.3, dz + 0.36];
    const sleeve = nation === 'egypt' ? s.skin : s.cloth;
    p.fixed(bone, sleeve, rod(sh, el, 0.045, 5, 0.04));
    p.fixed(bone, s.skin, rod(el, fist, 0.038, 5, 0.032));
    p.fixed(bone, s.skin, ball(0.04, fist, [1, 1, 1], 5, 4));
    reins(p, d, sd, fist);
  }
}

/** The merged car, wheels and driver of a nation's chariot. */
export function buildChariot(nation: NationId): ChariotModel {
  const kit = nationKit(nation);
  const d = CHARIOT_DIMS[nation];
  const s = STYLES[nation];
  const p = new RigidParts();
  if (kit === 'england') britonCar(p, d, s);
  else egyptCar(p, d, s);
  wheel(p, CHB.WheelL, d.track, d, s, kit !== 'egypt');
  wheel(p, CHB.WheelR, -d.track, d, s, kit !== 'egypt');
  driver(p, kit, d, s);
  const built = buildRigid(p.list, chariotJoints(d));
  // Horses reach from the car's back to their noses, about 1.4 m past their seat point.
  const z0 = built.min[2];
  const z1 = d.horseZ + 1.45;
  const centerZ = (z0 + z1) / 2;
  const hx = Math.max(built.max[0], d.horseX + 0.35);
  return { nation, dims: d, built, centerZ, radius: Math.hypot((z1 - z0) / 2, hx, 1.1) + 0.2, top: built.max[1] };
}
