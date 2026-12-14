// Milestone 5 gear (docs/GDD.md sections 3 and 10.2, TECH 24.7): the generals' tall back standards
// (a Sengoku nobori, a Mamluk sanjak with its crescent, an English standard with the St George hoist),
// the taisho's war fan and horo, and the engineers' kit: spades and shovels in the citizen Hoe group
// (authored along TOOL_AXIS like every work tool, so the work clips dig with them), a miner's lamp, a
// gabion basket and a fascine bundle. Standards ride on the back (the left hand holds the reins), each
// pole in a holder at the waist and the shoulders, the flag in the player colour.

import { Bone } from '../rig';
import { TOOL_AXIS } from './civilGear';
import { along, ball, box, cone, cyl, disc, offset, perp, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import { ToolGroup, type PartOptions, type Parts, type Slot } from './types';

const T = Bone.Torso;
const F = Bone.ForearmR;
const IRON = 0x45464a;
const IRON_EDGE = 0x8d9298;
/** Brightest warm colours a vertex can carry (the unit material has no emissive). */
const FLAME = 0xffb03a;
const FLAME_CORE = 0xffe9a8;

/** Cross product. */
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------------------------------------------------------------- back standards

export interface PoleSpec {
  /** Pole line z on the back (m, negative) and its top height (rest pose, m). */
  back: number;
  top: number;
  r: number;
  /** Holder slot and colour at the waist and between the shoulder blades. */
  holder: readonly [Slot, PartOptions];
}

/** A standard pole on the back in two holders, leaning back a little. Returns the pole top. */
export function backPole(p: Parts, s: PoleSpec): V3 {
  const [hs, ho] = s.holder;
  p.add(T, hs, box(0.08, 0.12, 0.06, [0, 1.13, s.back]), ho);
  p.add(T, hs, box(0.07, 0.05, 0.06, [0, 1.42, s.back - 0.005]), ho);
  const top: V3 = [0, s.top, s.back - 0.05];
  p.add(T, 'wood', rod([0, 1.06, s.back - 0.01], top, s.r, 5, s.r * 0.8));
  return top;
}

/**
 * Nobori (umajirushi of a taisho): a tall banner hung from a cross bar at the pole top, one long edge
 * along the pole, in the player colour with a gold mon and a gilded finial.
 */
export function nobori(p: Parts, w: number, h: number, back: number, mon: number): void {
  const top = backPole(p, { back, top: 1.78 + h, r: 0.014, holder: ['cloth2', { shine: 0.5 }] });
  const z = top[2] - 0.012;
  const bar = top[1] - 0.06;
  p.add(T, 'wood', rod([-0.01, bar, z], [w + 0.03, bar, z], 0.01, 4));
  p.add(T, 'player', box(w, h, 0.014, [0.02 + w / 2, bar - h / 2 - 0.01, z]), { double: true });
  p.add(T, 'accent', disc(w * 0.3, 0.024, 12, [0.02 + w / 2, bar - h * 0.22, z]), { color: mon, shine: 0.8 });
  p.add(T, 'accent', cone(0.03, 0.16, 6, [0, top[1] + 0.08, top[2]]), { shine: 0.9 });
}

/** A flag flying back from a pole: a wavy strip `len` long whose height runs from h0 at the hoist to h1. */
function flyingFlag(p: Parts, slot: Slot, opts: PartOptions, x: number, y: number, z: number, len: number, h0: number, h1: number, segs: number, thick = 0.014): V3 {
  const pts: V3[] = [];
  const widths: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    pts.push([x + 0.045 * Math.sin(t * Math.PI * 1.6), y - 0.05 * t, z - len * t]);
    widths.push(h0 + (h1 - h0) * t);
  }
  p.add(T, slot, strip(pts, widths, thick, [0, 1, 0]), opts);
  return pts[segs]!;
}

/** Crescent outline facing +z (horns up), outer radius r. */
function crescent(r: number): [number, number][] {
  const out: [number, number][] = [];
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const a = Math.PI * (0.05 + (0.9 * i) / n);
    out.push([Math.cos(a) * r, -Math.sin(a) * r]);
  }
  for (let i = n; i >= 0; i--) {
    const a = Math.PI * (0.05 + (0.9 * i) / n);
    out.push([Math.cos(a) * r * 0.72, -Math.sin(a) * r * 0.62 + r * 0.08]);
  }
  return out;
}

/** Mamluk sanjak: a tall pole with a gilded ball and crescent, a banner flying back with a gold hoist band. */
export function sanjak(p: Parts, back: number, gold: number): void {
  const top = backPole(p, { back, top: 2.9, r: 0.014, holder: ['leather', {}] });
  p.add(T, 'accent', ball(0.04, [top[0], top[1] + 0.03, top[2]], [1, 1, 1], 6, 4), { color: gold, shine: 0.9 });
  p.add(T, 'accent', slab(crescent(0.075), 0.014, [top[0], top[1] + 0.15, top[2]]), { color: gold, shine: 0.9 });
  const y = top[1] - 0.33;
  p.add(T, 'accent', strip([[top[0], y, top[2] - 0.012], [top[0], y - 0.004, top[2] - 0.075]], [0.5, 0.5], 0.02, [0, 1, 0]), { color: gold, shine: 0.6 });
  flyingFlag(p, 'player', {}, top[0], y, top[2] - 0.07, 0.62, 0.5, 0.36, 3);
}

