// Milestone 4 gear (docs/GDD.md sections 3 and 5.5 to 5.7): spears and pikes, the Dane axe, the
// partisan, the Medjay axe, straight swords of bronze and iron, the khopesh, curved swords, the sling,
// fire pots, quivers and the shields of the early ages. Held items follow the carry poses in
// anim/carry.ts: spears and pikes stand upright through the right fist along SPEAR_AXIS (the yari's
// axis, so the spear clips fit every length); axes and partisans run from the fist toward the right
// shoulder (SHOULDER_R) like the bill; swords run along SWORD_AXIS; the sling hangs from the fist and
// the fire pot sits on it, the stone and the pot in their item groups (ToolGroup.Stone and Pot) so they
// show only while in hand. Shields are authored facing +z around the left fist.

import { Bone } from '../rig';
import { arrows, shaft, SHOULDER_R } from './gear';
import { along, ball, box, cone, cyl, dirOf, disc, offset, perp, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import { ToolGroup, type PartOptions, type Parts, type Slot } from './types';

/** Shaft direction of a spear or pike in the spear carry (model space): upright, a hair outward. */
export const SPEAR_AXIS: V3 = unit(-0.02, 1, 0);
/** Blade direction of a sword in the sword carry (model space): up and forward. */
export const SWORD_AXIS: V3 = unit(-0.05, 0.85, 0.52);

export const BRONZE = 0xb4874a;
export const IRON = 0x6c7077;
export const STEEL = 0xa9b0b7;
const EMBER = 0xff8a1e;
const EMBER_CORE = 0xffe08a;
const CORD = 0x8a7a5a;

const F = Bone.ForearmR;

/** Cross product. */
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------------------------------------------------------------- spears and pikes

export interface SpearSpec {
  /** Total length (m). */
  len: number;
  /** Shaft below the fist (m). By default the butt stops just over the ground. */
  below?: number;
  r: number;
  /** Head length and width (m). */
  head: number;
  width: number;
  /** Head colour (steel unless given). */
  headColor?: number;
  /** Shaft colour (wood slot unless given). */
  wood?: number;
  /** Butt cap colour (metal slot), or none. */
  butt?: number;
  /** A tuft or tassel just under the head. */
  tuft?: readonly [Slot, PartOptions];
}

/** Spear or pike upright through the right fist along SPEAR_AXIS: shaft, socket, a four-sided leaf head. */
export function heldSpear(p: Parts, s: SpearSpec): V3 {
  const g = p.gripR;
  const up = SPEAR_AXIS;
  const back = s.below ?? (g[1] - 0.14) / up[1];
  const tip = s.len - back;
  const base = along(g, up, tip - s.head);
  shaft(p, F, g, up, back, tip - s.head + 0.02, s.r, { color: s.wood });
  const metal = { color: s.headColor ?? STEEL, shine: 0.85 };
  if (s.butt !== undefined) p.hold(F, 'metal', rod(along(g, up, -back - 0.02), along(g, up, -back + 0.07), s.r * 1.15, 5), { color: s.butt, shine: 0.6 });
  if (s.tuft) p.hold(F, s.tuft[0], cyl(s.r * 2.6, s.r * 1.4, 0.12, 6, along(base, up, -0.12)), s.tuft[1]);
  p.hold(F, 'metal', rod(along(base, up, -0.07), along(base, up, 0.01), s.r * 1.25, 5), metal);
  for (const side of [[1, 0, 0], [0, 0, 1]] as const) {
    const w = side[0] ? s.width : s.width * 0.55;
    p.hold(F, 'metal', strip([base, along(base, up, s.head * 0.32), along(base, up, s.head)], [w * 0.55, w, 0], 0.012, side), metal);
  }
  return along(g, up, tip);
}

// ---------------------------------------------------------------- shouldered axes and polearms

/** Frame of a shouldered weapon in the polearm carry: fist, shaft direction toward the right shoulder, blade side. */
export function shoulderFrame(p: Parts): { g: V3; d: V3; n: V3; s: V3; at: (t: number, off: number) => V3 } {
  const g = p.gripR;
  const d = dirOf(g, SHOULDER_R);
  const n = perp(d, [0, 1, 0]);
  return { g, d, n, s: unit(...cross(d, n)), at: (t, off) => offset(along(g, d, t), n, off) };
}

// The haft end must stay the item's farthest point from the fist: build.ts measures the hand axis to
// it, and the clips put the left hand on that axis and find the butt along it. A blade corner farther
// out would tilt the axis off the haft by about 10 degrees.

/** Dane axe: a long two-handed haft over the right shoulder and a broad thin crescent blade. */
export function daneAxe(p: Parts, wood: number): void {
  const { g, d, at } = shoulderFrame(p);
  shaft(p, F, g, d, 0.35, 1.27, 0.018, { color: wood });
  const iron = { color: IRON, shine: 0.6 };
  p.hold(F, 'metal', rod(along(g, d, 1.08), along(g, d, 1.22), 0.026, 6), iron);
  p.hold(F, 'metal', strip([at(1.14, 0.02), at(1.11, 0.12), at(1.07, 0.215)], [0.09, 0.13, 0.3], 0.012, d), iron);
  p.hold(F, 'metal', strip([at(1.07, 0.21), at(1.07, 0.238)], [0.3, 0.31], 0.01, d), { color: STEEL, shine: 1 });
  p.hold(F, 'metal', box(0.03, 0.05, 0.04, at(1.16, -0.03)), iron);
}

/** Medjay battle axe: a shorter haft over the shoulder, a half-moon bronze blade lashed to its head. */
export function battleAxe(p: Parts, wood: number, lash: number): void {
  const { g, d, at } = shoulderFrame(p);
  shaft(p, F, g, d, 0.32, 1.08, 0.017, { color: wood });
  const bronze = { color: BRONZE, shine: 0.85 };
  p.hold(F, 'metal', strip([at(0.92, 0.01), at(0.92, 0.09), at(0.92, 0.17)], [0.13, 0.15, 0.24], 0.01, d), bronze);
  p.hold(F, 'metal', strip([at(0.92, 0.165), at(0.92, 0.19)], [0.24, 0.2], 0.01, d), { color: 0xe0b878, shine: 1 });
  for (const t of [0.86, 0.98]) p.hold(F, 'leather', rod(along(g, d, t - 0.015), along(g, d, t + 0.015), 0.024, 5), { color: lash });
}

/** Partisan: a long shaft over the shoulder, a broad pointed blade with two curled flukes, a fringe under it. */
export function partisan(p: Parts, wood: number, fringe: readonly [Slot, PartOptions]): void {
  const { g, d, n, at } = shoulderFrame(p);
  shaft(p, F, g, d, 0.6, 1.66, 0.017, { color: wood });
  const steel = { color: STEEL, shine: 1 };
  p.hold(F, fringe[0], rod(along(g, d, 1.46), along(g, d, 1.58), 0.052, 7, 0.026), fringe[1]);
  p.hold(F, 'metal', rod(along(g, d, 1.6), along(g, d, 1.72), 0.024, 6), { color: 0xc9a54a, shine: 0.8 });
  p.hold(F, 'metal', strip([at(1.71, 0), at(1.8, 0), at(2.12, 0)], [0.07, 0.13, 0], 0.014, n), steel);
  for (const side of [1, -1]) p.hold(F, 'metal', strip([at(1.73, 0.03 * side), at(1.77, 0.11 * side), at(1.86, 0.15 * side)], [0.05, 0.035, 0], 0.012, d), steel);
}

// ---------------------------------------------------------------- swords

export interface SwordSpec {
  /** Blade length and width at the hilt (m). */
  blade: number;
  width: number;
  /** Leaf blade: widest two thirds of the way up (Bronze Age swords). */
  leaf?: boolean;
  /** Blade colour (steel unless given). */
  metal?: number;
  /** Cross guard width (0 for none), slot and colour. */
  guard: number;
  guardSlot?: Slot;
  guardColor?: number;
  /** Pommel: ball, a ring (the ring-pommel tachi), antennae (Iron Age) or a basket hilt. */
  pommel: 'ball' | 'ring' | 'antennae' | 'basket';
  grip?: number;
}

/** Straight sword in the right fist along SWORD_AXIS. */
export function straightSword(p: Parts, s: SwordSpec): void {
  const g = p.gripR;
  const d = SWORD_AXIS;
  const side: V3 = [1, 0, 0];
  const gs = s.guardSlot ?? 'metal';
  const go = { color: s.guardColor, shine: 0.8 };
  p.hold(F, 'leather', rod(along(g, d, -0.09), along(g, d, 0.07), 0.016, 5), { color: s.grip });
  if (s.pommel === 'ball') p.hold(F, gs, ball(0.026, along(g, d, -0.1), [1, 1, 1], 6, 4), go);
  // The ring stands in the blade's plane (its axis square to the flat), as the grip runs on into it.
  else if (s.pommel === 'ring') p.hold(F, gs, ring(0.032, 0.008, along(g, d, -0.12), [-59, 0, 0], undefined, 3, 8), go);
  else if (s.pommel === 'antennae') p.hold(F, gs, strip([offset(along(g, d, -0.12), side, -0.05), along(g, d, -0.095), offset(along(g, d, -0.12), side, 0.05)], [0.02, 0.026, 0.02], 0.02, d), go);
  else {
    // Basket hilt: a cage of bars round the fist from the guard to the pommel.
    p.hold(F, gs, ball(0.024, along(g, d, -0.1), [1, 1, 1], 6, 4), go);
    p.hold(F, gs, ring(0.055, 0.006, along(g, d, 0.0), [-59, 0, 0], [1, 1, 1.15], 3, 8), go);
    for (const a of [-0.045, 0.045]) p.hold(F, gs, rod(offset(along(g, d, 0.07), side, a), offset(along(g, d, -0.08), side, a * 0.4), 0.006, 3), go);
  }
  if (s.guard > 0) p.hold(F, gs, strip([along(g, d, 0.065), along(g, d, 0.09)], [s.guard, s.guard], 0.03, side), go);
  const b0 = along(g, d, 0.09);
  const pts = s.leaf ? [b0, along(b0, d, s.blade * 0.6), along(b0, d, s.blade * 0.85), along(b0, d, s.blade)] : [b0, along(b0, d, s.blade * 0.8), along(b0, d, s.blade)];
  const widths = s.leaf ? [s.width * 0.8, s.width * 1.15, s.width * 0.8, 0] : [s.width, s.width * 0.8, 0];
  p.hold(F, 'metal', strip(pts, widths, 0.012, side), { color: s.metal ?? STEEL, shine: 1 });
}

/** Curved sword along SWORD_AXIS, its tip swept back: katana, tachi or a Mamluk saber. Width and curve share a plane. */
export function curvedSword(p: Parts, blade: number, sweep: number, guard: readonly [Slot, PartOptions], grip: number, tsuba = false): void {
  const g = p.gripR;
  const d = SWORD_AXIS;
  const n = perp(d, [0, 0, -1]);
  p.hold(F, 'leather', rod(along(g, d, -0.16), along(g, d, 0.07), 0.017, 5), { color: grip });
  if (tsuba) p.hold(F, guard[0], disc(0.042, 0.012, 8, along(g, d, 0.08), [-58, 0, 0]), guard[1]);
  else p.hold(F, guard[0], strip([along(g, d, 0.065), along(g, d, 0.09)], [0.15, 0.15], 0.026, [1, 0, 0]), guard[1]);
  const b0 = along(g, d, 0.09);
  p.hold(
    F,
    'metal',
    strip(
      [b0, offset(along(b0, d, blade * 0.42), n, sweep * 0.2), offset(along(b0, d, blade * 0.78), n, sweep * 0.6), offset(along(b0, d, blade), n, sweep)],
      // A broad, bright silhouette keeps the diagonal readable even when the strip
      // turns edge-on to the battle camera during the return cut.
      tsuba ? [0.049, 0.046, 0.039, 0] : [0.036, 0.036, 0.034, 0],
      tsuba ? 0.019 : 0.01,
      n,
    ),
    { color: tsuba ? 0xe2edff : STEEL, shine: 1 },
  );
}

/** Khopesh: a straight shank from the hilt, then a sickle blade bowing forward with its tip hooked back. */
export function khopesh(p: Parts, hilt: number, cap: number): void {
  const g = p.gripR;
  const d = SWORD_AXIS;
  const n = perp(d, [0, 0, 1]);
  const at = (u: number, v: number): V3 => offset(along(g, d, u), n, v);
  p.hold(F, 'wood', rod(at(-0.1, 0), at(0.07, 0), 0.018, 5), { color: hilt });
  p.hold(F, 'accent', ball(0.024, at(-0.105, 0), [1, 0.8, 1], 6, 4), { color: cap, shine: 0.8 });
  p.hold(F, 'accent', rod(at(0.06, 0), at(0.085, 0), 0.024, 5), { color: cap, shine: 0.8 });
  const bronze = { color: BRONZE, shine: 0.9 };
  p.hold(F, 'metal', strip([at(0.08, 0), at(0.25, 0.005)], [0.026, 0.03], 0.012, n), bronze);
  p.hold(F, 'metal', strip([at(0.25, 0.005), at(0.33, 0.04), at(0.42, 0.075), at(0.5, 0.075), at(0.555, 0.035), at(0.565, -0.02)], [0.03, 0.06, 0.07, 0.065, 0.045, 0], 0.01, n), bronze);
}

// ---------------------------------------------------------------- ranged items

/** Sling hanging from the right fist: a finger loop, two cords and a leather pouch cradling a stone. */
export function heldSling(p: Parts, len: number, leather: number): void {
  const g = p.gripR;
  const pouch: V3 = [g[0], g[1] - len, g[2]];
  const cord = { color: CORD };
  p.hold(F, 'leather', ring(0.02, 0.006, [g[0], g[1] - 0.035, g[2]], [0, 90, 0], undefined, 3, 6), cord);
  for (const s of [1, -1]) p.hold(F, 'leather', rod([g[0], g[1] - 0.05, g[2] + 0.01 * s], [pouch[0], pouch[1] + 0.03, pouch[2] + 0.045 * s], 0.0065, 3), cord);
  p.hold(F, 'leather', box(0.06, 0.04, 0.1, pouch), { color: leather });
  // The stone shows only while the sling is loaded.
  p.hold(F, 'cloth1', ball(0.03, [pouch[0], pouch[1] + 0.025, pouch[2]], [1, 0.9, 1], 5, 4), { color: 0x9a968e, group: ToolGroup.Stone });
}

/**
 * A round clay fire pot with a short neck and a rag stuffed in it, burning when `lit`. `group` puts a
 * pot in hand in its item group (it shows only until it is thrown).
 */
export function firePot(p: Parts, bone: Bone, at: V3, r: number, held: boolean, lit: boolean, group: number = ToolGroup.None): void {
  const add = held ? p.hold.bind(p) : p.add.bind(p);
  add(bone, 'wood', ball(r, at, [1, 1.08, 1], 7, 5), { color: 0x9a6340, group });
  add(bone, 'wood', cyl(r * 0.36, r * 0.5, r * 0.6, 6, [at[0], at[1] + r * 1.15, at[2]]), { color: 0x7e5034, group });
  add(bone, 'wood', ring(r * 0.72, r * 0.1, [at[0], at[1] + r * 0.2, at[2]], undefined, undefined, 3, 8), { color: 0x2a1c12, group });
  if (!lit) {
    add(bone, 'cloth1', box(r * 0.5, r * 0.4, r * 0.5, [at[0], at[1] + r * 1.55, at[2]]), { color: 0xd8ccb0, group });
    return;
  }
  add(bone, 'cloth1', box(r * 0.55, r * 0.55, r * 0.55, [at[0], at[1] + r * 1.6, at[2]], [45, 45, 0]), { color: EMBER, group });
  add(bone, 'cloth1', cone(r * 0.25, r * 0.7, 4, [at[0], at[1] + r * 2.2, at[2]]), { color: EMBER_CORE, group });
}

/** The lit fire pot on the right fist, flame up, in the Pot item group. */
export function heldFirePot(p: Parts): void {
  const g = p.gripR;
  firePot(p, F, [g[0], g[1] + 0.07, g[2] + 0.02], 0.06, true, true, ToolGroup.Pot);
}

/** Quiver tube from `bottom` to `mouth` on a bone, with bands and arrows out of the top. */
export function quiver(p: Parts, bone: Bone, bottom: V3, mouth: V3, r: number, slot: Slot, opts: PartOptions, count: number, bands?: readonly [Slot, PartOptions]): void {
  const d = dirOf(bottom, mouth);
  p.add(bone, slot, rod(bottom, mouth, r * 0.9, 6, r), opts);
  if (bands) {
    const len = Math.hypot(mouth[0] - bottom[0], mouth[1] - bottom[1], mouth[2] - bottom[2]);
    for (const t of [0.12, len - 0.06]) p.add(bone, bands[0], rod(along(bottom, d, t - 0.015), along(bottom, d, t + 0.015), r * 1.12, 6), bands[1]);
  }
  arrows(p, bone, mouth, d, count, 0.2);
}

/** A simple bow profile: `len` tip to tip, the grip in the middle, the limbs bowing `bend` toward the front. */
export function selfBowProfile(len: number, bend: number): [number, number][] {
  const prof: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    prof.push([(u - 0.5) * len, bend * Math.sin(Math.PI * u) - bend]);
  }
  return prof;
}

