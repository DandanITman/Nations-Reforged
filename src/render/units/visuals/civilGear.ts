// Civil gear (docs/GDD.md sections 3 and 5.8): work tools, staffs, books, bags, hats and robes of the
// civil units. Held items follow the carry poses in anim/carry.ts: every work tool runs along
// TOOL_AXIS from the right fist (so the work clips hold any of them), staffs stand upright (+y)
// through it. A citizen carries all four tools, each in its own ToolGroup; the renderer shows the
// one his job needs.

import { Bone } from '../rig';
import { along, ball, box, chain, cone, cyl, disc, offset, perp, ring, rod, strip, taper, unit, type V3 } from './shapes';
import { ToolGroup, type PartOptions, type Parts, type Slot } from './types';

/** Shaft direction of every work tool in the carry pose (model space): up the right side, a little forward and out. */
export const TOOL_AXIS: V3 = unit(-0.06, 0.96, 0.24);

/** Distance from the fist along the tool axis to the hoe blade, the axe head, the pick head and the mallet head (m). */
export const HOE_LEN = 1.2;
export const AXE_LEN = 0.74;
export const PICK_LEN = 0.9;
export const MALLET_LEN = 0.48;

const IRON = 0x45464a;
const IRON_EDGE = 0x8d9298;
const PAPER = 0xfafaf4;

/** Cross product. */
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Tool frame in the carry pose: fist, shaft direction, forward (blade side) and sideways. */
function frame(p: Parts): { g: V3; d: V3; f: V3; s: V3 } {
  const d = TOOL_AXIS;
  const f = perp(d, [0, 0, 1]);
  return { g: p.gripR, d, f, s: unit(...cross(d, f)) };
}

/** Wooden shaft along the tool axis, from `back` behind the fist to `ahead` in front of it. */
function haft(p: Parts, back: number, ahead: number, r: number, wood: number, group: number): void {
  const { g, d } = frame(p);
  p.hold(Bone.ForearmR, 'wood', rod(along(g, d, -back), along(g, d, ahead), r, 5, r * 0.85), { color: wood, group });
}

/**
 * Hoe blade direction in the carry frame: degrees from forward (`f`) toward sideways (`s`). The hoe
 * clip (anim/clipsWork.ts) rolls the forearm so that this line lies in the swing plane on the soil
 * side of the handle through the raise, the blow and the drag (play-test round 6: along `f` the blade
 * pointed up at the blow, so the hoe looked upside down).
 */
export const HOE_BLADE_DEG = -120;
/** The blade leans back toward the fist by this much per unit of blade, like a draw hoe. */
export const HOE_LEAN = 0.1;
/** Fist to the hoe's cutting edge along the blade (m). */
export const HOE_EDGE = 0.245;

/** Hoe blade line (from the handle's far end to the edge) and its width axis in the carry frame. */
export function hoeBlade(): { q: V3; w: V3 } {
  const d = TOOL_AXIS;
  const f = perp(d, [0, 0, 1]);
  const s = unit(...cross(d, f));
  const a = (HOE_BLADE_DEG * Math.PI) / 180;
  const c = Math.cos(a);
  const n = Math.sin(a);
  const q = unit(c * f[0] + n * s[0] - HOE_LEAN * d[0], c * f[1] + n * s[1] - HOE_LEAN * d[1], c * f[2] + n * s[2] - HOE_LEAN * d[2]);
  const w: V3 = [c * s[0] - n * f[0], c * s[1] - n * f[1], c * s[2] - n * f[2]];
  return { q, w };
}

