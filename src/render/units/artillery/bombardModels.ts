// Bombards (docs/GDD.md 5.5 to 5.7, docs/TECH.md 23.4): the Japanese ozutsu on a sledge bed, the
// Mamluk midfa on a heavy wheeled carriage, and an iron hoop-and-stave bombard on a timber cradle with
// a backstop (England in navy and red, Byzantium in red and gold). Barrels are big-bored and dark at the mouth so they read as bombards, not
// field guns. Authored deployed, muzzle toward +z.

import { NATIONS } from '../../../data/nations';
import { RigidParts } from '../mount/rigidBuild';
import { ball, box, cyl, disc, ring, type V3 } from '../visuals/shapes';
import {
  band,
  banner,
  barrel,
  beam,
  BRONZE,
  cheeks,
  DARK_OAK,
  engineJoints,
  IRON,
  OAK,
  paint,
  pennant,
  ROPE,
  solidWheel,
  spokedWheel,
  stripes,
} from './partKit';
import { EB, ENGINE_BONES, type EngineMeta } from './rig';

const BORE = 0x0e0c0a;

// ---------------------------------------------------------------- Ozutsu (Japan)

export function ozutsu(p: RigidParts): EngineMeta {
  const red = NATIONS.japan.primary;
  const lacquer = 0x1b1718;
  const darkBronze = 0x4d3f2a;
  const ty = 0.88;
  const trunnion: V3 = [0, ty, 0];
  // Sledge bed: runners with upturned noses, a heavy box bed, saddles and a breech wedge.
  for (const s of [1, -1]) {
    paint(p, EB.Frame, DARK_OAK, beam([0.42 * s, 0.07, 1.25], [0.42 * s, 0.07, -1.45], 0.13, 0.14));
    paint(p, EB.Frame, DARK_OAK, beam([0.42 * s, 0.07, 1.23], [0.42 * s, 0.22, 1.45], 0.13, 0.12));
    paint(p, EB.Frame, lacquer, box(0.012, 0.3, 2.0, [0.497 * s, 0.35, -0.15]), 0.4);
    paint(p, EB.Frame, red, box(0.012, 0.04, 2.0, [0.497 * s, 0.5, -0.15]), 0.3);
  }
  paint(p, EB.Frame, DARK_OAK, box(0.98, 0.42, 2.3, [0, 0.35, -0.15]));
  for (const z of [0.55, -0.45]) paint(p, EB.Frame, OAK, box(0.8, 0.2, 0.22, [0, 0.62, z]));
  paint(p, EB.Frame, OAK, box(0.3, 0.12, 0.4, [0, 0.62, -0.95]));
  stripes(p, EB.Frame, 0.49, 0.9, 0.57, -1.2, 0.57, 0.03);
  banner(p, EB.Frame, -0.42, 0.56, -1.22, 2.1, 0.3, 0.95, lacquer);

  // Barrel: dark bronze, reinforce bands, flared muzzle, a black bore and rope lashings.
  barrel(
    p,
    EB.Main,
    darkBronze,
    ty,
    [
      [-0.85, 0.08],
      [-0.82, 0.22],
      [-0.45, 0.24],
      [-0.43, 0.27],
      [-0.37, 0.24],
      [0.3, 0.24],
      [0.32, 0.27],
      [0.38, 0.24],
      [1.2, 0.25],
      [1.24, 0.3],
      [1.48, 0.32],
      [1.52, 0.29],
    ],
    0.55,
    10,
  );
  paint(p, EB.Main, BORE, disc(0.18, 0.02, 10, [0, ty, 1.53]));
  paint(p, EB.Main, darkBronze, ball(0.07, [0, ty, -0.9], undefined, 6, 4), 0.55);
  paint(p, EB.Main, 0xb8923e, ring(0.07, 0.016, [0, ty + 0.255, 0.0], [0, 0, 0], undefined, 3, 8), 0.8);
  for (const z of [0.55, -0.45]) paint(p, EB.Main, ROPE, band(0.265, 0.028, ty, z));
  paint(p, EB.Main, darkBronze, cyl(0.04, 0.04, 0.6, 6, [0, ty, 0], [0, 0, 90]), 0.55);

  return {
    wheelR: 0,
    halfTrack: 0.42,
    axleZ: 0,
    axle2: null,
    trail: false,
    trailZ: -1.45,
    trunnion,
    muzzle: [0, ty, 1.52],
    rig: { kind: 'bombard', kick: 1.4 },
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], { [EB.Main]: trunnion }),
    reach: [],
  };
}

// ---------------------------------------------------------------- Midfa (Egypt)