/** The yumi: `len` tip to tip, the grip a third of the way up (asymmetric), as the Bushi Archers carry it. */
export function yumiProfile(len: number, bulge: number): [number, number][] {
  const below = len * 0.34;
  const prof: [number, number][] = [];
  const f = (u: number): number => bulge * Math.sin(Math.PI * u) - bulge * Math.sin((Math.PI * below) / len);
  for (const u of [0, 0.09, 0.18, 0.27, below / len, 0.45, 0.57, 0.69, 0.8, 0.9, 1]) prof.push([u * len - below, f(u)]);
  return prof;
}

/** Angular New Kingdom composite bow: straight limbs angled back from the grip, the tips flicked forward. String [1, 5]. */
export const ANGULAR_BOW: readonly (readonly [number, number])[] = [
  [-0.64, -0.1],
  [-0.58, -0.13],
  [-0.3, -0.065],
  [0, 0],
  [0.3, -0.065],
  [0.58, -0.13],
  [0.64, -0.1],
];

// ---------------------------------------------------------------- shields

export interface ShieldSpec {
  /** Outline in the face plane (x left, y up), meters from the centre. */
  outline: readonly (readonly [number, number])[];
  /** Centre below the left fist (m); board thickness. */
  drop: number;
  thick?: number;
  /** Face turned toward the left (degrees). */
  yaw?: number;
  /** Board (shows as the rim round the face): slot and options. */
  board: readonly [Slot, PartOptions];
  /** Share of the board the player colour face covers. */
  face?: number;
  /** Player face shade (white = pure player colour). */
  faceColor?: number;
}