/** Draw hoe: the fist low on a long handle, a broad blade at its far end (it bites the soil when swung). */
export function hoe(p: Parts, wood: number): void {
  const { g, d } = frame(p);
  const { q, w } = hoeBlade();
  const group = ToolGroup.Hoe;
  haft(p, 0.1, HOE_LEN + 0.04, 0.016, wood, group);
  const top = along(g, d, HOE_LEN);
  const iron = { color: IRON, shine: 0.5, group };
  p.hold(Bone.ForearmR, 'metal', rod(along(top, d, -0.05), along(top, d, 0.05), 0.024, 5), iron);
  p.hold(Bone.ForearmR, 'metal', strip([offset(top, q, 0.01), offset(top, q, 0.09), offset(top, q, 0.22)], [0.07, 0.16, 0.19], 0.014, w), iron);
  p.hold(Bone.ForearmR, 'metal', strip([offset(top, q, 0.215), offset(top, q, HOE_EDGE)], [0.19, 0.19], 0.016, w), { color: IRON_EDGE, shine: 0.9, group });
}

/** Felling axe: a straight handle and a broad bit facing forward at its top. */
export function axe(p: Parts, wood: number): void {
  const { g, d, f } = frame(p);
  const group = ToolGroup.Axe;
  haft(p, 0.07, AXE_LEN + 0.08, 0.018, wood, group);
  const h = along(g, d, AXE_LEN);
  const iron = { color: IRON, shine: 0.5, group };
  p.hold(Bone.ForearmR, 'metal', rod(offset(h, f, -0.06), offset(h, f, 0.03), 0.032, 6), iron);
  p.hold(Bone.ForearmR, 'metal', strip([offset(h, f, 0.02), offset(h, f, 0.12), offset(h, f, 0.19)], [0.08, 0.11, 0.2], 0.026, d), iron);
  p.hold(Bone.ForearmR, 'metal', strip([offset(h, f, 0.185), offset(h, f, 0.21)], [0.2, 0.21], 0.02, d), { color: IRON_EDGE, shine: 0.95, group });
}

/**
 * Mattock pick: a handle and a long two-pointed head across its top, both points curving down. The
 * head runs half way between forward and sideways in the carry frame: the pick clip (anim/clipsWork.ts)
 * turns the forearm so that this line lies in the swing plane at the raise and the blow (play-test
 * round 5; along `f` alone it swung sideways).
 */
export function pick(p: Parts, wood: number): void {
  const { g, d, f, s } = frame(p);
  const group = ToolGroup.Pick;
  haft(p, 0.07, PICK_LEN + 0.06, 0.018, wood, group);
  const h = along(g, d, PICK_LEN);
  const a = unit(f[0] + s[0], f[1] + s[1], f[2] + s[2]);
  p.hold(Bone.ForearmR, 'metal', rod(along(h, d, -0.06), along(h, d, 0.05), 0.032, 6), { color: IRON, shine: 0.5, group });
  for (const side of [1, -1]) {
    const pts: V3[] = [h, offset(offset(h, a, 0.14 * side), d, -0.015), offset(offset(h, a, 0.26 * side), d, -0.06), offset(offset(h, a, 0.35 * side), d, -0.12)];
    p.hold(Bone.ForearmR, 'metal', chain(pts, 0.032, 0.006, 5), { color: IRON, shine: 0.6, group });
  }
}

/**
 * Mallet head line in the carry frame. It runs sideways (`s`), not forward: the hammer clips
 * (anim/clipsWork.ts) turn the forearm a quarter turn on the way to the blow, so this line lies in the
 * swing plane and a flat face lands on the work (play-test round 16: along `f` the head lay across the
 * swing and the mallet struck with its side).
 */
export function malletHead(): V3 {
  const d = TOOL_AXIS;
  return unit(...cross(d, perp(d, [0, 0, 1])));
}

