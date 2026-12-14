// Bolt throwers (docs/GDD.md 5.5 and 5.7, docs/TECH.md 23.4): the Japanese oyumi, a great crossbow
// on a sledge trestle, a Roman-style ballista on a two-wheeled cart (England), and the Roman scorpio
// on a tripod stand. All are authored relaxed (string straight across the tips) with the stock
// level; the loaded bolt sits at full draw.

import { NATIONS } from '../../../data/nations';
import { RigidParts } from '../mount/rigidBuild';
import { ball, box, chain, cone, cyl, rod, slab, type V3 } from '../visuals/shapes';
import {
  banner,
  beam,
  BRONZE,
  DARK_OAK,
  engineJoints,
  IRON,
  OAK,
  paint,
  pennant,
  player,
  rope,
  spokedWheel,
  stripes,
} from './partKit';
import { EB, ENGINE_BONES, type BoltRig, type EngineMeta } from './rig';

const LACQUER = 0x1b1718;
const SINEW = 0x3d3024;
const HEMP = 0xd8c9a0;
const FLETCH = 0xe8e2d0;

/** A bolt lying along +z with its nock at (0, y, z0): shaft, iron head and two crossed vanes. */
function bolt(p: RigidParts, y: number, z0: number, len: number, r: number, shaft: number): void {
  paint(p, EB.Shot, shaft, rod([0, y, z0], [0, y, z0 + len], r, 5));
  paint(p, EB.Shot, IRON, cone(r * 2.2, 0.17, 4, [0, y, z0 + len + 0.07], [90, 0, 0]), 0.5);
  paint(p, EB.Shot, FLETCH, box(r * 6, 0.004, 0.2, [0, y, z0 + 0.16]));
  paint(p, EB.Shot, FLETCH, box(0.004, r * 6, 0.2, [0, y, z0 + 0.16]));
}

/** Windlass across the stock at `at`: a drum with crossed handspikes at each end. */
function windlass(p: RigidParts, at: V3, half: number, spoke: number, wood: number): void {
  paint(p, EB.Winch, wood, cyl(0.065, 0.065, 2 * half, 6, at, [0, 0, 90]));
  for (const s of [1, -1]) {
    const x = at[0] + s * half;
    for (let k = 0; k < 2; k++) paint(p, EB.Winch, wood, box(0.04, 2 * spoke, 0.04, [x, at[1], at[2]], [k * 90, 0, 0]));
    paint(p, EB.Winch, IRON, cyl(0.075, 0.075, 0.05, 6, [x - s * 0.04, at[1], at[2]], [0, 0, 90]), 0.4);
  }
}

// ---------------------------------------------------------------- Oyumi (Japan)