export interface ShieldFrame {
  /** A point on the face plane (x left, y up from the centre), `dz` in front of the board. */
  at(x: number, y: number, dz: number): V3;
  yaw: number;
}

/** A flat shield on the left forearm (shield carry): a board and a player colour face. Returns its face frame. */
export function heldShield(p: Parts, s: ShieldSpec): ShieldFrame {
  const gl = p.gripL;
  const yaw = s.yaw ?? 12;
  const thick = s.thick ?? 0.03;
  const c: V3 = [gl[0] + 0.03, gl[1] - s.drop, gl[2] + 0.05];
  const sn = Math.sin((yaw * Math.PI) / 180);
  const cs = Math.cos((yaw * Math.PI) / 180);
  const at = (x: number, y: number, dz: number): V3 => [c[0] + x * cs + dz * sn, c[1] + y, c[2] - x * sn + dz * cs];
  const k = s.face ?? 0.9;
  p.hold(Bone.ForearmL, s.board[0], slab(s.outline, thick, c, [0, yaw, 0]), s.board[1]);
  p.hold(Bone.ForearmL, 'player', slab(s.outline, 0.012, at(0, 0, thick / 2), [0, yaw, 0], [k, k, 1]), { color: s.faceColor });
  return { at, yaw };
}

/** A shield slung on the back, face out (-z), centred at `c`. */
export function backShield(p: Parts, outline: readonly (readonly [number, number])[], c: V3, board: readonly [Slot, PartOptions], roll = 0): void {
  p.add(Bone.Torso, board[0], slab(outline, 0.03, c, [0, 180, roll]), board[1]);
  p.add(Bone.Torso, 'player', slab(outline, 0.012, [c[0], c[1], c[2] - 0.02], [0, 180, roll], [0.88, 0.88, 1]));
}

