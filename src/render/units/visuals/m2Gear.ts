// Milestone 2 gear: matchlocks, lances, rammers, banners, sashes and armbands (docs/GDD.md section 3).
// Held items follow the carry poses in anim/carry.ts: guns and lances are authored upright (+y)
// through the right fist, square to the level forearm; rammers run from the fist toward the right
// shoulder. A gun's top (barrel and lock) faces back (-z) in the carry pose, so it faces up when the
// forearm turns the piece level to fire.

import { Bone } from '../rig';
import { SHOULDER_R } from './gear';
import { along, box, cone, cyl, dirOf, disc, rod, slab, strip, type V3 } from './shapes';
import type { Parts, Slot } from './types';

/** Glowing match tip: the brightest a vertex colour gets (no emissive in the unit material). */
const EMBER = 0xff8a1e;
const EMBER_CORE = 0xffe08a;
const CORD = 0x4f4232;

export interface GunSpec {
  /** Total length (m), and how far the butt reaches below the fist. */
  len: number;
  butt: number;
  /** Barrel radius and how far the wooden stock runs up from the fist (m). */
  bore: number;
  stock: number;
  /** Butt depth at its end (front to back, m). */
  buttDepth: number;
  /** Stock colour (wood slot unless given), fittings colour. */
  wood?: number;
  fittings: number;
  /** Octagonal barrel (Japanese) instead of round. */
  octagon?: boolean;
}

/** Matchlock carried upright in the right fist: stock, barrel, lock, serpentine and a lit match. */
export function heldGun(p: Parts, s: GunSpec): void {
  const g = p.gripR;
  const F = Bone.ForearmR;
  const top = g[2] - 0.03;
  const wood = { color: s.wood };
  // Butt from its end up to the wrist, dropping toward the underside (+z).
  p.hold(F, 'wood', strip([[g[0], g[1] - s.butt, g[2] + 0.025], [g[0], g[1] - 0.02, g[2] + 0.004]], [s.buttDepth, 0.05], 0.046, [0, 0, 1]), wood);
  // Fore-stock under the barrel.
  p.hold(F, 'wood', strip([[g[0], g[1] - 0.03, g[2] - 0.012], [g[0], g[1] + s.stock, top + 0.018]], [0.05, 0.036], 0.04, [0, 0, 1]), wood);
  // Barrel and muzzle.
  const muzzle = g[1] + s.len - s.butt;
  p.hold(F, 'metal', rod([g[0], g[1] + 0.02, top], [g[0], muzzle, top], s.bore, s.octagon ? 8 : 6, s.bore * 0.9), { shine: 0.5 });
  p.hold(F, 'metal', rod([g[0], muzzle - 0.04, top], [g[0], muzzle, top], s.bore * 1.25, 6), { shine: 0.5 });
  // A bright, faceted bayonet reads against both the dark stock and the ground at battle zoom.
  p.hold(F, 'accent', box(0.047, 0.055, 0.076, [g[0], muzzle - 0.037, top + 0.024]), { color: s.fittings, shine: 0.7 });
  p.hold(F, 'metal', strip([
    [g[0], muzzle - 0.03, top + 0.05],
    [g[0], muzzle + 0.19, top + 0.05],
    [g[0], muzzle + 0.35, top + 0.05],
  ], [0.055, 0.041, 0], 0.017, [1, 0, 0]), { color: 0xe0ebf3, shine: 1 });
  // Fittings: bands round the stock and a butt plate.
  for (const t of [0.25, 0.5]) {
    if (t * s.len < s.stock) p.hold(F, 'accent', rod([g[0], g[1] + t * s.len - 0.012, top + 0.012], [g[0], g[1] + t * s.len + 0.012, top + 0.012], 0.03, 6), { color: s.fittings, shine: 0.8 });
  }
  p.hold(F, 'accent', box(0.05, 0.014, s.buttDepth + 0.006, [g[0], g[1] - s.butt + 0.007, g[2] + 0.025]), { color: s.fittings, shine: 0.8 });
  // Lock on the right side (-x), the serpentine holding the lit match, a trigger below.
  const lx = g[0] - 0.026;
  p.hold(F, 'metal', box(0.012, 0.13, 0.038, [lx, g[1] + 0.06, top + 0.015]), { color: s.fittings, shine: 0.8 });
  p.hold(F, 'metal', box(0.012, 0.075, 0.014, [lx - 0.006, g[1] + 0.1, top - 0.02], [-35, 0, 0]), { shine: 0.6 });
  p.hold(F, 'wood', rod([lx - 0.008, g[1] + 0.13, top - 0.042], [lx - 0.01, g[1] - 0.06, g[2] + 0.04], 0.006, 3), { color: CORD });
  p.hold(F, 'cloth1', box(0.022, 0.022, 0.022, [lx - 0.008, g[1] + 0.138, top - 0.048], [45, 45, 0]), { color: EMBER });
  p.hold(F, 'cloth1', box(0.012, 0.012, 0.012, [lx - 0.008, g[1] + 0.15, top - 0.054]), { color: EMBER_CORE });
  p.hold(F, 'metal', box(0.008, 0.03, 0.012, [g[0], g[1] + 0.035, g[2] + 0.036]), { shine: 0.6 });
}