/** Carpenter's mallet: a short handle and a big wooden head across its top. */
export function mallet(p: Parts, wood: number, head: number): void {
  const { g, d } = frame(p);
  const a = malletHead();
  const group = ToolGroup.Hammer;
  haft(p, 0.06, MALLET_LEN - 0.02, 0.017, wood, group);
  const h = along(g, d, MALLET_LEN);
  p.hold(Bone.ForearmR, 'wood', rod(offset(h, a, -0.11), offset(h, a, 0.11), 0.062, 7), { color: head, group });
  for (const side of [1, -1]) {
    p.hold(Bone.ForearmR, 'metal', rod(offset(h, a, 0.085 * side), offset(h, a, 0.1 * side), 0.066, 7), { color: IRON, shine: 0.6, group });
  }
}

/** All four citizen tools, each in its own group. */
export function toolSet(p: Parts, wood: number, malletHead: number): void {
  hoe(p, wood);
  axe(p, wood);
  pick(p, wood);
  mallet(p, wood, malletHead);
}

/**
 * Staff upright in the right fist from just over the ground to `top` meters above the ground (rest
 * pose model space). Returns its top.
 */
export function staff(p: Parts, top: number, r: number, opts: PartOptions = {}): V3 {
  const g = p.gripR;
  p.hold(Bone.ForearmR, 'wood', rod([g[0], 0.03, g[2]], [g[0], top, g[2]], r, 6, r * 0.8), opts);
  return [g[0], top, g[2]];
}

/** A short goad (driving stick) upright in the right fist: `len` above the fist and 0.35 below. */
export function goad(p: Parts, len: number, wood: number): void {
  const g = p.gripR;
  p.hold(Bone.ForearmR, 'wood', rod([g[0], g[1] - 0.35, g[2]], [g[0], g[1] + len, g[2]], 0.013, 5, 0.008), { color: wood });
}

/** Book pressed upright against the right fist: cover, cream page edges, a clasp. */
export function book(p: Parts, cover: number, clasp: number): void {
  const g = p.gripR;
  const c: V3 = [g[0] + 0.045, g[1] + 0.05, g[2] + 0.03];
  p.hold(Bone.ForearmR, 'leather', box(0.05, 0.26, 0.19, c), { color: cover });
  p.hold(Bone.ForearmR, 'cloth1', box(0.034, 0.24, 0.18, [c[0], c[1], c[2] + 0.012]), { color: 0xeee6cf });
  p.hold(Bone.ForearmR, 'accent', box(0.056, 0.03, 0.04, [c[0], c[1], c[2] + 0.085]), { color: clasp, shine: 0.8 });
}

/** Bag at the left hip on a strap across the chest from the right shoulder. */
export function satchel(p: Parts, slot: Slot, opts: PartOptions = {}, strap: Slot = slot, strapOpts: PartOptions = opts): void {
  p.add(Bone.Pelvis, slot, box(0.08, 0.2, 0.22, [0.215, 0.88, 0.02], [0, 0, 6]), opts);
  p.add(Bone.Pelvis, slot, box(0.09, 0.05, 0.23, [0.219, 0.985, 0.02], [0, 0, 6]), opts);
  p.add(Bone.Torso, strap, box(0.045, 0.66, 0.252, [0, 1.23, 0], [0, 0, 36]), strapOpts);
}

/** Conical straw hat (sugegasa or a field hat): base radius r at height y, a band round the crown. */
export function strawHat(p: Parts, r: number, h: number, y: number, straw: number, band: Slot = 'player', bandOpts: PartOptions = {}): void {
  p.add(Bone.Head, 'leather', cone(r, h, 12, [0, y + h / 2, 0]), { color: straw });
  p.add(Bone.Head, 'leather', cyl(r * 0.98, r, 0.014, 12, [0, y, 0]), { color: shade(straw, 0.8) });
  p.add(Bone.Head, band, ring(r * 0.56, 0.024, [0, y + h * 0.44, 0], undefined, undefined, 4, 12), bandOpts);
}