/** Closed outline of an ellipse (w by h) with `n` points. */
export function ellipse(w: number, h: number, n = 12): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([(Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2]);
  }
  return out;
}

/** Closed outline of a shield with straight sides and a round top (Egyptian shields): w wide, h tall. */
export function archTop(w: number, h: number, taper = 0, n = 5): [number, number][] {
  const out: [number, number][] = [
    [-w / 2 + taper, -h / 2],
    [w / 2 - taper, -h / 2],
  ];
  const r = w / 2;
  const top = h / 2 - r;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI;
    out.push([Math.cos(a) * r, top + Math.sin(a) * r]);
  }
  return out;
}

/** A rectangle w by h, its corners cut by `cut`. */
export function rect(w: number, h: number, cut = 0): [number, number][] {
  const x = w / 2;
  const y = h / 2;
  if (cut <= 0) return [[-x, -y], [x, -y], [x, y], [-x, y]];
  return [[-x + cut, -y], [x - cut, -y], [x, -y + cut], [x, y - cut], [x - cut, y], [-x + cut, y], [-x, y - cut], [-x, -y + cut]];
}

/** A bead or a stud on a shield face, pointing out along the face normal. */
export function stud(p: Parts, f: ShieldFrame, x: number, y: number, dz: number, r: number, slot: Slot, opts: PartOptions): void {
  // 'XYZ' order turns about z first: -yaw there, then +90 about x, lays the cone's +y on the face
  // normal (sin yaw, 0, cos yaw). A yaw about y would spin the cone about its own axis instead.
  p.hold(Bone.ForearmL, slot, cone(r, r * 0.9, 6, f.at(x, y, dz + r * 0.45), [90, 0, -f.yaw]), opts);
}