export function oyumi(p: RigidParts): EngineMeta {
  const red = NATIONS.japan.primary;
  const pivot: V3 = [0, 1.06, -0.15];
  // Sledge: two runners with upturned noses, sleepers, and a trestle of two A-frames.
  for (const s of [1, -1]) {
    paint(p, EB.Frame, DARK_OAK, beam([0.45 * s, 0.07, 1.0], [0.45 * s, 0.07, -1.3], 0.12, 0.14));
    paint(p, EB.Frame, DARK_OAK, beam([0.45 * s, 0.07, 0.98], [0.45 * s, 0.22, 1.2], 0.12, 0.12));
  }
  for (const z of [0.6, -0.15, -0.9]) paint(p, EB.Frame, DARK_OAK, box(1.05, 0.08, 0.14, [0, 0.18, z]));
  for (const z of [0.12, -0.42]) {
    for (const s of [1, -1]) paint(p, EB.Frame, LACQUER, beam([0.42 * s, 0.2, z], [0.1 * s, 0.98, z], 0.08, 0.08), 0.3);
    paint(p, EB.Frame, LACQUER, box(0.5, 0.08, 0.1, [0, 0.99, z]), 0.3);
    paint(p, EB.Frame, red, box(0.64, 0.06, 0.07, [0, 0.55, z]), 0.3);
  }
  for (const s of [1, -1]) paint(p, EB.Frame, LACQUER, box(0.06, 0.06, 0.66, [0.1 * s, 1.0, -0.15]), 0.3);
  banner(p, EB.Frame, -0.45, 0.14, -1.18, 2.3, 0.3, 0.95, LACQUER);

  // Stock: a long lacquered beam with a groove, rattan bands and player stripes.
  paint(p, EB.Main, LACQUER, box(0.18, 0.14, 2.5, [0, 1.13, -0.2]), 0.35);
  for (const s of [1, -1]) paint(p, EB.Main, 0x5a4632, box(0.025, 0.025, 2.3, [0.05 * s, 1.21, -0.25]));
  for (const z of [0.6, -0.5, -1.15]) paint(p, EB.Main, red, box(0.19, 0.15, 0.05, [0, 1.13, z]), 0.3);
  stripes(p, EB.Main, 0.093, 0.4, 1.13, -1.0, 1.13, 0.03);
  for (const s of [1, -1]) paint(p, EB.Main, LACQUER, box(0.06, 0.12, 0.2, [0.12 * s, 1.24, 0.92]), 0.35);
  paint(p, EB.Main, IRON, box(0.03, 0.14, 0.05, [0, 1.0, -0.35]), 0.4);

  // Bow: laminated bamboo limbs with recurved tips, bound in red rattan.
  const y = 1.25;
  const root: V3 = [0.12, y, 0.92];
  const curve: V3[] = [
    [0, 0, 0],
    [0.35, 0, 0.04],
    [0.75, 0, 0.1],
    [1.12, 0, 0.16],
    [1.36, 0, 0.17],
    [1.42, 0, 0.12],
  ];
  for (const [bone, s] of [
    [EB.LimbL, 1],
    [EB.LimbR, -1],
  ] as const) {
    const pts = curve.map(([cx, cy, cz]) => [s * (root[0] + cx), y + cy, root[2] + cz] as V3);
    paint(p, bone, 0x2a1f18, chain(pts, 0.05, 0.024, 5), 0.4);
    for (const k of [1, 3]) paint(p, bone, red, ball(0.05 - k * 0.006, pts[k]!, [1.2, 1, 1.2], 6, 3), 0.3);
  }
  const tip: V3 = [root[0] + 1.42, y, root[2] + 0.12];
  for (const [bone, s] of [
    [EB.CordL, 1],
    [EB.CordR, -1],
  ] as const) {
    paint(p, bone, HEMP, rope([s * tip[0], y, tip[2]], [0, y, tip[2]], 0.014));
  }

  // Slider with its iron claw, the windlass at the rear, the loaded bolt.
  const nockZ = tip[2];
  const drawZ = -0.25;
  paint(p, EB.Slider, OAK, box(0.1, 0.06, 0.3, [0, 1.235, nockZ - 0.17]));
  paint(p, EB.Slider, IRON, box(0.08, 0.05, 0.04, [0, 1.27, nockZ - 0.02]), 0.5);
  const winch: V3 = [0, 1.13, -1.32];
  windlass(p, winch, 0.3, 0.26, OAK);
  for (const s of [1, -1]) paint(p, EB.Main, LACQUER, box(0.04, 0.16, 0.12, [0.11 * s, 1.13, -1.32]), 0.35);
  bolt(p, 1.24, drawZ, 1.3, 0.024, 0x8a6a3e);

  const rig: BoltRig = { kind: 'bolt', pivot, root, tip, bend: 0.4, stringY: y, nockZ, drawZ, winch, turns: 3 };
  return {
    wheelR: 0,
    halfTrack: 0.45,
    axleZ: 0,
    axle2: null,
    trail: false,
    trailZ: -1.3,
    trunnion: pivot,
    muzzle: [0, y, 1.1],
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: pivot,
      [EB.LimbL]: root,
      [EB.LimbR]: [-root[0], root[1], root[2]],
      [EB.CordL]: tip,
      [EB.CordR]: [-tip[0], tip[1], tip[2]],
      [EB.Slider]: [0, y, nockZ],
      [EB.Shot]: [0, y, drawZ],
      [EB.Winch]: winch,
    }),
    reach: [],
  };
}

