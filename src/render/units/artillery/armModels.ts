// Trebuchets (docs/GDD.md 5.5 to 5.7, docs/TECH.md 23.4): the Japanese ishihajiki (a traction
// trebuchet: pullers on ropes), the Mamluk manjaniq, the English trebuchet and the Warwolf (hinged
// counterweights), and the Roman onager (a torsion arm on the same rig). The arm is authored level
// on its axle; the sling and stone lie along +z from the long arm's tip. The frame stands ahead of
// the crew, so the cocked arm's tip comes down where the crew loads the sling, just behind the
// piece's origin.

import { NATIONS } from '../../../data/nations';
import { RigidParts } from '../mount/rigidBuild';
import { ball, box, cyl, ring, rod, taper, type V3 } from '../visuals/shapes';
import { releaseShare, SLING_FLOOR } from './engineAnim';
import {
  banner,
  beam,
  DARK_OAK,
  engineJoints,
  IRON,
  LEATHER,
  OAK,
  paint,
  pennant,
  player,
  rope,
  ROPE,
  solidWheel,
  STONE,
  strappedBox,
} from './partKit';
import { EB, ENGINE_BONES, type ArmRig, type EngineMeta } from './rig';

const DEG = Math.PI / 180;

/** Wrap an angle into (-PI, PI]. */
function wrap(a: number): number {
  return a - Math.ceil((a - Math.PI) / (2 * Math.PI)) * 2 * Math.PI;
}

interface ArmShape {
  traction: boolean;
  /** Pivot height, long and short arm, sling (m). */
  H: number;
  L: number;
  Ls: number;
  S: number;
  /** Tip height and z when cocked. */
  tipY: number;
  tipZ: number;
  /** Top of the swing and the release angle (rad). */
  top: number;
  release: number;
  swing: number;
  drop: number;
}

interface ArmGeom {
  pivot: V3;
  cocked: number;
  /** Long arm tip in the authored (level) pose. */
  tip: V3;
  hinge: V3;
}

function armGeom(s: ArmShape): ArmGeom {
  const cocked = -Math.asin((s.H - s.tipY) / s.L);
  const zp = s.tipZ + s.L * Math.cos(cocked);
  return { pivot: [0, s.H, zp], cocked, tip: [0, s.H, zp - s.L], hinge: [0, s.H, zp + s.Ls] };
}

/** Rig, release point and swept reach of an arm engine. */
function armRig(s: ArmShape, g: ArmGeom, fan: V3, winch: V3 | null, turns: number): { rig: ArmRig; muzzle: V3; reach: V3[] } {
  const cockedAlpha = Math.PI - g.cocked;
  // Laid sling: from the cocked tip forward along the trough, the pouch on the floor.
  const laid = Math.asin(Math.max(-1, Math.min(1, (SLING_FLOOR - s.tipY) / s.S)));
  const rel0 = wrap(laid - cockedAlpha);
  const relRelease = -50 * DEG;
  const rig: ArmRig = {
    kind: 'arm',
    traction: s.traction,
    pivot: g.pivot,
    long: s.L,
    short: s.Ls,
    sling: s.S,
    cocked: g.cocked,
    top: s.top,
    swing: s.swing,
    releaseU: releaseShare(g.cocked, s.top, s.release),
    rel0,
    relRelease,
    relEnd: s.top - 1.5 * Math.PI,
    drop: s.drop,
    fan,
    ropeLen: s.traction ? s.H - fan[1] : 1,
    winch,
    turns,
  };
  // Release: the arm at `release`, the sling `relRelease` ahead of it.
  const a = Math.PI - s.release;
  const tz = g.pivot[2] + s.L * Math.cos(a);
  const ty = s.H + s.L * Math.sin(a);
  const sg = a + relRelease;
  const muzzle: V3 = [0, ty + s.S * Math.sin(sg), tz + s.S * Math.cos(sg)];
  const R = s.L + s.S + 0.5;
  const reach: V3[] = [
    [0, s.H + R, g.pivot[2]],
    [0, s.H, g.pivot[2] + R],
    [0, s.H, g.pivot[2] - R],
  ];
  return { rig, muzzle, reach };
}