export interface LanceSpec {
  len: number;
  /** Shaft below the fist (m). */
  back: number;
  r: number;
  /** Bands painted along the shaft in two alternating colours (slots with colour overrides). */
  bands?: readonly [number, number];
  /** Steel cone guarding the hand. */
  vamplate?: boolean;
  /** Head length and width. */
  head: number;
  headWidth: number;
  /** Swallow-tailed pennon in the player colour near the head. */
  pennon?: boolean;
}

/** Lance (or a mounted yari) upright in the right fist. */
export function heldLance(p: Parts, s: LanceSpec): void {
  const g = p.gripR;
  const F = Bone.ForearmR;
  const up: V3 = [0, 1, 0];
  const tip = s.len - s.back;
  p.hold(F, 'wood', rod(along(g, up, -s.back), along(g, up, tip - s.head), s.r, 6, s.r * 0.75));
  if (s.bands) {
    const n = 7;
    const from = 0.25;
    const to = tip - s.head - 0.15;
    for (let i = 0; i < n; i++) {
      const y0 = from + ((to - from) * i) / n;
      p.hold(F, 'wood', rod(along(g, up, y0), along(g, up, y0 + (to - from) / n), s.r * 1.08, 6, s.r * 1.04), { color: s.bands[i % 2] });
    }
  }
  if (s.vamplate) p.hold(F, 'metal', cone(0.085, 0.16, 8, along(g, up, 0.13)), { shine: 0.8 });
  // Head: a socket, then a long four-sided point.
  const base = along(g, up, tip - s.head);
  p.hold(F, 'metal', rod(along(base, up, -0.06), base, s.r * 1.1, 6), { shine: 0.7 });
  p.hold(F, 'metal', strip([base, along(base, up, s.head * 0.35), along(base, up, s.head)], [s.headWidth * 0.6, s.headWidth, 0], 0.016, [1, 0, 0]), { shine: 1 });
  p.hold(F, 'metal', strip([base, along(base, up, s.head * 0.35), along(base, up, s.head)], [s.headWidth * 0.6, s.headWidth, 0], 0.016, [0, 0, 1]), { shine: 1 });
  if (s.pennon) {
    // Flies back from the shaft just below the head.
    const y = g[1] + tip - s.head - 0.08;
    const pennon: [number, number][] = [
      [0, 0],
      [0.5, -0.04],
      [0.36, -0.13],
      [0.5, -0.22],
      [0, -0.26],
    ];
    p.hold(F, 'player', slab(pennon, 0.008, [g[0], y, g[2] - 0.01], [0, 90, 0]), { double: true });
  }
}

