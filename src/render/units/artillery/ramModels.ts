// Rams and ladders (docs/GDD.md 5.5 to 5.7 and 8, docs/TECH.md 23.4). A ram is a roofed frame on
// four wheels with an iron-tipped log hung from the ridge on two ropes; the roof is the crew's
// nation: Japanese boards under hides, Egyptian reed bundles and hides, English planks and hides,
// and the Roman testudo arietaria all under stitched wet hides, its log ending in a bronze ram's head.
// The Egyptian siege ladder lies on a wheeled cart and rises about its foot until it leans on the
// wall. Both are authored at rest, facing +z.

import { fromKits, nationKit } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import { NATIONS } from '../../../data/nations';
import { RigidParts } from '../mount/rigidBuild';
import { ball, box, cone, cyl, ring, rod, slab, type V3 } from '../visuals/shapes';
import {
  band,
  beam,
  BRONZE,
  DARK_OAK,
  engineJoints,
  HIDE,
  IRON,
  OAK,
  PALE_WOOD,
  paint,
  pennant,
  player,
  rope,
  ROPE,
  solidWheel,
} from './partKit';
import { EB, ENGINE_BONES, type EngineMeta, type LadderRig, type RamRig } from './rig';

const REED = 0xc9ad66;
const REED_DARK = 0xb39555;
/** Roman roof hides: two shades of tanned hide and the darker stitching between them. */
const HIDE_LIGHT = 0x9a7650;
const HIDE_STITCH = 0x3a2818;

// ---------------------------------------------------------------- Ram

interface RamStyle {
  frame: number;
  boards: number;
  hide: number;
  trim: number;
  head: number;
  headShine: number;
  reeds: boolean;
  /** The whole roof under stitched hides (no boards show). */
  hides: boolean;
}

const RAM_STYLES: Record<NationId, RamStyle> = fromKits<RamStyle>({
  japan: { frame: 0x1b1718, boards: 0xa58552, hide: 0x8c6a44, trim: NATIONS.japan.primary, head: 0x2c2a2a, headShine: 0.45, reeds: false, hides: false },
  egypt: { frame: 0x7a5634, boards: REED, hide: HIDE, trim: NATIONS.egypt.secondary, head: BRONZE, headShine: 0.85, reeds: true, hides: false },
  england: { frame: OAK, boards: PALE_WOOD, hide: 0x4f3a26, trim: NATIONS.england.secondary, head: IRON, headShine: 0.45, reeds: false, hides: false },
  rome: { frame: 0x5e4128, boards: 0x7a5636, hide: 0x6a4a2e, trim: NATIONS.rome.primary, head: 0xa8743a, headShine: 0.85, reeds: false, hides: true },
});

/** Ram geometry (m). Posts stand outside the crew's slots; the log hangs between them. */
const XP = 1.95;
const SILL_Y = 0.56;
const PLATE_Y = 2.2;
const RIDGE_Y = 3.45;
const EAVE_X = 2.3;
const EAVE_Y = 1.98;
const ROOF_Z0 = 1.3;
const ROOF_Z1 = -4.0;
const POSTS_Z = [1.05, -1.15, -3.75] as const;
const HANG_Y = 3.36;
const HANG_Z = [0.6, -2.0] as const;
const LOG_Y = 1.3;
const LOG_R = 0.19;
const LOG_BACK = -3.3;
const HEAD_TIP = 2.36;
const WHEEL_R = 0.45;
const WHEEL_X = 2.08;
const AXLE_Z1 = 0.45;
const AXLE_Z2 = -2.3;
/** The strike carries the head this far ahead of the axle: the melee reach of the ram weapon. */
export const RAM_REACH = 2.6;
/** Farthest forward swing (rad): a structure further off than this reaches is not touched. */
const RAM_MAX_SWING = 0.8;