/** Long arm (tapering to the tip), short arm, hub and iron bands, on the Main bone. */
function arm(p: RigidParts, s: ArmShape, g: ArmGeom, k: number, wood: number, bandColor: number, stripeX: number): void {
  const [, H, zp] = g.pivot;
  paint(p, EB.Main, wood, taper(0.3 * k, 0.32 * k, 0.15 * k, 0.17 * k, s.L, [0, H, zp - s.L / 2], [-90, 0, 0]));
  paint(p, EB.Main, wood, box(0.32 * k, 0.34 * k, s.Ls + 0.3 * k, [0, H, zp + (s.Ls - 0.3 * k) / 2]));
  paint(p, EB.Main, IRON, cyl(0.2 * k, 0.2 * k, 0.46 * k, 8, [0, H, zp], [0, 0, 90]), 0.4);
  for (const f of [0.12, 0.38, 0.66, 0.9]) {
    const w = 0.3 * k + (0.15 * k - 0.3 * k) * f;
    paint(p, EB.Main, bandColor, box(w + 0.04 * k, w + 0.06 * k, 0.07 * k, [0, H, zp - s.L * f]), 0.4);
  }
  paint(p, EB.Main, bandColor, box(0.36 * k, 0.38 * k, 0.08 * k, [0, H, zp + s.Ls * 0.6]), 0.4);
  // Release prong at the tip and player stripes along the long arm.
  paint(p, EB.Main, IRON, rod([0, H, zp - s.L], [0, H + 0.16 * k, zp - s.L - 0.18 * k], 0.025 * k, 4), 0.5);
  for (const sx of [1, -1]) player(p, EB.Main, rod([sx * stripeX * k, H, zp - 0.45 * k], [sx * 0.085 * k, H, zp - s.L + 0.7 * k], 0.03 * k, 4));
}

/** Sling cords and pouch from the long tip along +z, and the stone in the pouch. */
function sling(p: RigidParts, s: ArmShape, g: ArmGeom, k: number, stoneR: number, stone: number): void {
  const [, H, tz] = g.tip;
  const pz = tz + s.S;
  for (const sx of [1, -1]) paint(p, EB.Sling, ROPE, rope([0, H, tz], [sx * 0.11 * k, H, pz - 0.16 * k], 0.02 * k));
  paint(p, EB.Sling, LEATHER, box(0.36 * k, 0.05 * k, 0.36 * k, [0, H - 0.02 * k, pz]));
  paint(p, EB.Shot, stone, ball(stoneR, [0, H + stoneR * 0.8, pz], undefined, 8, 6));
}

type CwStyle = 'england' | 'egypt' | 'warwolf';