/** Round brimmed hat: crown radius rc and height, brim radius rb, brim at height y. */
export function brimHat(p: Parts, slot: Slot, rc: number, rb: number, crown: number, y: number, opts: PartOptions = {}): void {
  p.add(Bone.Head, slot, cyl(rb, rb, 0.02, 12, [0, y, 0]), opts);
  p.add(Bone.Head, slot, cyl(rc * 0.9, rc, crown, 10, [0, y + crown / 2, 0]), opts);
}

/** Linen head wrap round the crown, with a tail hanging behind. */
export function headWrap(p: Parts, slot: Slot, opts: PartOptions = {}, tail = true): void {
  p.add(Bone.Head, slot, ball(0.128, [0, 1.655, -0.01], [1.02, 0.72, 1.08], 8, 5), opts);
  p.add(Bone.Head, slot, ring(0.118, 0.026, [0, 1.64, -0.005], [4, 0, 0], undefined, 4, 10), opts);
  if (tail) p.add(Bone.Head, slot, box(0.09, 0.2, 0.025, [0, 1.52, -0.13], [14, 0, 0]), opts);
}

/** Short cropped hair. */
export function hair(p: Parts): void {
  p.add(Bone.Head, 'hair', ball(0.117, [0, 1.625, -0.016], [1, 1, 1.02], 7, 5));
}

/** Beard on the chin. */
export function beard(p: Parts, w = 0.13, h = 0.08): void {
  p.add(Bone.Head, 'hair', box(w, h, 0.06, [0, 1.515, 0.078]));
}

/** Wide robe sleeves on each arm (scholars, priests, merchants). */
export function robeSleeves(p: Parts, slot: Slot, opts: PartOptions = {}, width = 0.16): void {
  for (const side of [1, -1]) {
    const upper = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const fore = side > 0 ? Bone.ForearmL : Bone.ForearmR;
    p.add(upper, slot, box(width - 0.01, 0.27, width - 0.01, [0.226 * side, 1.27, 0]), opts);
    p.add(fore, slot, box(width, 0.22, width + 0.01, [0.218 * side, 1.0, 0.004]), opts);
  }
}

/** Gown on the pelvis from the waist down to `bottom`, flaring by `flare` (m) at the hem. */
export function gown(p: Parts, slot: Slot, bottom: number, flare: number, opts: PartOptions = {}): void {
  const y1 = 1.05;
  p.add(Bone.Pelvis, slot, taper(0.33 + flare, 0.23 + flare * 0.8, 0.33, 0.23, y1 - bottom, [0, (y1 + bottom) / 2, 0]), opts);
}

/** White paper streamers (shide) hanging round a point, on the right hand item. */
export function shide(p: Parts, at: V3, count: number, len: number): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const dx = Math.cos(a) * 0.035;
    const dz = Math.sin(a) * 0.035;
    const pts: V3[] = [
      [at[0] + dx, at[1], at[2] + dz],
      [at[0] + dx * 1.7 + 0.02, at[1] - len * 0.35, at[2] + dz * 1.7],
      [at[0] + dx * 1.9 - 0.02, at[1] - len * 0.7, at[2] + dz * 1.9],
      [at[0] + dx * 2.1, at[1] - len, at[2] + dz * 2.1],
    ];
    p.hold(Bone.ForearmR, 'cloth1', strip(pts, [0.034, 0.034, 0.034, 0.03], 0.006, [-dz, 0, dx]), { color: PAPER, double: true });
  }
}

/** Cross atop a staff whose top is at `top` (rest pose model space). */
export function staffCross(p: Parts, top: V3, slot: Slot, opts: PartOptions = {}): void {
  p.hold(Bone.ForearmR, slot, box(0.034, 0.3, 0.034, [top[0], top[1] + 0.12, top[2]]), opts);
  p.hold(Bone.ForearmR, slot, box(0.2, 0.034, 0.034, [top[0], top[1] + 0.17, top[2]]), opts);
}