/**
 * English standard: a long tapering flag flying back, the St George cross at the hoist, the fly in the
 * player colour ending in a split tail, a gilded spear point on the pole.
 */
export function standard(p: Parts, back: number, white: number, red: number, gold: number): void {
  const top = backPole(p, { back, top: 2.92, r: 0.015, holder: ['leather', {}] });
  p.add(T, 'accent', cone(0.028, 0.18, 6, [top[0], top[1] + 0.09, top[2]]), { color: gold, shine: 0.9 });
  const y = top[1] - 0.24;
  const z0 = top[2] - 0.014;
  // The hoist: a white square with a red cross standing proud of it on both sides.
  p.add(T, 'cloth1', strip([[0, y, z0], [0, y, z0 - 0.24]], [0.4, 0.4], 0.014, [0, 1, 0]), { color: white });
  p.add(T, 'cloth1', strip([[0, y, z0 - 0.09], [0, y, z0 - 0.15]], [0.4, 0.4], 0.022, [0, 1, 0]), { color: red });
  p.add(T, 'cloth1', strip([[0, y, z0], [0, y, z0 - 0.24]], [0.07, 0.07], 0.022, [0, 1, 0]), { color: red });
  const end = flyingFlag(p, 'player', {}, 0, y - 0.01, z0 - 0.235, 0.66, 0.36, 0.2, 2);
  for (const s of [1, -1]) {
    const a: V3 = [end[0], end[1] + 0.05 * s, end[2] + 0.01];
    p.add(T, 'player', strip([a, [end[0] - 0.02, end[1] + 0.09 * s, end[2] - 0.22]], [0.1, 0.0], 0.014, [0, 1, 0]));
  }
}

/** Horo: a cloak on the back puffed out by the wind like a balloon, in the player colour, gathered at the neck in a darker fold. */
export function horo(p: Parts, y: number, z: number, r: number): void {
  p.add(T, 'player', ball(r, [0, y, z], [1.05, 1.1, 0.78], 9, 6));
  p.add(T, 'player', cyl(0.05, 0.05, 0.38, 6, [0, y + 0.02, -0.15], [90, 0, 0]), { color: 0xcfcfcf });
}

/** Gunbai war fan hung at the right hip: a lacquered paddle with a sun disc, handle up in the sash. */
export function gunbai(p: Parts, lacquer: number, sun: number, gold: number): void {
  const P = Bone.Pelvis;
  const x = -0.245;
  p.add(P, 'wood', rod([x + 0.02, 1.02, 0.07], [x, 0.84, 0.1], 0.014, 5), { color: lacquer });
  const c: V3 = [x - 0.005, 0.74, 0.11];
  p.add(P, 'cloth2', disc(0.11, 0.016, 10, c, [0, 90, 0], [1, 1.12, 1]), { color: lacquer, shine: 0.6 });
  p.add(P, 'accent', disc(0.05, 0.022, 10, [c[0] - 0.003, c[1], c[2]], [0, 90, 0]), { color: sun, shine: 0.5 });
  p.add(P, 'accent', ring(0.112, 0.008, c, [-90, 90, 0], [1, 1.12, 1], 3, 12), { color: gold, shine: 0.9 });
}

// ---------------------------------------------------------------- engineers' tools

/** Tool frame in the carry pose (as civilGear): fist, shaft direction, forward (blade face) and sideways. */
function frame(p: Parts): { g: V3; d: V3; f: V3; s: V3 } {
  const d = TOOL_AXIS;
  const f = perp(d, [0, 0, 1]);
  return { g: p.gripR, d, f, s: unit(...cross(d, f)) };
}

/** Fist to the end of the spade blade (m): the hoe's reach, so a dropped spade lies where a hoe would. */
export const SPADE_LEN = 1.24;

export type SpadeStyle = 'sukii' | 'shovel' | 'spade';

/**
 * Digging tool in the Hoe group along the tool axis, the blade at the far end so the hoe clip drives
 * it into the soil ahead: a Japanese sukii (wooden blade shod with iron), an iron shovel with a pointed
 * scoop, or an English D-handled spade with an iron-shod blade.
 */