/** Rammer and sponge staff from the right fist toward the right shoulder: rammer head low, sponge high. */
export function heldRammer(p: Parts, wood: number): void {
  const g = p.gripR;
  const F = Bone.ForearmR;
  const d = dirOf(g, SHOULDER_R);
  const lo = along(g, d, -0.72);
  const hi = along(g, d, 1.4);
  p.hold(F, 'wood', rod(lo, hi, 0.018, 5), { color: wood });
  p.hold(F, 'wood', rod(along(lo, d, -0.1), along(lo, d, 0.02), 0.048, 7), { color: 0x7a5a36 });
  p.hold(F, 'cloth1', rod(along(hi, d, -0.02), along(hi, d, 0.24), 0.056, 7), { color: 0x2c2723 });
}

/** Sashimono: a banner on a pole in the player colour on the back, with a pale mon. */
export function sashimono(p: Parts, w: number, h: number, back: number, mon: number, holder: Slot = 'cloth2'): void {
  const T = Bone.Torso;
  const top = 1.62 + h;
  p.add(T, holder, box(0.07, 0.1, 0.05, [0, 1.16, back]));
  p.add(T, 'wood', rod([0, 1.1, back - 0.02], [0, top + 0.08, back - 0.05], 0.012));
  p.add(T, 'wood', rod([-w / 2 - 0.02, top, back - 0.05], [w / 2 + 0.02, top, back - 0.05], 0.009));
  // A closed flag already has front and back faces. Duplicating them flickered at battle zoom.
  p.add(T, 'player', box(w, h, 0.014, [0, top - h / 2, back - 0.062]));
  p.add(T, 'cloth1', box(w, 0.024, 0.019, [0, top - h + 0.04, back - 0.062]), { color: mon });
  p.add(T, 'player', box(w, 0.036, 0.019, [0, top - 0.021, back - 0.062]), { color: 0xc0bfc4 });
  p.add(T, 'cloth1', disc(0.07, 0.022, 10, [0, top - h * 0.38, back - 0.062]), { color: mon });
}

/** Armband in the player colour on the upper arm (side +1 left, -1 right). */
export function armband(p: Parts, side: number, y = 1.25, r = 0.066): void {
  p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'player', cyl(r, r, 0.08, 7, [0.215 * side, y, 0]));
}

/** Waist sash in the player colour with two hanging ends at the left hip. */
export function waistSash(p: Parts, y: number, w: number, d: number, h = 0.09, ends = 0.3): void {
  p.add(Bone.Pelvis, 'player', box(w, h, d, [0, y, 0]));
  p.add(Bone.Pelvis, 'player', box(0.07, ends, 0.022, [0.12, y - ends / 2, d / 2 - 0.005], [0, 8, 6]), { color: 0xd8d8d8 });
  p.add(Bone.Pelvis, 'player', box(0.06, ends * 0.8, 0.022, [0.16, y - ends * 0.42, d / 2 - 0.02], [0, 20, -4]), { color: 0xbdbdbd });
}

/** Sash across the chest from one shoulder to the opposite hip (side +1: over the left shoulder). */
export function chestSash(p: Parts, side: number, w = 0.08, d = 0.27): void {
  p.add(Bone.Torso, 'player', box(w, 0.62, d, [0, 1.23, 0], [0, 0, -34 * side]));
}

/** A small powder flask hung at the hip on a cord. */
export function flask(p: Parts, at: V3, color: number, fittings: number): void {
  p.add(Bone.Pelvis, 'wood', cyl(0.045, 0.06, 0.13, 7, at, [0, 0, 12]), { color });
  p.add(Bone.Pelvis, 'accent', cyl(0.018, 0.018, 0.05, 5, [at[0] + 0.012, at[1] + 0.085, at[2]], [0, 0, 12]), { color: fittings, shine: 0.8 });
}