export function ram(p: RigidParts, faction: NationId): EngineMeta {
  const st = RAM_STYLES[faction];
  const nation = nationKit(faction);
  const gold = NATIONS.egypt.primary;
  // Sills, posts, plates, tie beams, king posts, ridge and rafters.
  for (const s of [1, -1]) {
    const x = s * XP;
    paint(p, EB.Frame, st.frame, beam([x, SILL_Y, 1.15], [x, SILL_Y, -3.85], 0.16, 0.2), 0.2);
    paint(p, EB.Frame, st.frame, beam([x, PLATE_Y, 1.15], [x, PLATE_Y, -3.85], 0.16, 0.16), 0.2);
    for (const z of POSTS_Z) {
      paint(p, EB.Frame, st.frame, beam([x, SILL_Y, z], [x, PLATE_Y, z], 0.15, 0.15), 0.2);
      paint(p, EB.Frame, st.frame, beam([0, RIDGE_Y, z], [s * (EAVE_X - 0.05), EAVE_Y + 0.02, z], 0.1, 0.1), 0.2);
    }
    // Diagonal braces between the posts keep the shed square.
    paint(p, EB.Frame, st.frame, beam([x, SILL_Y + 0.1, 0.95], [x, PLATE_Y - 0.1, -1.05], 0.08, 0.08), 0.2);
    paint(p, EB.Frame, st.frame, beam([x, SILL_Y + 0.1, -3.65], [x, PLATE_Y - 0.1, -1.25], 0.08, 0.08), 0.2);
  }
  for (const z of POSTS_Z) {
    paint(p, EB.Frame, st.frame, box(2 * XP + 0.1, 0.14, 0.14, [0, PLATE_Y, z]), 0.2);
    paint(p, EB.Frame, st.frame, box(0.12, RIDGE_Y - PLATE_Y, 0.12, [0, (RIDGE_Y + PLATE_Y) / 2, z]), 0.2);
  }
  paint(p, EB.Frame, st.frame, beam([0, RIDGE_Y, ROOF_Z0], [0, RIDGE_Y, ROOF_Z1], 0.16, 0.16), 0.2);
  for (const z of [AXLE_Z1, AXLE_Z2]) paint(p, EB.Frame, DARK_OAK, box(2 * WHEEL_X - 0.1, 0.11, 0.11, [0, WHEEL_R, z]));

  // Roof: a deck on each slope, then the nation's covering on top of it.
  const len = ROOF_Z0 - ROOF_Z1;
  const zc = (ROOF_Z0 + ROOF_Z1) / 2;
  for (const s of [1, -1]) {
    const a: V3 = [0, RIDGE_Y + 0.07, zc];
    const b: V3 = [s * EAVE_X, EAVE_Y, zc];
    paint(p, EB.Frame, st.frame, beam(a, b, len, 0.05, [0, 0, 1]), 0.2);
    // Unit vector down the slope and the roof normal, for laying the covering.
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dl = Math.hypot(dx, dy);
    const ux = dx / dl;
    const uy = dy / dl;
    const nx = -uy * s;
    const ny = ux * s;
    const on = (t: number, lift: number, z: number): V3 => [a[0] + ux * dl * t + nx * lift, a[1] + uy * dl * t + ny * lift, z];
    if (st.reeds) {
      // Reed bundles laid down the slope, side by side along the roof.
      const n = 14;
      const rr = len / n / 2 + 0.01;
      for (let i = 0; i < n; i++) {
        const z = ROOF_Z0 - (len * (i + 0.5)) / n;
        paint(p, EB.Frame, i % 2 === 0 ? REED : REED_DARK, rod(on(0, rr, z), on(1.04, rr, z), rr, 5));
      }
      paint(p, EB.Frame, st.hide, beam(on(0.0, 2 * rr + 0.02, 0.3), on(0.55, 2 * rr + 0.02, 0.3), 1.6, 0.03, [0, 0, 1]));
      paint(p, EB.Frame, st.trim, beam(on(0.97, rr, zc), on(1.03, rr, zc), len + 0.1, 0.08, [0, 0, 1]), 0.2);
    } else if (st.hides) {
      // Hide panels laid down the slope, alternating shades, stitched together, a red board at the eave.
      const n = 6;
      for (let i = 0; i < n; i++) {
        const z = ROOF_Z0 - (len * (i + 0.5)) / n;
        const w = len / n - 0.02;
        const hide = i % 2 === 0 ? st.hide : HIDE_LIGHT;
        paint(p, EB.Frame, hide, beam(on(-0.01, 0.08, z), on(1.0, 0.08, z), w, 0.03, [0, 0, 1]));
        // Each hide hangs loose over the eave, a steeper flap, longer on every other one.
        const eave = on(1.0, 0.08, z);
        const drop = i % 2 === 0 ? 0.42 : 0.3;
        paint(p, EB.Frame, hide, beam(eave, [eave[0] + s * 0.1, eave[1] - drop, z], w - 0.06, 0.03, [0, 0, 1]));
        if (i > 0) paint(p, EB.Frame, HIDE_STITCH, beam(on(0.0, 0.1, z + w / 2 + 0.01), on(1.0, 0.1, z + w / 2 + 0.01), 0.05, 0.02, [0, 0, 1]));
      }
      // Ropes across the hides, weighted at the eave, hold them down.
      for (const z of [0.2, -1.4, -3.0]) paint(p, EB.Frame, ROPE, beam(on(0.0, 0.11, z), on(1.04, 0.11, z), 0.035, 0.035, [0, 0, 1]));
      paint(p, EB.Frame, st.trim, beam(on(0.97, 0.06, zc), on(1.04, 0.06, zc), len + 0.1, 0.09, [0, 0, 1]), 0.2);
    } else {
      // Boards running along the roof, alternating shades, with hides thrown over the upper part.
      const n = 5;
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n - 0.012;
        const color = i % 2 === 0 ? st.boards : nation === 'japan' ? 0x8f7247 : OAK;
        paint(p, EB.Frame, color, beam(on(t0, 0.06, zc), on(t1, 0.06, zc), len + 0.06, 0.04, [0, 0, 1]));
      }
      paint(p, EB.Frame, st.hide, beam(on(0.0, 0.11, -0.5), on(0.62, 0.11, -0.5), 2.0, 0.03, [0, 0, 1]));
      paint(p, EB.Frame, st.hide, beam(on(0.0, 0.11, -2.9), on(0.5, 0.11, -2.9), 1.5, 0.03, [0, 0, 1]));
      paint(p, EB.Frame, st.trim, beam(on(0.97, 0.08, zc), on(1.02, 0.08, zc), len + 0.1, 0.07, [0, 0, 1]), 0.2);
    }
  }
  // Front gable boards with a player colour crest, a hide across the ridge.
  const gh = RIDGE_Y - PLATE_Y - 0.07;
  const gw = (gh * EAVE_X) / (RIDGE_Y + 0.07 - EAVE_Y);
  const gable: [number, number][] = [
    [-gw, 0],
    [gw, 0],
    [0, gh],
  ];
  paint(p, EB.Frame, st.reeds ? REED_DARK : st.boards, slab(gable, 0.05, [0, PLATE_Y + 0.07, ROOF_Z0 - 0.08]), 0.1);
  const crest: [number, number][] = [
    [-0.55, 0],
    [0.55, 0],
    [0, 0.5],
  ];
  player(p, EB.Frame, slab(crest, 0.02, [0, PLATE_Y + 0.14, ROOF_Z0 - 0.04]));
  const ridgeLift = st.reeds ? 0.45 : st.hides ? 0.14 : 0.12;
  paint(p, EB.Frame, st.hide, beam([0, RIDGE_Y + ridgeLift, ROOF_Z0], [0, RIDGE_Y + ridgeLift, ROOF_Z1], 0.5, 0.04));
  pennant(p, EB.Frame, 0, RIDGE_Y + ridgeLift, ROOF_Z0 - 0.1, 1.1, st.frame, 1.3);
  if (nation === 'egypt') {
    for (const z of [ROOF_Z0 - 0.05, ROOF_Z1 + 0.05]) paint(p, EB.Frame, gold, cone(0.08, 0.28, 6, [0, RIDGE_Y + ridgeLift + 0.16, z]), 0.8);
  }
  // Player colour bands on the corner posts.
  for (const s of [1, -1]) for (const z of [POSTS_Z[0], POSTS_Z[2]]) player(p, EB.Frame, box(0.17, 0.16, 0.17, [s * XP, 1.7, z]));

  // Log with iron bands and its head; the hangers' rope wraps.
  const logC: V3 = [0, LOG_Y, (LOG_BACK + HEAD_TIP) / 2];
  paint(p, EB.Main, 0x5a4028, rod([0, LOG_Y, LOG_BACK], [0, LOG_Y, HEAD_TIP - 0.3], LOG_R, 7, LOG_R - 0.02));
  for (const z of [-2.8, -1.0, 0.9]) paint(p, EB.Main, IRON, band(LOG_R + 0.01, 0.025, LOG_Y, z), 0.4);
  for (const z of HANG_Z) paint(p, EB.Main, ROPE, band(LOG_R + 0.015, 0.035, LOG_Y, z));
  paint(p, EB.Main, st.head, cyl(LOG_R + 0.02, LOG_R + 0.02, 0.32, 8, [0, LOG_Y, HEAD_TIP - 0.42], [90, 0, 0]), st.headShine);
  paint(p, EB.Main, st.head, cyl(0.07, LOG_R + 0.03, 0.26, 8, [0, LOG_Y, HEAD_TIP - 0.13], [90, 0, 0]), st.headShine);
  if (nation === 'rome') {
    // A bronze ram's head (aries): a long snout to the tip, curled horns at the sides, a brow ridge.
    paint(p, EB.Main, st.head, ball(0.15, [0, LOG_Y + 0.04, HEAD_TIP - 0.3], [1, 0.95, 1.3], 8, 5), st.headShine);
    paint(p, EB.Main, st.head, box(0.18, 0.06, 0.26, [0, LOG_Y + 0.16, HEAD_TIP - 0.3]), st.headShine);
    for (const s of [1, -1]) {
      paint(p, EB.Main, st.head, ring(0.12, 0.04, [s * 0.2, LOG_Y + 0.04, HEAD_TIP - 0.42], [0, 90, 0], [1, 1, 1], 4, 10), st.headShine);
      paint(p, EB.Main, st.head, ball(0.05, [s * 0.2, LOG_Y - 0.06, HEAD_TIP - 0.34], undefined, 6, 4), st.headShine);
      paint(p, EB.Main, 0x1a1410, box(0.02, 0.03, 0.04, [s * 0.1, LOG_Y + 0.1, HEAD_TIP - 0.22]));
    }
    paint(p, EB.Main, NATIONS.rome.primary, band(LOG_R + 0.03, 0.03, LOG_Y, HEAD_TIP - 0.64), 0.3);
    paint(p, EB.Main, st.head, band(LOG_R + 0.025, 0.025, LOG_Y, HEAD_TIP - 0.72), st.headShine);
  } else if (nation === 'england') {
    for (const s of [1, -1]) paint(p, EB.Main, st.head, cone(0.05, 0.18, 4, [s * 0.16, LOG_Y, HEAD_TIP - 0.3], [90, 0, -s * 30]), 0.45);
  } else if (nation === 'japan') {
    paint(p, EB.Main, ROPE, band(LOG_R + 0.03, 0.03, LOG_Y, HEAD_TIP - 0.6));
    paint(p, EB.Main, NATIONS.japan.primary, band(LOG_R + 0.012, 0.03, LOG_Y, -2.0 + 0.4));
  } else {
    paint(p, EB.Main, NATIONS.egypt.secondary, band(LOG_R + 0.03, 0.025, LOG_Y, HEAD_TIP - 0.6), 0.3);
  }
  paint(p, EB.Main, IRON, band(LOG_R, 0.03, LOG_Y, LOG_BACK + 0.12), 0.4);
  for (const [bone, z] of [
    [EB.CordL, HANG_Z[0]],
    [EB.CordR, HANG_Z[1]],
  ] as const) {
    const hangCol = nation === 'england' ? IRON : ROPE;
    paint(p, bone, hangCol, rope([0, HANG_Y, z], [0, LOG_Y + LOG_R, z], 0.03), nation === 'england' ? 0.4 : 0);
    paint(p, bone, IRON, box(0.08, 0.1, 0.08, [0, HANG_Y - 0.02, z]), 0.4);
  }
  // Ridge cleats the hangers swing from (on the frame).
  for (const z of HANG_Z) paint(p, EB.Frame, IRON, box(0.2, 0.08, 0.12, [0, HANG_Y + 0.02, z]), 0.4);

  for (const [bone, x, z] of [
    [EB.WheelL, WHEEL_X, AXLE_Z1],
    [EB.WheelR, -WHEEL_X, AXLE_Z1],
    [EB.WheelL2, WHEEL_X, AXLE_Z2],
    [EB.WheelR2, -WHEEL_X, AXLE_Z2],
  ] as const) {
    solidWheel(p, bone, x, WHEEL_R, 0.14, DARK_OAK, nation === 'egypt' ? gold : IRON, WHEEL_R, z);
  }

  const hangLen = HANG_Y - LOG_Y;
  const strike = Math.asin((RAM_REACH - HEAD_TIP) / hangLen);
  const rig: RamRig = { kind: 'ram', hangZ: HANG_Z, hangY: HANG_Y, hangLen, log: logC, head: HEAD_TIP, back: -0.5, strike, maxStrike: RAM_MAX_SWING };
  return {
    wheelR: WHEEL_R,
    halfTrack: WHEEL_X,
    axleZ: AXLE_Z1,
    axle2: { z: AXLE_Z2, r: WHEEL_R, half: WHEEL_X },
    trail: false,
    trailZ: -3.85,
    trunnion: logC,
    muzzle: [0, LOG_Y + hangLen * (1 - Math.cos(strike)), RAM_REACH],
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: logC,
      [EB.WheelL]: [WHEEL_X, WHEEL_R, AXLE_Z1],
      [EB.WheelR]: [-WHEEL_X, WHEEL_R, AXLE_Z1],
      [EB.WheelL2]: [WHEEL_X, WHEEL_R, AXLE_Z2],
      [EB.WheelR2]: [-WHEEL_X, WHEEL_R, AXLE_Z2],
      [EB.CordL]: [0, HANG_Y, HANG_Z[0]],
      [EB.CordR]: [0, HANG_Y, HANG_Z[1]],
    }),
    reach: [
      [0, LOG_Y + 0.3, LOG_BACK - 1.0],
      [0, LOG_Y + LOG_R + hangLen * (1 - Math.cos(RAM_MAX_SWING)), HEAD_TIP + hangLen * Math.sin(RAM_MAX_SWING)],
    ],
  };
}