export function midfa(p: RigidParts): EngineMeta {
  const r = 0.68;
  const track = 0.74;
  const ty = 1.08;
  const blue = NATIONS.egypt.secondary;
  const gold = NATIONS.egypt.primary;
  const wood = 0x4e2a1a;
  const trunnion: V3 = [0, ty, 0];
  // Big bronze barrel: a narrow powder chamber, a fat body, raised bands and a flared mouth.
  barrel(
    p,
    EB.Main,
    BRONZE,
    ty,
    [
      [-1.05, 0.06],
      [-1.0, 0.2],
      [-0.45, 0.21],
      [-0.42, 0.26],
      [-0.36, 0.33],
      [-0.3, 0.36],
      [-0.24, 0.32],
      [0.6, 0.31],
      [0.63, 0.35],
      [0.69, 0.31],
      [1.4, 0.3],
      [1.5, 0.37],
      [1.72, 0.4],
      [1.78, 0.36],
    ],
    0.85,
    10,
  );
  paint(p, EB.Main, BORE, disc(0.24, 0.02, 10, [0, ty, 1.79]));
  paint(p, EB.Main, BRONZE, cyl(0.06, 0.06, 0.88, 6, [0, ty, 0], [0, 0, 90]), 0.85);
  for (const z of [-0.05, 0.4]) paint(p, EB.Main, gold, ring(0.07, 0.018, [0, ty + 0.33, z], [-90, 90, 0], undefined, 3, 6), 0.85);
  paint(p, EB.Main, blue, band(0.315, 0.025, ty, 1.05), 0.3);
  paint(p, EB.Main, gold, band(0.215, 0.02, ty, -0.75), 0.8);

  // Heavy carriage: wide cheeks to the trail, lapis panels, gold straps and a crescent finial.
  cheeks(
    p,
    EB.Frame,
    0.42,
    [
      [1.1, 0.5],
      [1.08, -0.05],
      [0.98, -0.3],
      [0.62, -1.35],
      [0.42, -1.35],
      [0.56, -0.2],
      [0.56, 0.5],
    ],
    wood,
    0.09,
  );
  for (const s of [1, -1]) {
    paint(p, EB.Frame, blue, box(0.012, 0.22, 0.36, [0.47 * s, 0.86, 0.12]));
    paint(p, EB.Frame, blue, box(0.012, 0.16, 0.5, [0.47 * s, 0.72, -0.62], [-17, 0, 0]));
    for (const [z, y] of [
      [0.3, 0.83],
      [-0.25, 0.78],
      [-0.8, 0.62],
    ] as const) {
      paint(p, EB.Frame, gold, box(0.1, 0.4, 0.04, [0.42 * s, y, z], [z < 0 ? -17 : 0, 0, 0]), 0.8);
    }
    paint(p, EB.Frame, gold, box(0.1, 0.04, 0.2, [0.42 * s, 1.12, 0]), 0.8);
  }
  paint(p, EB.Frame, wood, box(0.62, 0.13, 1.45, [0, 0.36, -1.55], [-17, 0, 0]));
  paint(p, EB.Frame, blue, box(0.4, 0.02, 1.0, [0, 0.44, -1.5], [-17, 0, 0]));
  paint(p, EB.Frame, wood, box(0.9, 0.13, 0.13, [0, 0.68, 0.36]));
  paint(p, EB.Frame, wood, box(0.9, 0.11, 0.13, [0, 0.66, -0.85]));
  paint(p, EB.Frame, wood, box(1.5, 0.15, 0.16, [0, r, 0]));
  paint(p, EB.Frame, gold, ring(0.09, 0.02, [0, 0.43, -2.2], [-90, 0, 0], undefined, 3, 8), 0.85);
  paint(p, EB.Frame, IRON, ring(0.08, 0.022, [0, 0.13, -2.24], [0, 0, 0], undefined, 3, 8), 0.5);
  stripes(p, EB.Frame, 0.475, 0.42, 1.1, -0.95, 0.66, 0.045);
  pennant(p, EB.Frame, -0.47, 0.66, -0.9, 1.45, wood, 1.2);
  spokedWheel(p, EB.WheelL, track, r, OAK, gold, 10);
  spokedWheel(p, EB.WheelR, -track, r, OAK, gold, 10);

  return {
    wheelR: r,
    halfTrack: track,
    axleZ: 0,
    axle2: null,
    trail: true,
    trailZ: -2.25,
    trunnion,
    muzzle: [0, ty, 1.78],
    rig: { kind: 'bombard', kick: 1.5 },
    joints: engineJoints(ENGINE_BONES, [0, r, 0], {
      [EB.Main]: trunnion,
      [EB.WheelL]: [track, r, 0],
      [EB.WheelR]: [-track, r, 0],
    }),
    reach: [],
  };
}