/** Counterweight trebuchet: two post frames, braces, a windlass (or treadwheels), a hinged weight. */
function counterweight(p: RigidParts, style: CwStyle): EngineMeta {
  const k = style === 'warwolf' ? 1.9 : style === 'egypt' ? 0.95 : 1;
  const s: ArmShape = {
    traction: false,
    H: 4.6 * k,
    L: 6.2 * k,
    Ls: 1.5 * k,
    S: 3.2 * k,
    tipY: 0.3 + 0.03 * k,
    tipZ: style === 'warwolf' ? -1.2 : -1.0,
    top: 115 * DEG,
    release: 97 * DEG,
    swing: 0.5 * Math.sqrt(k),
    drop: 1.25 * k,
  };
  const g = armGeom(s);
  const [, H, zp] = g.pivot;
  const xF = 0.78 * k;
  const wheeled = style !== 'egypt';
  const sillY = wheeled ? 0.36 * k : 0.14 * k;
  const nat = style === 'egypt' ? NATIONS.egypt : NATIONS.england;
  const wood = style === 'egypt' ? 0x7a5634 : OAK;
  const trim = nat.secondary;
  const gold = NATIONS.egypt.primary;

  // Sills, cross sills, posts, diagonal braces, low ties, caps and the axle.
  const z0 = zp - 2.3 * k;
  const z1 = zp + 2.3 * k;
  for (const sx of [1, -1]) {
    const x = sx * xF;
    paint(p, EB.Frame, wood, beam([x, sillY, z0], [x, sillY, z1], 0.22 * k, 0.22 * k));
    if (!wheeled) {
      for (const [za, zb] of [
        [z0, z0 - 0.3 * k],
        [z1, z1 + 0.3 * k],
      ] as const) paint(p, EB.Frame, wood, beam([x, sillY, za], [x, sillY + 0.22 * k, zb], 0.2 * k, 0.18 * k));
    }
    paint(p, EB.Frame, wood, beam([x, sillY, zp], [x, H + 0.25 * k, zp], 0.24 * k, 0.24 * k));
    for (const dz of [1, -1]) paint(p, EB.Frame, wood, beam([x, sillY, zp + dz * 2.1 * k], [x, H - 1.0 * k, zp + dz * 0.14 * k], 0.16 * k, 0.16 * k));
    paint(p, EB.Frame, trim, box(0.3 * k, 0.14 * k, 0.5 * k, [x, H + 0.3 * k, zp]), 0.2);
    paint(p, EB.Frame, IRON, box(0.28 * k, 0.12 * k, 0.3 * k, [x, H, zp]), 0.4);
    // Lower X-braces between the post and the front brace foot.
    paint(p, EB.Frame, wood, beam([x, sillY, zp + 1.2 * k], [x, 2.0 * k, zp], 0.1 * k, 0.1 * k));
  }
  for (const z of [zp, z1]) paint(p, EB.Frame, wood, box(2 * xF + 0.22 * k, 0.2 * k, 0.22 * k, [0, sillY, z]));
  for (const dz of [0.7, -0.7]) paint(p, EB.Frame, wood, box(2 * xF, 0.14 * k, 0.14 * k, [0, 1.05 * k, zp + dz * k]));
  paint(p, EB.Frame, IRON, cyl(0.09 * k, 0.09 * k, 2 * xF + 0.3 * k, 8, [0, H, zp], [0, 0, 90]), 0.4);
  // Trough rails the sling lies in, from the frame back to where the cocked tip comes down.
  for (const sx of [1, -1]) paint(p, EB.Frame, DARK_OAK, beam([sx * 0.36, 0.09, s.tipZ - 0.3], [sx * 0.36, 0.09, z0 + 0.1], 0.08, 0.12));
  paint(p, EB.Frame, DARK_OAK, box(0.8, 0.08, 0.14, [0, 0.06, s.tipZ - 0.2]));

  // Windlass (handwheels, capstan bars or treadwheels) on the Winch bone, with its bearings.
  const tread = style === 'warwolf';
  const winch: V3 = tread ? [0, 1.65, zp - 0.9 * k] : [0, 0.9 * k, zp - 1.05 * k];
  paint(p, EB.Winch, DARK_OAK, cyl(0.17 * k, 0.17 * k, 2 * xF - 0.15 * k, 8, winch, [0, 0, 90]));
  for (const sx of [1, -1]) {
    paint(p, EB.Frame, wood, beam([sx * xF, sillY, winch[2]], [sx * xF, winch[1] + 0.12 * k, winch[2]], 0.14 * k, 0.16 * k));
    paint(p, EB.Winch, IRON, cyl(0.06 * k, 0.06 * k, 0.6 * k, 6, [sx * (xF + 0.2 * k), winch[1], winch[2]], [0, 0, 90]), 0.4);
  }
  if (tread) {
    const tr = 1.55;
    for (const sx of [1, -1]) {
      const xa = sx * (xF + 0.35);
      const xb = sx * (xF + 1.15);
      for (const x of [xa, xb]) {
        paint(p, EB.Winch, OAK, ring(tr, 0.07, [x, winch[1], winch[2]], [-90, 90, 0], undefined, 3, 16));
        for (let q = 0; q < 3; q++) paint(p, EB.Winch, OAK, box(0.07, 2 * tr - 0.1, 0.09, [x, winch[1], winch[2]], [q * 60, 0, 0]));
      }
      for (let q = 0; q < 12; q++) {
        const a = (q / 12) * Math.PI * 2;
        paint(p, EB.Winch, DARK_OAK, box(Math.abs(xb - xa), 0.06, 0.16, [(xa + xb) / 2, winch[1] + Math.sin(a) * tr, winch[2] + Math.cos(a) * tr], [90 - a / DEG, 0, 0]));
      }
      paint(p, EB.Winch, IRON, cyl(0.12, 0.12, Math.abs(xb - xa) + 0.2, 6, [(xa + xb) / 2, winch[1], winch[2]], [0, 0, 90]), 0.4);
    }
  } else if (style === 'egypt') {
    // Capstan bars through each end of the drum.
    for (const sx of [1, -1]) {
      for (let q = 0; q < 2; q++) paint(p, EB.Winch, OAK, box(0.07 * k, 1.5 * k, 0.07 * k, [sx * (xF + 0.25 * k), winch[1], winch[2]], [q * 90, 0, 0]));
      paint(p, EB.Winch, gold, cyl(0.1 * k, 0.1 * k, 0.12 * k, 6, [sx * (xF + 0.25 * k), winch[1], winch[2]], [0, 0, 90]), 0.7);
    }
  } else {
    // Spoked handwheels.
    for (const sx of [1, -1]) {
      const at: V3 = [sx * (xF + 0.3 * k), winch[1], winch[2]];
      paint(p, EB.Winch, OAK, ring(0.62 * k, 0.04 * k, at, [-90, 90, 0], undefined, 3, 12));
      for (let q = 0; q < 3; q++) paint(p, EB.Winch, OAK, box(0.05 * k, 1.24 * k, 0.05 * k, at, [q * 60, 0, 0]));
      for (let q = 0; q < 6; q++) {
        const a = (q / 6) * Math.PI * 2;
        paint(p, EB.Winch, OAK, rod([at[0], at[1] + Math.sin(a) * 0.62 * k, at[2] + Math.cos(a) * 0.62 * k], [at[0] + sx * 0.25 * k, at[1] + Math.sin(a) * 0.62 * k, at[2] + Math.cos(a) * 0.62 * k], 0.025 * k, 4));
      }
    }
  }

  // Arm, counterweight, sling and stone.
  arm(p, s, g, k, wood, style === 'egypt' ? trim : IRON, 0.13);
  if (style === 'egypt') {
    for (const f of [0.25, 0.52, 0.78]) paint(p, EB.Main, ROPE, box(0.28 * k - 0.1 * f, 0.3 * k - 0.1 * f, 0.18 * k, [0, H, zp - s.L * f]));
    paint(p, EB.Main, gold, box(0.36 * k, 0.38 * k, 0.05 * k, [0, H, zp + s.Ls * 0.85]), 0.7);
  }
  const [, hy, hz] = g.hinge;
  for (const sx of [1, -1]) paint(p, EB.Weight, IRON, beam([sx * 0.3 * k, hy, hz], [sx * 0.3 * k, hy - s.drop + 0.35 * k, hz], 0.06 * k, 0.08 * k), 0.4);
  paint(p, EB.Weight, IRON, cyl(0.06 * k, 0.06 * k, 0.72 * k, 6, [0, hy, hz], [0, 0, 90]), 0.4);
  const cy = hy - s.drop;
  if (style === 'egypt') {
    // Woven basket of stones, banded in lapis.
    paint(p, EB.Weight, 0xa98a52, cyl(0.5 * k, 0.44 * k, 0.95 * k, 8, [0, cy, hz]));
    for (const dy of [0.36, -0.1]) paint(p, EB.Weight, trim, ring(0.48 * k - dy * 0.06, 0.03 * k, [0, cy + dy * k, hz], [0, 0, 0], undefined, 3, 8), 0.3);
    for (const sx of [1, -1]) paint(p, EB.Weight, ROPE, rope([sx * 0.3 * k, cy + 0.6 * k, hz], [sx * 0.45 * k, cy + 0.42 * k, hz], 0.025 * k));
  } else {
    strappedBox(p, EB.Weight, 1.05 * k, 0.95 * k, 0.95 * k, [0, cy, hz], style === 'warwolf' ? DARK_OAK : OAK);
    paint(p, EB.Weight, trim, box(1.06 * k, 0.16 * k, 0.96 * k, [0, cy + 0.1 * k, hz]));
  }
  for (const [dx, dz] of [
    [0.22, 0.2],
    [-0.2, -0.18],
    [0.05, -0.05],
    [-0.18, 0.22],
  ] as const) {
    paint(p, EB.Weight, STONE, ball(0.19 * k, [dx * k, cy + 0.42 * k, hz + dz * k], undefined, 6, 4));
  }
  sling(p, s, g, k, style === 'warwolf' ? 0.42 : 0.26 * k, STONE);

  // Wheels, flags and finials.
  const wr = 0.36 * k;
  const wx = xF + 0.19 * k;
  const az1 = zp - 2.1 * k;
  const az2 = zp + 2.1 * k;
  if (wheeled) {
    for (const [bone, x, z] of [
      [EB.WheelL, wx, az1],
      [EB.WheelR, -wx, az1],
      [EB.WheelL2, wx, az2],
      [EB.WheelR2, -wx, az2],
    ] as const) {
      solidWheel(p, bone, x, wr, 0.14 * k, DARK_OAK, IRON, wr, z);
    }
    for (const z of [az1, az2]) paint(p, EB.Frame, wood, box(2 * wx - 0.1 * k, 0.12 * k, 0.12 * k, [0, wr, z]));
  }
  if (style === 'egypt') {
    for (const sx of [1, -1]) {
      paint(p, EB.Frame, gold, rod([sx * xF, H + 0.37 * k, zp], [sx * xF, H + 0.85 * k, zp], 0.025 * k, 4), 0.7);
      paint(p, EB.Frame, gold, ring(0.13 * k, 0.025 * k, [sx * xF, H + 0.98 * k, zp], [-90, 0, 0], undefined, 3, 8), 0.8);
    }
    for (const sx of [1, -1]) paint(p, EB.Frame, trim, beam([sx * xF, sillY + 0.13 * k, z0], [sx * xF, sillY + 0.13 * k, z1], 0.23 * k, 0.04 * k));
    pennant(p, EB.Frame, -xF, H + 0.37 * k, zp - 0.15 * k, 1.5, wood, 1.4);
  } else {
    pennant(p, EB.Frame, -xF, H + 0.37 * k, zp, 1.4 * Math.sqrt(k), wood, k);
    pennant(p, EB.Frame, xF, H + 0.37 * k, zp, 1.4 * Math.sqrt(k), wood, k);
    if (style === 'warwolf') {
      // The great engine flies a big banner at the rear of its frame.
      banner(p, EB.Frame, -xF, sillY, z0 + 0.2, 4.2, 0.8, 1.6, OAK);
    }
  }

  const fan: V3 = [0, 1.15, 0];
  const { rig, muzzle, reach } = armRig(s, g, fan, winch, tread ? 2 : 3);
  return {
    wheelR: wheeled ? wr : 0,
    halfTrack: wx,
    axleZ: az1,
    axle2: wheeled ? { z: az2, r: wr, half: wx } : null,
    trail: false,
    trailZ: s.tipZ - 0.3,
    trunnion: g.pivot,
    muzzle,
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: g.pivot,
      [EB.WheelL]: [wx, wr, az1],
      [EB.WheelR]: [-wx, wr, az1],
      [EB.WheelL2]: [wx, wr, az2],
      [EB.WheelR2]: [-wx, wr, az2],
      [EB.Weight]: g.hinge,
      [EB.Sling]: g.tip,
      [EB.Shot]: g.tip,
      [EB.Winch]: winch,
    }),
    reach,
  };
}