export function spade(p: Parts, style: SpadeStyle, wood: number): void {
  const { g, d, f, s } = frame(p);
  const group = ToolGroup.Hoe;
  const blade = style === 'shovel' ? 0.3 : 0.28;
  const b0 = SPADE_LEN - blade;
  p.hold(F, 'wood', rod(along(g, d, style === 'spade' ? -0.08 : -0.16), along(g, d, b0 + 0.04), 0.017, 5, 0.015), { color: wood, group });
  const iron = { color: IRON, shine: 0.55, group };
  const edge = { color: IRON_EDGE, shine: 0.9, group };
  if (style === 'shovel') {
    // Iron socket, a broad scoop tapering to a rounded point, its face dished a little forward.
    p.hold(F, 'metal', rod(along(g, d, b0 - 0.07), along(g, d, b0 + 0.03), 0.026, 6), iron);
    p.hold(F, 'metal', strip([along(g, d, b0), offset(along(g, d, b0 + 0.1), f, 0.012), offset(along(g, d, b0 + 0.22), f, 0.012), along(g, d, SPADE_LEN)], [0.17, 0.24, 0.22, 0.06], 0.012, s), iron);
    return;
  }
  if (style === 'spade') {
    // D grip at the butt: two cheeks and a cross bar.
    const butt = along(g, d, -0.08);
    for (const k of [1, -1]) p.hold(F, 'wood', rod(butt, offset(along(butt, d, -0.13), s, 0.06 * k), 0.012, 4), { color: wood, group });
    p.hold(F, 'wood', rod(offset(along(butt, d, -0.14), s, -0.075), offset(along(butt, d, -0.14), s, 0.075), 0.016, 5), { color: wood, group });
  }
  // Wooden blade (sukii) or a shod board (spade), the iron shoe at the cutting end.
  p.hold(F, 'wood', strip([along(g, d, b0), along(g, d, b0 + 0.05), along(g, d, SPADE_LEN - 0.05)], [0.1, 0.19, 0.2], 0.03, s), { color: wood, group });
  p.hold(F, 'metal', strip([along(g, d, SPADE_LEN - 0.07), along(g, d, SPADE_LEN)], [0.205, 0.2], 0.036, s), edge);
  if (style === 'spade') p.hold(F, 'metal', strip([along(g, d, b0 - 0.04), along(g, d, b0 + 0.08)], [0.05, 0.08], 0.036, s), iron);
}

// ---------------------------------------------------------------- engineers' kit

/** Miner's oil lamp hung at the left hip: an iron hook, a cup and a bright flame. */
export function minerLamp(p: Parts, at: V3): void {
  const P = Bone.Pelvis;
  p.add(P, 'metal', rod([at[0] - 0.01, at[1] + 0.22, at[2] - 0.02], [at[0], at[1] + 0.03, at[2]], 0.007, 3), { color: IRON, shine: 0.5 });
  p.add(P, 'metal', cyl(0.055, 0.035, 0.06, 7, at), { color: 0x6a5a3a, shine: 0.6 });
  p.add(P, 'cloth1', cone(0.034, 0.12, 5, [at[0], at[1] + 0.09, at[2]]), { color: FLAME });
  p.add(P, 'cloth1', cone(0.017, 0.07, 4, [at[0], at[1] + 0.075, at[2]]), { color: FLAME_CORE });
}

/** Coil of rope on the right hip. */
export function ropeCoil(p: Parts, color: number): void {
  p.add(Bone.Pelvis, 'leather', ring(0.1, 0.024, [-0.235, 0.9, 0.02], [-90, 90, 0], [1, 1.15, 1], 4, 10), { color });
}

/** Gabion basket carried on the back: a wicker drum with dark weave bands, stakes standing out of it. */
export function gabionBasket(p: Parts, wicker: number, strap: Slot, strapOpts: PartOptions = {}): void {
  const c: V3 = [0, 1.22, -0.3];
  const r = 0.19;
  const h = 0.5;
  p.add(T, 'wood', cyl(r, r * 0.96, h, 9, c), { color: wicker });
  for (const dy of [-0.14, 0.04, 0.2]) p.add(T, 'wood', sheet(r + 0.008, r * 0.97 + 0.008, 0.035, 9, 0, 360, [c[0], c[1] + dy, c[2]]), { color: 0x6a5232 });
  for (const a of [0.4, 2.5, 4.4]) {
    const x = Math.sin(a) * r * 0.9;
    const z = c[2] + Math.cos(a) * r * 0.9;
    p.add(T, 'wood', rod([x, c[1] - h / 2, z], [x * 1.05, c[1] + h / 2 + 0.09, z], 0.011, 4), { color: 0x7a5a36 });
  }
  for (const s of [1, -1]) p.add(T, strap, box(0.04, 0.4, 0.04, [0.11 * s, 1.24, -0.115], [8, 0, 0]), strapOpts);
}

/** Fascine bundle across the back: a sheaf of brushwood rods bound with two cords. */
export function fascine(p: Parts, wood: number, cord: number): void {
  const z = -0.2;
  const rods: readonly V3[] = [
    [0, 1.33, z],
    [0.02, 1.38, z - 0.05],
    [-0.02, 1.28, z - 0.05],
    [0.01, 1.34, z - 0.1],
  ];
  rods.forEach((c, i) => p.add(T, 'wood', rod([c[0] - 0.36 - i * 0.02, c[1] - 0.04, c[2]], [c[0] + 0.36 + i * 0.015, c[1] + 0.05, c[2]], 0.03, 5), { color: wood }));
  for (const x of [-0.2, 0.2]) p.add(T, 'leather', ring(0.075, 0.012, [x, 1.335, z - 0.05], [-90, 90, 0], [1, 1.1, 1], 3, 8), { color: cord });
}