// ---------------------------------------------------------------- Ballista (England, Roman style)

export function ballista(p: RigidParts): EngineMeta {
  const r = 0.55;
  const track = 0.78;
  const red = NATIONS.england.primary;
  const navy = NATIONS.england.secondary;
  const pivot: V3 = [0, 1.38, -0.25];
  // Cart: side beams, deck, axle, two shafts down to the ground behind (the trail).
  for (const s of [1, -1]) {
    paint(p, EB.Frame, OAK, beam([0.5 * s, 0.74, 0.85], [0.5 * s, 0.74, -1.25], 0.1, 0.14));
    paint(p, EB.Frame, red, box(0.02, 0.1, 1.9, [0.556 * s, 0.74, -0.2]));
    paint(p, EB.Frame, OAK, beam([0.42 * s, 0.74, -1.2], [0.12 * s, 0.07, -2.3], 0.09, 0.09));
    paint(p, EB.Frame, OAK, box(0.12, 0.2, 0.24, [0.5 * s, 0.64, 0]));
  }
  paint(p, EB.Frame, OAK, box(1.1, 0.05, 2.1, [0, 0.835, -0.2]));
  paint(p, EB.Frame, OAK, box(1.72, 0.12, 0.12, [0, r, 0]));
  paint(p, EB.Frame, OAK, box(0.36, 0.08, 0.1, [0, 0.07, -2.28]));
  paint(p, EB.Frame, IRON, cyl(0.06, 0.06, 0.04, 6, [0, 0.07, -2.34], [90, 0, 0]), 0.4);
  stripes(p, EB.Frame, 0.565, 0.75, 0.82, -1.15, 0.82, 0.035);
  // Pedestal with braces and a yoke carrying the stock.
  paint(p, EB.Frame, OAK, box(0.18, 0.44, 0.18, [0, 1.06, -0.25]));
  for (const s of [1, -1]) {
    paint(p, EB.Frame, OAK, beam([0.34 * s, 0.86, -0.25], [0.07 * s, 1.16, -0.25], 0.05, 0.05));
    paint(p, EB.Frame, OAK, beam([0, 0.86, -0.25 + 0.34 * s], [0, 1.16, -0.25 + 0.07 * s], 0.05, 0.05));
  }
  paint(p, EB.Frame, BRONZE, box(0.36, 0.06, 0.12, [0, 1.3, -0.25]), 0.7);
  for (const s of [1, -1]) paint(p, EB.Frame, BRONZE, box(0.05, 0.14, 0.12, [0.15 * s, 1.37, -0.25]), 0.7);
  pennant(p, EB.Frame, -0.5, 0.83, -1.15, 1.35, OAK);

  // Stock (case) with a groove, the spring frame (capitulum) at its front.
  const y = 1.585;
  paint(p, EB.Main, OAK, box(0.16, 0.12, 2.35, [0, 1.46, -0.2]));
  for (const s of [1, -1]) paint(p, EB.Main, BRONZE, box(0.03, 0.03, 2.2, [0.055 * s, 1.535, -0.2]), 0.7);
  for (const s of [1, -1]) paint(p, EB.Main, red, box(0.012, 0.08, 1.6, [0.086 * s, 1.46, -0.45]));
  const fz = 0.72;
  paint(p, EB.Main, red, box(0.84, 0.08, 0.16, [0, 1.97, fz]));
  paint(p, EB.Main, red, box(0.84, 0.08, 0.16, [0, 1.19, fz]));
  for (const s of [1, -1]) {
    paint(p, EB.Main, red, box(0.06, 0.74, 0.14, [0.12 * s, 1.58, fz]));
    paint(p, EB.Main, SINEW, cyl(0.075, 0.075, 0.72, 6, [0.28 * s, y, fz]));
    for (const wy of [1.935, 1.235]) paint(p, EB.Main, BRONZE, cyl(0.11, 0.11, 0.05, 8, [0.28 * s, wy, fz]), 0.8);
    paint(p, EB.Main, IRON, box(0.03, 0.03, 0.26, [0.28 * s, 1.97, fz]), 0.4);
  }
  paint(p, EB.Main, navy, box(0.5, 0.05, 0.12, [0, 2.03, fz]));

  // Torsion arms from the spring skeins, tipped with bronze knobs.
  const root: V3 = [0.28, y, fz];
  const relax = (12 * Math.PI) / 180;
  const armLen = 0.72;
  const tip: V3 = [root[0] + armLen * Math.cos(relax), y, root[2] + armLen * Math.sin(relax)];
  for (const [bone, s] of [
    [EB.LimbL, 1],
    [EB.LimbR, -1],
  ] as const) {
    paint(p, bone, OAK, rod([s * root[0], y, root[2]], [s * tip[0], y, tip[2]], 0.045, 5, 0.03));
    paint(p, bone, BRONZE, ball(0.04, [s * tip[0], y, tip[2]], undefined, 6, 4), 0.8);
  }
  for (const [bone, s] of [
    [EB.CordL, 1],
    [EB.CordR, -1],
  ] as const) {
    paint(p, bone, SINEW, rope([s * tip[0], y, tip[2]], [0, y, tip[2]], 0.016));
  }

  const nockZ = tip[2];
  const drawZ = -0.4;
  paint(p, EB.Slider, OAK, box(0.12, 0.07, 0.34, [0, 1.555, nockZ - 0.18]));
  paint(p, EB.Slider, BRONZE, box(0.1, 0.06, 0.05, [0, 1.6, nockZ - 0.02]), 0.7);
  const winch: V3 = [0, 1.44, -1.2];
  windlass(p, winch, 0.25, 0.25, OAK);
  for (const s of [1, -1]) paint(p, EB.Main, BRONZE, box(0.04, 0.16, 0.12, [0.1 * s, 1.44, -1.2]), 0.7);
  bolt(p, 1.56, drawZ, 1.2, 0.022, 0x9b7b4c);

  spokedWheel(p, EB.WheelL, track, r, OAK, BRONZE, 8);
  spokedWheel(p, EB.WheelR, -track, r, OAK, BRONZE, 8);
  // A player colour cloth tied to the spring frame, so the piece reads at a distance.
  player(p, EB.Main, box(0.5, 0.18, 0.02, [0, 1.84, fz + 0.09]));

  const rig: BoltRig = { kind: 'bolt', pivot, root, tip, bend: (52 * Math.PI) / 180, stringY: y, nockZ, drawZ, winch, turns: 3 };
  return {
    wheelR: r,
    halfTrack: track,
    axleZ: 0,
    axle2: null,
    trail: true,
    trailZ: -2.3,
    trunnion: pivot,
    muzzle: [0, y, 1.0],
    rig,
    joints: engineJoints(ENGINE_BONES, [0, r, 0], {
      [EB.Main]: pivot,
      [EB.WheelL]: [track, r, 0],
      [EB.WheelR]: [-track, r, 0],
      [EB.LimbL]: root,
      [EB.LimbR]: [-root[0], root[1], root[2]],
      [EB.CordL]: tip,
      [EB.CordR]: [-tip[0], tip[1], tip[2]],
      [EB.Slider]: [0, y, nockZ],
      [EB.Shot]: [0, y, drawZ],
      [EB.Winch]: winch,
    }),
    reach: [],
  };
}