export const trebuchet = (p: RigidParts): EngineMeta => counterweight(p, 'england');
export const manjaniq = (p: RigidParts): EngineMeta => counterweight(p, 'egypt');
export const warwolf = (p: RigidParts): EngineMeta => counterweight(p, 'warwolf');

// ---------------------------------------------------------------- Ishihajiki (Japan, traction)

export function ishihajiki(p: RigidParts): EngineMeta {
  const s: ArmShape = {
    traction: true,
    H: 4.3,
    L: 4.7,
    Ls: 1.9,
    S: 2.5,
    tipY: 0.3,
    tipZ: -3.67,
    top: 108 * DEG,
    release: 95 * DEG,
    swing: 0.3,
    drop: 0,
  };
  const g = armGeom(s);
  const [, H, zp] = g.pivot;
  const red = NATIONS.japan.primary;
  const lacquer = 0x1b1718;
  const xP = 0.22;
  // Two lacquered posts on sledge sills, fore and aft legs, outriggers, low ties.
  for (const sx of [1, -1]) {
    const x = sx * xP;
    paint(p, EB.Frame, DARK_OAK, beam([x, 0.1, 0.1], [x, 0.1, -2.5], 0.12, 0.16));
    paint(p, EB.Frame, DARK_OAK, beam([x, 0.1, 0.1], [x, 0.26, 0.32], 0.12, 0.14));
    paint(p, EB.Frame, lacquer, beam([x, 0.1, zp], [x, H + 0.22, zp], 0.14, 0.16), 0.3);
    paint(p, EB.Frame, lacquer, beam([x, 0.15, 0.05], [x, 3.3, zp + 0.1], 0.1, 0.1), 0.3);
    paint(p, EB.Frame, lacquer, beam([x, 0.15, -2.45], [x, 3.3, zp - 0.1], 0.1, 0.1), 0.3);
    paint(p, EB.Frame, lacquer, beam([x, 2.6, zp], [sx * 1.15, 0.05, zp], 0.09, 0.09), 0.3);
    paint(p, EB.Frame, DARK_OAK, box(0.22, 0.08, 0.3, [sx * 1.15, 0.04, zp]));
    for (const y of [1.2, 2.4, 3.6]) paint(p, EB.Frame, red, box(0.16, 0.08, 0.18, [x, y, zp]), 0.3);
    paint(p, EB.Frame, IRON, box(0.18, 0.14, 0.24, [x, H, zp]), 0.4);
    paint(p, EB.Frame, lacquer, box(0.2, 0.08, 0.36, [x, H + 0.26, zp]), 0.3);
  }
  for (const z of [-0.2, -2.2]) paint(p, EB.Frame, DARK_OAK, box(2 * xP + 0.1, 0.1, 0.1, [0, 0.5, z]));
  paint(p, EB.Frame, IRON, cyl(0.06, 0.06, 2 * xP + 0.28, 6, [0, H, zp], [0, 0, 90]), 0.4);
  banner(p, EB.Frame, xP, 0.2, 0.3, 2.6, 0.3, 1.05, lacquer);

  // Beam: bamboo-bound timber with rope wraps and red lacquer bands.
  arm(p, s, g, 0.72, 0x5e4127, red, 0.13);
  for (const f of [0.22, 0.5, 0.78]) paint(p, EB.Main, ROPE, box(0.19 - 0.06 * f, 0.21 - 0.06 * f, 0.12, [0, H, zp - s.L * f]));

  // Pull ropes: a fan from the short tip down to the pullers' hands.
  const [, hy, hz] = g.hinge;
  const fanY = 1.15;
  for (const x of [-1.0, -0.6, -0.2, 0.2, 0.6, 1.0]) {
    paint(p, EB.CordL, ROPE, rope([x * 0.04, hy, hz], [x, fanY, hz], 0.018));
    paint(p, EB.CordL, DARK_OAK, box(0.16, 0.035, 0.035, [x, fanY, hz]));
  }
  paint(p, EB.CordL, IRON, cyl(0.07, 0.07, 0.14, 6, [0, hy, hz], [0, 0, 90]), 0.4);
  sling(p, s, g, 0.72, 0.2, STONE);

  const fan: V3 = [0, fanY, -1.25];
  const { rig, muzzle, reach } = armRig(s, g, fan, null, 0);
  return {
    wheelR: 0,
    halfTrack: 1.0,
    axleZ: 0,
    axle2: null,
    trail: false,
    trailZ: -2.5,
    trunnion: g.pivot,
    muzzle,
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: g.pivot,
      [EB.Sling]: g.tip,
      [EB.Shot]: g.tip,
      [EB.CordL]: g.hinge,
    }),
    reach,
  };
}