// ---------------------------------------------------------------- Bombard (England, Byzantium)

export function bombard(p: RigidParts, nation: 'england' | 'rome' = 'england'): EngineMeta {
  const r = 0.3;
  const track = 0.62;
  const z1 = 0.55;
  const z2 = -1.05;
  const rome = nation === 'rome';
  // Backstop panel and its band; the side straps and breech rings (gold on the Byzantine piece).
  const navy = rome ? NATIONS.rome.primary : NATIONS.england.secondary;
  const red = rome ? NATIONS.rome.secondary : NATIONS.england.primary;
  const strap = rome ? NATIONS.rome.secondary : IRON;
  const strapShine = rome ? 0.8 : 0.4;
  const by = 0.92;
  const pivot: V3 = [0, by, -0.75];
  // Timber cradle: three long beams on two axles, transoms, side chocks and a staked backstop.
  for (const x of [-0.36, 0, 0.36]) paint(p, EB.Frame, OAK, box(0.26, 0.24, 2.9, [x, 0.42, -0.15]));
  for (const z of [z1, z2]) paint(p, EB.Frame, DARK_OAK, box(1.3, 0.1, 0.1, [0, r, z]));
  for (const z of [1.2, 0.1, -1.0]) paint(p, EB.Frame, DARK_OAK, box(1.0, 0.12, 0.16, [0, 0.58, z]));
  for (const s of [1, -1]) paint(p, EB.Frame, OAK, box(0.12, 0.34, 1.9, [0.47 * s, 0.71, 0.2]));
  paint(p, EB.Frame, OAK, box(1.05, 0.75, 0.32, [0, 0.82, -1.5]));
  paint(p, EB.Frame, navy, box(0.9, 0.5, 0.02, [0, 0.86, -1.67]));
  paint(p, EB.Frame, red, box(0.9, 0.1, 0.022, [0, 0.86, -1.672]));
  for (const s of [1, -1]) {
    paint(p, EB.Frame, OAK, beam([0.38 * s, 0.95, -1.62], [0.42 * s, 0.0, -2.15], 0.1, 0.1));
    paint(p, EB.Frame, strap, box(0.06, 0.06, 2.0, [0.5 * s, 0.56, -0.15]), strapShine);
  }
  stripes(p, EB.Frame, 0.535, 1.2, 0.86, -0.75, 0.86, 0.035);
  pennant(p, EB.Frame, -0.45, 1.2, -1.55, 1.3, OAK, 1.1);
  for (const [bone, x, z] of [
    [EB.WheelL, track, z1],
    [EB.WheelR, -track, z1],
    [EB.WheelL2, track, z2],
    [EB.WheelR2, -track, z2],
  ] as const) {
    solidWheel(p, bone, x, r, 0.12, DARK_OAK, IRON, r, z);
  }

  // Barrel: a narrow chamber behind a wide hooped tube, lifting rings, a black bore.
  barrel(
    p,
    EB.Main,
    IRON,
    by,
    [
      [-1.38, 0.1],
      [-1.35, 0.26],
      [-0.52, 0.27],
      [-0.5, 0.31],
      [-0.47, 0.2],
      [-0.45, 0.38],
      [1.85, 0.38],
      [1.88, 0.42],
      [1.93, 0.42],
    ],
    0.35,
    10,
  );
  for (let i = 0; i < 8; i++) paint(p, EB.Main, 0x2b2c30, band(0.385, 0.035, by, -0.3 + i * 0.28), 0.35);
  for (const z of [-1.1, -0.75]) paint(p, EB.Main, strap, band(0.27, 0.03, by, z), rome ? strapShine : 0.35);
  if (rome) paint(p, EB.Main, strap, band(0.42, 0.03, by, 1.8), strapShine);
  for (const z of [-0.95, 0.9]) paint(p, EB.Main, IRON, ring(0.08, 0.018, [0, by + (z < 0 ? 0.27 : 0.38), z], [-90, 90, 0], undefined, 3, 6), 0.4);
  paint(p, EB.Main, BORE, disc(0.27, 0.02, 10, [0, by, 1.94]));

  return {
    wheelR: r,
    halfTrack: track,
    axleZ: z1,
    axle2: { z: z2, r, half: track },
    trail: false,
    trailZ: -2.15,
    trunnion: pivot,
    muzzle: [0, by, 1.93],
    rig: { kind: 'bombard', kick: 1.3 },
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: pivot,
      [EB.WheelL]: [track, r, z1],
      [EB.WheelR]: [-track, r, z1],
      [EB.WheelL2]: [track, r, z2],
      [EB.WheelR2]: [-track, r, z2],
    }),
    reach: [],
  };
}