/** A flat patch on a shield face (cowhide spots, painted bands): a small slab. */
export function patch(p: Parts, f: ShieldFrame, outline: readonly (readonly [number, number])[], x: number, y: number, dz: number, slot: Slot, opts: PartOptions): void {
  p.hold(Bone.ForearmL, slot, slab(outline, 0.008, f.at(x, y, dz), [0, f.yaw, 0]), opts);
}

// ---------------------------------------------------------------- body marks

/** Hanging sheath or scabbard at the left hip, from the hilt end `a` to the tip `b`, with its hilt above. */
export function scabbard(p: Parts, a: V3, b: V3, r: number, sheath: readonly [Slot, PartOptions], hilt: readonly [Slot, PartOptions], hiltLen = 0.2): void {
  const d = dirOf(a, b);
  p.add(Bone.Pelvis, sheath[0], rod(a, b, r, 5, r * 0.8), sheath[1]);
  p.add(Bone.Pelvis, hilt[0], rod(along(a, d, -hiltLen), a, r * 0.75, 5), hilt[1]);
}

/** Radius (m) of the body's thigh at height y in the rest pose (addBody: 0.065 at 0.45 m to 0.089 at 0.96 m). */
export const thighRadius = (y: number): number => 0.065 + (0.024 * (y - 0.45)) / 0.51;
/** Radius (m) of the body's shin at height y in the rest pose (addBody: 0.047 at 0.06 m to 0.065 at 0.51 m). */
export const shinRadius = (y: number): number => 0.047 + (0.018 * (y - 0.06)) / 0.45;
/** How far a band given a limb's radius stands proud of it (m). */
const RING_PAD = 0.003;

/**
 * Bands painted round a limb (woad, checks, leg wraps): open rings on `bone` at centre x and heights.
 * `r` is the ring radius, or the limb's radius by height: then each ring follows the limb's taper,
 * RING_PAD proud of it, so none sinks into the wider part of a limb.
 */
export function limbRings(p: Parts, bone: Bone, x: number, ys: readonly number[], r: number | ((y: number) => number), slot: Slot, opts: PartOptions, h = 0.022): void {
  for (const y of ys) {
    const top = typeof r === 'number' ? r : r(y + h / 2) + RING_PAD;
    const bottom = typeof r === 'number' ? r : r(y - h / 2) + RING_PAD;
    p.add(bone, slot, sheet(top, bottom, h, 6, 0, 360, [x, y, 0]), opts);
  }
}