// ---------------------------------------------------------------- Onager (Rome, torsion)

/**
 * A torsion stone thrower: one upright arm through a twisted skein across a heavy low frame. The
 * windlass at the rear winds the arm down flat; let go, it swings up with the stone in its sling
 * and slams into a padded crossbeam. The counterweight curves serve it (no weight, drop 0): it
 * stands against the beam until it is wound down again. The release point stands as far ahead as
 * the ishihajiki's (GUN_MUZZLE ahead 1.26) but far lower (3.41 m against 10.42 m).
 */
export function onager(p: RigidParts): EngineMeta {
  const s: ArmShape = {
    traction: false,
    H: 0.5,
    L: 2.3,
    Ls: 0.3,
    S: 0.85,
    tipY: 0.38,
    tipZ: -0.777,
    top: 96 * DEG,
    release: 72 * DEG,
    swing: 0.28,
    drop: 0,
  };
  const g = armGeom(s);
  const [, H, zp] = g.pivot;
  const red = NATIONS.rome.primary;
  const bronze = 0xa8743a;
  const wood = 0x6e4e30;
  const xF = 0.42;
  const z0 = -1.2;
  const z1 = zp + 1.25;
  // Heavy low frame: two side beams, cross beams front and rear, a raised side block at each end of
  // the skein.
  for (const sx of [1, -1]) {
    const x = sx * xF;
    paint(p, EB.Frame, wood, beam([x, 0.22, z0], [x, 0.22, z1], 0.24, 0.26));
    paint(p, EB.Frame, DARK_OAK, box(0.28, 0.6, 0.62, [x, 0.38, zp]));
    paint(p, EB.Frame, red, box(0.29, 0.07, 0.63, [x, 0.66, zp]), 0.2);
    player(p, EB.Frame, box(0.02, 0.07, z1 - zp - 0.51, [sx * (xF + 0.125), 0.26, (zp + 0.11 + z1) / 2]));
    player(p, EB.Frame, box(0.02, 0.07, zp - 0.31 - z0 - 0.2, [sx * (xF + 0.125), 0.26, (zp - 0.31 + z0 + 0.2) / 2]));
    // Bronze washers on the outside of the side blocks hold the twisted skein, with iron levers.
    paint(p, EB.Frame, bronze, cyl(0.19, 0.19, 0.08, 10, [sx * (xF + 0.18), H, zp], [0, 0, 90]), 0.8);
    paint(p, EB.Frame, bronze, cyl(0.1, 0.13, 0.08, 8, [sx * (xF + 0.26), H, zp], [0, 0, 90]), 0.8);
    paint(p, EB.Frame, IRON, box(0.05, 0.05, 0.5, [sx * (xF + 0.31), H, zp], [30, 0, 0]), 0.4);
    // Uprights and braces carry the crossbeam the arm strikes.
    paint(p, EB.Frame, wood, beam([x, 0.3, zp + 0.44], [x, 1.98, zp + 0.44], 0.14, 0.14));
    paint(p, EB.Frame, wood, beam([x, 0.3, z1 - 0.12], [x, 1.55, zp + 0.5], 0.1, 0.1));
    paint(p, EB.Frame, wood, beam([x, 0.3, zp - 0.3], [x, 1.2, zp + 0.4], 0.09, 0.09));
    paint(p, EB.Frame, bronze, box(0.16, 0.06, 0.16, [x, 2.0, zp + 0.44]), 0.7);
  }
  for (const z of [z0 + 0.08, z1 - 0.08]) paint(p, EB.Frame, wood, box(2 * xF + 0.24, 0.22, 0.2, [0, 0.22, z]));
  paint(p, EB.Frame, DARK_OAK, box(2 * xF, 0.08, 0.5, [0, 0.13, 0.35]));
  // Skein across the frame (the arm passes through its middle).
  paint(p, EB.Frame, 0x3d3024, cyl(0.12, 0.12, 2 * xF, 8, [0, H, zp], [0, 0, 90]));
  // Crossbeam with its padding of stuffed sacks, faced in red.
  const cbZ = zp + 0.44;
  paint(p, EB.Frame, wood, box(2 * xF + 0.24, 0.18, 0.16, [0, 1.8, cbZ]));
  paint(p, EB.Frame, red, box(2 * xF + 0.26, 0.05, 0.17, [0, 1.9, cbZ]), 0.2);
  paint(p, EB.Frame, 0xb8a06a, box(0.52, 0.3, 0.14, [0, 1.78, cbZ - 0.15]));
  paint(p, EB.Frame, LEATHER, box(0.54, 0.05, 0.15, [0, 1.78, cbZ - 0.15]));
  // Rest for the wound-down arm: a padded bar near the rear.
  paint(p, EB.Frame, wood, box(2 * xF, 0.1, 0.12, [0, 0.27, -0.5]));
  paint(p, EB.Frame, 0xb8a06a, box(0.3, 0.06, 0.18, [0, 0.33, -0.5]));
  pennant(p, EB.Frame, -xF, 2.03, cbZ, 1.0, wood);

  // Windlass at the rear between the side beams, handspikes outside them.
  const winch: V3 = [0, 0.45, -0.95];
  paint(p, EB.Winch, DARK_OAK, cyl(0.11, 0.11, 2 * xF - 0.1, 8, winch, [0, 0, 90]));
  for (const sx of [1, -1]) {
    for (let q = 0; q < 2; q++) paint(p, EB.Winch, OAK, box(0.05, 0.44, 0.05, [sx * (xF + 0.18), winch[1], winch[2]], [q * 90, 0, 0]));
    paint(p, EB.Winch, IRON, cyl(0.05, 0.05, 0.3, 6, [sx * (xF + 0.08), winch[1], winch[2]], [0, 0, 90]), 0.4);
    paint(p, EB.Frame, wood, box(0.1, 0.3, 0.16, [sx * (xF - 0.02), 0.45, winch[2]]));
  }

  // Arm: a tapering beam with bronze bands and player stripes, its butt through the skein.
  paint(p, EB.Main, OAK, taper(0.2, 0.2, 0.12, 0.13, s.L, [0, H, zp - s.L / 2], [-90, 0, 0]));
  paint(p, EB.Main, OAK, box(0.2, 0.2, s.Ls + 0.1, [0, H, zp + (s.Ls - 0.1) / 2]));
  paint(p, EB.Main, IRON, box(0.24, 0.24, 0.12, [0, H, zp]), 0.4);
  for (const f of [0.25, 0.55, 0.85]) {
    const w = 0.2 - 0.08 * f;
    paint(p, EB.Main, bronze, box(w + 0.03, w + 0.04, 0.06, [0, H, zp - s.L * f]), 0.8);
  }
  for (const sx of [1, -1]) player(p, EB.Main, rod([sx * 0.095, H, zp - 0.3], [sx * 0.062, H, zp - s.L + 0.35], 0.022, 4));
  paint(p, EB.Main, IRON, rod([0, H, zp - s.L], [0, H + 0.12, zp - s.L - 0.12], 0.02, 4), 0.5);
  sling(p, s, g, 0.6, 0.17, STONE);

  const { rig, muzzle, reach } = armRig(s, g, [0, 1.15, 0], winch, 3);
  return {
    wheelR: 0,
    halfTrack: 0.6,
    axleZ: 0,
    axle2: null,
    trail: false,
    trailZ: z0,
    trunnion: g.pivot,
    muzzle,
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: g.pivot,
      [EB.Sling]: g.tip,
      [EB.Shot]: g.tip,
      [EB.Winch]: winch,
    }),
    reach,
  };
}
