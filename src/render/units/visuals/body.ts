// Shared humanoid body on the standard rig: head, neck, torso, pelvis, arms and legs.
// Visuals add headgear, armour, gear and weapons on top. Model space, rest pose.

import type * as THREE from 'three';
import { Bone } from '../rig';
import { ball, cyl, taper } from './shapes';
import type { PartOptions, Parts, Slot } from './types';

/** A slot, or a slot with options (colour override, shine). */
export type Paint = Slot | readonly [Slot, PartOptions];

export const split = (p: Paint): [Slot, PartOptions] => (typeof p === 'string' ? [p, {}] : [p[0], p[1]]);

/** A sloped block (bottom w0 x d0 at y0, top w1 x d1 at y1), for torsos, skirts and armour. */
export interface Hull {
  w0: number;
  d0: number;
  w1: number;
  d1: number;
  y0: number;
  y1: number;
  z?: number;
}

export const TORSO: Hull = { w0: 0.3, d0: 0.19, w1: 0.38, d1: 0.22, y0: 1.02, y1: 1.44 };
export const PELVIS: Hull = { w0: 0.31, d0: 0.2, w1: 0.3, d1: 0.19, y0: 0.86, y1: 1.04 };

/** The hull as geometry, grown by `pad` on every side. */
export function hull(h: Hull, pad = 0): THREE.BufferGeometry {
  return taper(h.w0 + 2 * pad, h.d0 + 2 * pad, h.w1 + 2 * pad, h.d1 + 2 * pad, h.y1 - h.y0, [0, (h.y0 + h.y1) / 2, h.z ?? 0]);
}

/** A band `height` tall centred at `y` that hugs the hull's slope, standing `pad` proud of it. */
export function band(h: Hull, y: number, height: number, pad = 0.007): THREE.BufferGeometry {
  const at = (yy: number): [number, number] => {
    const t = (yy - h.y0) / (h.y1 - h.y0);
    return [h.w0 + (h.w1 - h.w0) * t, h.d0 + (h.d1 - h.d0) * t];
  };
  const [w0, d0] = at(y - height / 2);
  const [w1, d1] = at(y + height / 2);
  return taper(w0 + 2 * pad, d0 + 2 * pad, w1 + 2 * pad, d1 + 2 * pad, height, [0, y, h.z ?? 0]);
}

export interface BodySpec {
  torso: Paint;
  pelvis: Paint;
  sleeve: Paint;
  cuff: Paint;
  hand?: Paint;
  thigh: Paint;
  shin: Paint;
  foot: Paint;
}

/** Add the base body. Anatomical left is +x. */
export function addBody(p: Parts, s: BodySpec): void {
  // Symmetric cheek planes, a tapered nose and a dark brow under the helmet brim.
  p.add(Bone.Head, 'skin', ball(0.112, [0, 1.6, 0.008], [0.95, 1.1, 1], 8, 4));
  p.add(Bone.Head, 'skin', taper(0.037, 0.041, 0.018, 0.017, 0.054, [0, 1.59, 0.113]));
  for (const side of [1, -1]) {
    p.add(Bone.Head, 'hair', taper(0.027, 0.01, 0.039, 0.012, 0.015, [side * 0.04, 1.614, 0.101], [0, side * 24, side * 4]), { color: 0x39251e });
  }
  p.add(Bone.Head, 'hair', taper(0.046, 0.009, 0.052, 0.012, 0.008, [0, 1.545, 0.096]), { color: 0x774437 });
  p.add(Bone.Head, 'skin', cyl(0.057, 0.067, 0.13, 5, [0, 1.49, 0]));

  const [torso, to] = split(s.torso);
  p.add(Bone.Torso, torso, hull(TORSO), to);
  const [pelvis, po] = split(s.pelvis);
  p.add(Bone.Pelvis, pelvis, hull(PELVIS), po);

  const [sleeve, so] = split(s.sleeve);
  const [cuff, co] = split(s.cuff);
  const [hand, ho] = split(s.hand ?? 'skin');
  const [thigh, tho] = split(s.thigh);
  const [shin, sho] = split(s.shin);
  const [foot, fo] = split(s.foot);

  for (const side of [1, -1]) {
    const upper = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const fore = side > 0 ? Bone.ForearmL : Bone.ForearmR;
    const ax = 0.215 * side;
    p.add(upper, sleeve, ball(0.075, [ax, 1.39, 0], [1, 1, 1.1], 6, 3), so);
    p.add(upper, sleeve, cyl(0.064, 0.051, 0.33, 6, [ax, 1.25, 0]), so);
    p.add(fore, cuff, cyl(0.054, 0.04, 0.28, 6, [ax, 1, 0]), co);
    p.add(fore, hand, taper(0.077, 0.092, 0.084, 0.08, 0.098, [ax, 0.825, 0.005]), ho);

    const thighBone = side > 0 ? Bone.ThighL : Bone.ThighR;
    const shinBone = side > 0 ? Bone.ShinL : Bone.ShinR;
    const lx = 0.1 * side;
    p.add(thighBone, thigh, cyl(0.089, 0.065, 0.51, 6, [lx, 0.705, 0]), tho);
    p.add(shinBone, shin, cyl(0.065, 0.047, 0.45, 6, [lx, 0.285, 0]), sho);
    p.add(shinBone, foot, taper(0.123, 0.25, 0.095, 0.186, 0.093, [lx, 0.0465, 0.045]), fo);
  }
}