// ---------------------------------------------------------------- Ladder (Egypt)

const LADDER_LEN = 8.4;
const LADDER_LEAN = (72 * Math.PI) / 180;

export function ladder(p: RigidParts): EngineMeta {
  const blue = NATIONS.egypt.secondary;
  const gold = NATIONS.egypt.primary;
  const wood = 0x8a6a40;
  const hinge: V3 = [0, 1.0, 1.5];
  const r1 = 0.5;
  const t1 = 0.55;
  const z2 = -4.4;
  const r2 = 0.3;
  const t2 = 0.42;
  // Cart: front axle with hinge posts, a spine back to a small trestle that carries the ladder.
  paint(p, EB.Frame, DARK_OAK, box(2 * t1 - 0.08, 0.1, 0.1, [0, r1, hinge[2]]));
  for (const s of [1, -1]) paint(p, EB.Frame, wood, box(0.1, 0.62, 0.14, [0.34 * s, 0.78, hinge[2]]));
  paint(p, EB.Frame, BRONZE, cyl(0.04, 0.04, 0.8, 6, [0, hinge[1], hinge[2]], [0, 0, 90]), 0.8);
  paint(p, EB.Frame, wood, beam([0, r1, hinge[2] - 0.05], [0, r2 + 0.02, z2], 0.14, 0.12));
  paint(p, EB.Frame, blue, beam([0, r1 + 0.07, hinge[2] - 0.3], [0, r2 + 0.09, z2 + 0.3], 0.145, 0.02));
  paint(p, EB.Frame, DARK_OAK, box(2 * t2 - 0.06, 0.08, 0.08, [0, r2, z2]));
  for (const s of [1, -1]) paint(p, EB.Frame, wood, beam([0.25 * s, r2, z2], [0.25 * s, 0.94, z2], 0.08, 0.08));
  paint(p, EB.Frame, wood, box(0.6, 0.07, 0.12, [0, 0.95, z2]));
  for (const z of [hinge[2] - 1.2, z2 + 0.8]) paint(p, EB.Frame, gold, box(0.17, 0.05, 0.08, [0, r1 - 0.02 - (hinge[2] - z) * 0.03, z]), 0.8);
  pennant(p, EB.Frame, -0.3, 0.98, z2, 1.2, wood, 1.1);
  solidWheel(p, EB.WheelL, t1, r1, 0.12, wood, gold, r1, hinge[2]);
  solidWheel(p, EB.WheelR, -t1, r1, 0.12, wood, gold, r1, hinge[2]);
  solidWheel(p, EB.WheelL2, t2, r2, 0.1, wood, IRON, r2, z2);
  solidWheel(p, EB.WheelR2, -t2, r2, 0.1, wood, IRON, r2, z2);

  // Ladder: two rails and rungs, lying back from its foot on the hinge; bronze hooks at the top.
  const [, hy, hz] = hinge;
  const top = hz - LADDER_LEN;
  for (const s of [1, -1]) {
    paint(p, EB.Main, wood, beam([0.24 * s, hy, hz + 0.05], [0.24 * s, hy, top], 0.1, 0.12));
    paint(p, EB.Main, BRONZE, box(0.1, 0.12, 0.12, [0.24 * s, hy, hz]), 0.8);
    paint(p, EB.Main, BRONZE, beam([0.24 * s, hy, top + 0.05], [0.24 * s, hy + 0.2, top - 0.12], 0.05, 0.05), 0.8);
  }
  for (let z = hz - 0.3; z > top + 0.1; z -= 0.35) paint(p, EB.Main, wood, box(0.48, 0.045, 0.05, [0, hy, z]));
  player(p, EB.Main, box(0.5, 0.02, 0.36, [0, hy + 0.05, top + 0.35]));
  paint(p, EB.Main, blue, box(0.5, 0.025, 0.12, [0, hy + 0.04, top + 0.65]));

  const rig: LadderRig = { kind: 'ladder', hinge, length: LADDER_LEN, lean: LADDER_LEAN, reach: LADDER_LEN * Math.cos(LADDER_LEAN) };
  const raisedTop: V3 = [0, hy + LADDER_LEN * Math.sin(LADDER_LEAN), hz + LADDER_LEN * Math.cos(LADDER_LEAN)];
  return {
    wheelR: r1,
    halfTrack: t1,
    axleZ: hz,
    axle2: { z: z2, r: r2, half: t2 },
    trail: false,
    trailZ: top,
    trunnion: hinge,
    muzzle: raisedTop,
    rig,
    joints: engineJoints(ENGINE_BONES, [0, 0, 0], {
      [EB.Main]: hinge,
      [EB.WheelL]: [t1, r1, hz],
      [EB.WheelR]: [-t1, r1, hz],
      [EB.WheelL2]: [t2, r2, z2],
      [EB.WheelR2]: [-t2, r2, z2],
    }),
    reach: [raisedTop, [0, hy + LADDER_LEN, hz], [0, hy + LADDER_LEN * Math.sin(0.78), hz + LADDER_LEN * Math.cos(0.78)]],
  };
}