// ---------------------------------------------------------------- Scorpio (Rome)

/** Front shield of the scorpio: a plate with an arched top, `w` wide, sides `h` high, apex `rise` above them. */
function arch(w: number, h: number, rise: number): [number, number][] {
  const out: [number, number][] = [
    [-w / 2, 0],
    [w / 2, 0],
  ];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI;
    out.push([(Math.cos(a) * w) / 2, h + Math.sin(a) * rise]);
  }
  return out;
}

export function scorpio(p: RigidParts): EngineMeta {
  const red = NATIONS.rome.primary;
  const pivot: V3 = [0, 1.36, -0.2];
  // Tripod stand: a column on three splayed legs, a bronze collar and the swivel head (carchesium).
  const hub: V3 = [0, 0.66, -0.2];
  for (const foot of [
    [0, 0.04, 0.62],
    [0.6, 0.04, -0.72],
    [-0.6, 0.04, -0.72],
  ] as const) {
    paint(p, EB.Frame, OAK, beam(hub, [foot[0], foot[1], foot[2]], 0.08, 0.08));
    paint(p, EB.Frame, IRON, box(0.14, 0.06, 0.14, [foot[0], 0.03, foot[2]]), 0.4);
  }
  // Low ties between the legs keep the stand square.
  for (const s of [1, -1]) paint(p, EB.Frame, OAK, beam([0, 0.3, 0.22], [0.33 * s, 0.3, -0.48], 0.045, 0.045));
  paint(p, EB.Frame, OAK, beam([0.33, 0.3, -0.48], [-0.33, 0.3, -0.48], 0.045, 0.045));
  paint(p, EB.Frame, OAK, cyl(0.075, 0.09, 0.62, 6, [0, 0.95, -0.2]));
  paint(p, EB.Frame, BRONZE, cyl(0.1, 0.1, 0.08, 8, [0, 0.68, -0.2]), 0.75);
  paint(p, EB.Frame, BRONZE, cyl(0.09, 0.08, 0.1, 8, [0, 1.26, -0.2]), 0.75);
  paint(p, EB.Frame, BRONZE, box(0.26, 0.05, 0.1, [0, 1.32, -0.2]), 0.75);
  for (const s of [1, -1]) paint(p, EB.Frame, BRONZE, box(0.04, 0.12, 0.1, [0.11 * s, 1.38, -0.2]), 0.75);
  pennant(p, EB.Frame, -0.6, 0.06, -0.72, 1.55, OAK);

  // Short stock with a bronze-lined groove and red side panels.
  const y = 1.585;
  paint(p, EB.Main, OAK, box(0.15, 0.12, 1.75, [0, 1.46, -0.175]));
  for (const s of [1, -1]) paint(p, EB.Main, BRONZE, box(0.03, 0.03, 1.65, [0.055 * s, 1.535, -0.2]), 0.7);
  for (const s of [1, -1]) paint(p, EB.Main, red, box(0.012, 0.08, 1.2, [0.081 * s, 1.46, -0.35]));
  paint(p, EB.Main, BRONZE, box(0.17, 0.14, 0.06, [0, 1.46, -1.02]), 0.7);

  // Spring frame (capitulum): two upright half-frames, each with a sinew skein between bronze
  // washers capped top and bottom, joined by cross bars above and below the groove.
  const fz = 0.6;
  const sx = 0.25;
  for (const s of [1, -1]) {
    const x = sx * s;
    for (const by of [1.95, 1.22]) paint(p, EB.Main, OAK, box(0.38, 0.08, 0.16, [x, by, fz]));
    for (const px of [0.1, 0.4]) paint(p, EB.Main, OAK, box(0.06, 0.66, 0.14, [px * s, y, fz]));
    paint(p, EB.Main, SINEW, cyl(0.065, 0.065, 0.7, 6, [x, y, fz]));
    for (const [wy, cy] of [
      [2.02, 2.08],
      [1.15, 1.09],
    ] as const) {
      paint(p, EB.Main, BRONZE, cyl(0.1, 0.1, 0.06, 8, [x, wy, fz]), 0.85);
      paint(p, EB.Main, BRONZE, cyl(cy > wy ? 0.05 : 0.075, cy > wy ? 0.075 : 0.05, 0.06, 8, [x, cy, fz]), 0.85);
    }
    paint(p, EB.Main, IRON, box(0.03, 0.03, 0.24, [x, 2.12, fz]), 0.4);
  }
  for (const by of [1.95, 1.22]) paint(p, EB.Main, OAK, box(0.2, 0.07, 0.12, [0, by, fz]));

  // Small arched front shield: a bronze plate with the player colour on its face and a window for
  // the bolt.
  const sz = fz + 0.18;
  paint(p, EB.Main, BRONZE, slab(arch(0.86, 0.66, 0.2), 0.025, [0, 1.13, sz]), 0.7);
  player(p, EB.Main, slab(arch(0.74, 0.6, 0.15), 0.01, [0, 1.17, sz + 0.016]));
  paint(p, EB.Main, 0x1a1410, box(0.18, 0.14, 0.02, [0, 1.565, sz + 0.02]));
  paint(p, EB.Main, BRONZE, box(0.24, 0.03, 0.03, [0, 1.65, sz + 0.025]), 0.7);
  paint(p, EB.Main, BRONZE, ball(0.04, [0, 1.94, sz + 0.03], undefined, 6, 4), 0.8);

  // Torsion arms from the skeins, tipped with bronze knobs.
  const root: V3 = [sx, y, fz];
  const relax = (12 * Math.PI) / 180;
  const armLen = 0.62;
  const tip: V3 = [root[0] + armLen * Math.cos(relax), y, root[2] + armLen * Math.sin(relax)];
  for (const [bone, s] of [
    [EB.LimbL, 1],
    [EB.LimbR, -1],
  ] as const) {
    paint(p, bone, OAK, rod([s * root[0], y, root[2]], [s * tip[0], y, tip[2]], 0.04, 5, 0.026));
    paint(p, bone, BRONZE, ball(0.036, [s * tip[0], y, tip[2]], undefined, 6, 4), 0.8);
  }
  for (const [bone, s] of [
    [EB.CordL, 1],
    [EB.CordR, -1],
  ] as const) {
    paint(p, bone, SINEW, rope([s * tip[0], y, tip[2]], [0, y, tip[2]], 0.015));
  }

  const nockZ = tip[2];
  const drawZ = -0.35;
  paint(p, EB.Slider, OAK, box(0.12, 0.07, 0.3, [0, 1.555, nockZ - 0.16]));
  paint(p, EB.Slider, BRONZE, box(0.1, 0.06, 0.05, [0, 1.6, nockZ - 0.02]), 0.7);
  const winch: V3 = [0, 1.44, -0.9];
  windlass(p, winch, 0.2, 0.22, OAK);
  for (const s of [1, -1]) paint(p, EB.Main, BRONZE, box(0.04, 0.15, 0.12, [0.095 * s, 1.44, -0.9]), 0.7);
  bolt(p, 1.56, drawZ, 1.12, 0.021, 0x9b7b4c);

  const rig: BoltRig = { kind: 'bolt', pivot, root, tip, bend: (52 * Math.PI) / 180, stringY: y, nockZ, drawZ, winch, turns: 3 };
  return {
    wheelR: 0,
    halfTrack: 0.6,
    axleZ: 0,
    axle2: null,
    trail: false,
    trailZ: -0.72,
    trunnion: pivot,
    muzzle: [0, y, 1.0],
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: pivot,
      [EB.LimbL]: root,
      [EB.LimbR]: [-root[0], root[1], root[2]],
      [EB.CordL]: tip,
      [EB.CordR]: [-tip[0], tip[1], tip[2]],
      [EB.Slider]: [0, y, nockZ],
      [EB.Shot]: [0, y, drawZ],
      [EB.Winch]: winch,
    }),
    reach: [],
  };
}
