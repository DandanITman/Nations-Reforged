// Shared gear: quiver arrows, shields, bows, swords and pole weapons. Model space.

import type { Bone } from '../rig';
import { along, ball, chain, cone, disc, ring, rod, slab, strip, unit, type V3 } from './shapes';
import type { PartOptions, Parts, Slot } from './types';

const FLETCH = 0xf1ece0;
/** Point over the right shoulder where a shouldered pole rests (rest pose, model space). */
export const SHOULDER_R: V3 = [-0.235, 1.48, -0.01];
const SHAFT = 0x9b7a4e;

/** Arrow shafts with pale fletching sticking out of a quiver mouth along `dir`. */
export function arrows(p: Parts, bone: Bone, mouth: V3, dir: V3, count: number, len = 0.2): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = i === 0 ? 0 : 0.022;
    const base: V3 = [mouth[0] + Math.cos(a) * r, mouth[1], mouth[2] + Math.sin(a) * r];
    const l = len * (0.85 + 0.15 * ((i * 7) % 3));
    const tip = along(base, dir, l);
    p.add(bone, 'wood', rod(base, tip, 0.006, 3), { color: SHAFT });
    p.add(bone, 'cloth1', rod(along(base, dir, l - 0.08), tip, 0.016, 3, 0.012), { color: FLETCH });
  }
}

/** Round shield facing +z at `at` (carry pose): wooden back, player face, metal rim, boss. */
export function roundShield(p: Parts, bone: Bone, at: V3, r: number, yaw = 0, scale: V3 = [1, 1, 1], boss: Slot = 'accent'): void {
  const rot: V3 = [0, yaw, 0];
  const s = Math.sin((yaw * Math.PI) / 180);
  const c = Math.cos((yaw * Math.PI) / 180);
  const fwd = (d: number): V3 => [at[0] + s * d, at[1], at[2] + c * d];
  p.hold(bone, 'wood', disc(r, 0.035, 12, at, rot, scale));
  p.hold(bone, 'player', disc(r * 0.9, 0.012, 12, fwd(0.022), rot, scale));
  p.hold(bone, 'metal', ring(r * 0.95, 0.018, fwd(0.012), [-90, yaw, 0], scale, 4, 14), { shine: 0.6 });
  // Four tapered rays run from the central boss across the painted face.
  const rays: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const reach = r * (i % 2 === 0 ? 0.76 : 0.21);
    rays.push([Math.cos(a) * reach, Math.sin(a) * reach]);
  }
  p.hold(bone, boss, slab(rays, 0.008, fwd(0.032), rot, scale), { shine: 0.7 });
  p.hold(bone, boss, rod(fwd(0.02), fwd(0.03 + r * 0.14), r * 0.22, 8, r * 0.07), { shine: 0.9 });
}

/**
 * Bow stave and string held at `grip`. `profile` lists (distance along the bow axis from the grip,
 * offset toward the front) for each stave point, bottom tip first. `string` names the two profile
 * indices the string runs between.
 */
export function bow(
  p: Parts,
  bone: Bone,
  grip: V3,
  axis: V3,
  front: V3,
  profile: readonly (readonly [number, number])[],
  string: readonly [number, number],
  r0: number,
  r1: number,
  stave: PartOptions = {},
): void {
  const pts = profile.map(([u, f]): V3 => [
    grip[0] + axis[0] * u + front[0] * f,
    grip[1] + axis[1] * u + front[1] * f,
    grip[2] + axis[2] * u + front[2] * f,
  ]);
  // Thick at the grip, thin at the tips.
  const mid = profile.reduce((best, q, i) => (Math.abs(q[0]) < Math.abs(profile[best]![0]) ? i : best), 0);
  p.hold(bone, 'wood', chain(pts.slice(0, mid + 1), r1, r0), stave);
  p.hold(bone, 'wood', chain(pts.slice(mid), r0, r1), stave);
  p.hold(bone, 'cloth1', rod(pts[string[0]]!, pts[string[1]]!, 0.0045, 3), { color: 0xe6dfcc });
  p.hold(bone, 'leather', rod(along(grip, axis, -0.06), along(grip, axis, 0.06), r0 * 1.35, 5));
}

/** Straight sword from `grip` along `dir`: pommel, grip, crossguard and a tapered blade. */
export function sword(p: Parts, bone: Bone, grip: V3, dir: V3, blade: number, guard: Slot, guardColor?: number): void {
  const side = unit(1, 0, 0);
  p.hold(bone, guard, ball(0.026, along(grip, dir, -0.1), [1, 1, 1], 6, 4), { color: guardColor, shine: 0.8 });
  p.hold(bone, 'leather', rod(along(grip, dir, -0.09), along(grip, dir, 0.07), 0.016, 5));
  p.hold(bone, guard, strip([along(grip, dir, 0.065), along(grip, dir, 0.09)], [0.18, 0.18], 0.03, side), {
    color: guardColor,
    shine: 0.8,
  });
  p.hold(
    bone,
    'metal',
    strip(
      [along(grip, dir, 0.09), along(grip, dir, 0.09 + blade * 0.8), along(grip, dir, 0.09 + blade)],
      [0.05, 0.04, 0],
      0.012,
      side,
    ),
    { shine: 1 },
  );
}

/** Pole shaft through `grip` along `dir`, from `back` meters behind the grip to `ahead` meters in front. */
export function shaft(p: Parts, bone: Bone, grip: V3, dir: V3, back: number, ahead: number, r: number, opts: PartOptions = {}): void {
  p.hold(bone, 'wood', rod(along(grip, dir, -back), along(grip, dir, ahead), r, 5, r * 0.85), opts);
}

/** Leaf or straight spear head at `base` pointing along `dir`. */
export function spearHead(p: Parts, bone: Bone, base: V3, dir: V3, len: number, width: number, side: V3): void {
  p.hold(bone, 'metal', rod(along(base, dir, -0.04), along(base, dir, 0.02), 0.02, 5), { shine: 0.7 });
  p.hold(
    bone,
    'metal',
    strip([base, along(base, dir, len * 0.3), along(base, dir, len)], [width * 0.5, width, 0], 0.014, side),
    { shine: 1 },
  );
}

/** Small cone spike, e.g. on a helmet or the top of a bill. */
export const spike = (at: V3, r: number, h: number): ReturnType<typeof cone> => cone(r, h, 5, at);