/** Leopard skin draped over the left shoulder and across the body: tan hide with dark rosettes. */
export function leopardSkin(p: Parts): void {
  const hide = { color: 0xc8913c };
  p.add(Bone.Torso, 'leather', box(0.14, 0.64, 0.262, [0, 1.22, 0], [0, 0, -32]), hide);
  // The paws hang over the left shoulder, front and back.
  p.add(Bone.Torso, 'leather', box(0.06, 0.17, 0.03, [0.15, 1.35, 0.128], [0, 0, 6]), hide);
  p.add(Bone.Torso, 'leather', box(0.06, 0.19, 0.03, [0.16, 1.32, -0.128], [0, 0, 6]), hide);
  const spots: V3[] = [
    [0.08, 1.4, 0.133],
    [-0.02, 1.25, 0.136],
    [-0.11, 1.11, 0.133],
    [0.04, 1.32, 0.135],
    [0.09, 1.38, -0.133],
    [0.0, 1.24, -0.136],
    [-0.1, 1.08, -0.131],
  ];
  for (const s of spots) p.add(Bone.Torso, 'hair', box(0.04, 0.04, 0.012, s, [0, 0, 20]), { color: 0x2a1c12 });
}

/** Broad collar (wesekh) round the neck in gold and lapis rows. */
export function broadCollar(p: Parts, gold: number, lapis: number): void {
  p.add(Bone.Torso, 'accent', cyl(0.13, 0.205, 0.05, 12, [0, 1.43, 0.004], undefined, [1, 1, 0.82]), { color: gold, shine: 0.8 });
  p.add(Bone.Torso, 'accent', cyl(0.205, 0.232, 0.035, 12, [0, 1.39, 0.004], undefined, [1, 1, 0.8]), { color: lapis, shine: 0.5 });
}

/** Horn on a cord at the right hip. */
export function horn(p: Parts, color: number): void {
  const a: V3 = [-0.225, 0.86, 0.06];
  const b: V3 = [-0.205, 0.98, -0.12];
  p.add(Bone.Pelvis, 'accent', rod(a, b, 0.012, 5, 0.042), { color, shine: 0.6 });
  p.add(Bone.Pelvis, 'accent', ring(0.044, 0.008, b, undefined, undefined, 3, 8), { color: 0x3a2a1a });
}

/** Furoshiki bundle on the back: a big cloth-wrapped box, its corners knotted over the chest. */
export function backBundle(p: Parts, slot: Slot, opts: PartOptions = {}): void {
  p.add(Bone.Torso, slot, box(0.36, 0.34, 0.22, [0, 1.3, -0.23], [6, 0, 0]), opts);
  p.add(Bone.Torso, slot, ball(0.06, [0, 1.5, -0.15], [1.4, 0.8, 1], 6, 4), opts);
  p.add(Bone.Torso, slot, box(0.045, 0.3, 0.255, [0.1, 1.33, 0.005], [0, 0, -14]), opts);
  p.add(Bone.Torso, slot, box(0.045, 0.3, 0.255, [-0.1, 1.33, 0.005], [0, 0, 14]), opts);
}

/** A quill and ink horn at the belt (scholars). */
export function inkHorn(p: Parts, color: number): void {
  p.add(Bone.Pelvis, 'accent', cyl(0.025, 0.03, 0.09, 6, [0.2, 0.96, 0.08], [0, 0, 10]), { color });
  p.add(Bone.Pelvis, 'cloth1', strip([[0.205, 0.98, 0.08], [0.23, 1.14, 0.09]], [0.03, 0.006], 0.004, [0, 0, 1]), { color: PAPER, double: true });
}

/** A disc-shaped hat crown top, for flat caps. */
export function capTop(p: Parts, slot: Slot, r: number, y: number, opts: PartOptions = {}): void {
  p.add(Bone.Head, slot, disc(r, 0.04, 10, [0, y, 0], [90, 0, 0]), opts);
}

/** Darken (k < 1) or lighten an sRGB hex colour. */
export function shade(hex: number, k: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
}
