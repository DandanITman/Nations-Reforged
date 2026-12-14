// Low poly guard animals (play-test round 5, docs/GDD.md section 3): a body, a neck and head with a
// jaw that opens, a tail and four legs of two segments with a paw each, authored in the rest pose on
// the beast rig. Coat, points (mask, ears, mane, tail tuft) and the player colour collar are painted
// per instance. Species extras: the mastiff's spiked collar and drop ears, the hound's prick ears and
// curled tail, the lion's mane and tufted tail.

import type { BeastVisual } from '../../../data/units';
import { loft, type Ring } from '../mount/loft';
import { buildRigid, RigidParts, type BuiltRigid } from '../mount/rigidBuild';
import { RigidPaint } from '../mount/rigidMaterial';
import { ball, box, cone, taper, type V3 } from '../visuals/shapes';
import { BB, beastJoints, SPECS, type BeastSpec } from './beastRig';

const WHITE = 0xffffff;
const NOSE = 0x161210;
const EYE = 0x0e0c0a;
const TOOTH = 0xe8e2d4;
const MOUTH = 0x6a2a26;
const CLAW = 0x2a2420;
const IRON = 0x5a5c60;

const r = (y: number, z: number, w: number, h: number, x = 0): Ring => ({ c: [x, y, z], w, h });

type Geo = ReturnType<typeof loft>;

function coat(p: RigidParts, bone: number, geo: Geo | Geo[], shade = WHITE): void {
  p.add(bone, RigidPaint.Coat, shade, geo);
}

function points(p: RigidParts, bone: number, geo: Geo | Geo[], shade = WHITE): void {
  p.add(bone, RigidPaint.Points, shade, geo);
}

/** Body, neck, head, jaw and legs: what every species shares. */
/**
 * `pale`: the muzzle and jaw are the coat colour lightened by this shade (a lion's pale face) instead
 * of the points colour.
 */
function addBase(p: RigidParts, s: BeastSpec, lean: number, pale = 0): void {
  const face = (bone: number, geo: Geo, shade: number): void => {
    if (pale !== 0) coat(p, bone, geo, pale);
    else points(p, bone, geo, shade);
  };
  const y = s.bodyY;
  const c = s.chest;
  const w = s.width;
  const mid = (s.frontZ + s.hindZ) / 2;
  // Barrel from the rump to the chest; `lean` narrows the waist (a lion's tuck, a hound's).
  coat(
    p,
    BB.Body,
    loft(
      [
        r(y + 0.02, s.rumpZ, 0.4 * w, 0.4 * c),
        r(y + 0.02, s.hindZ - 0.08, 0.9 * w, 0.85 * c),
        r(y + 0.01, (s.hindZ + mid) / 2, 0.88 * w * lean, 0.78 * c * lean),
        r(y - 0.01 * c, mid + 0.04, 0.96 * w, 0.95 * c * (0.5 + 0.5 * lean)),
        r(y - 0.05 * c, s.frontZ - 0.06, 1.02 * w, 1.1 * c),
        r(y + 0.02, s.frontZ + 0.07, 0.92 * w, c),
        r(y + 0.05, s.chestZ, 0.5 * w, 0.55 * c),
      ],
      { seg: 8, phase: 90 },
    ),
  );

  // Neck on the head bone, from its base to the back of the skull.
  const skullBackZ = s.headZ - s.skullL / 2;
  coat(p, BB.Head, loft([r(s.neckY - 0.02, s.neckZ - 0.06, 0.62 * w, 0.62 * c), r(s.headY - 0.03, skullBackZ + 0.02, s.skullW * 0.86, s.skullH * 0.9)], { seg: 8, phase: 90 }));
  // Skull and muzzle (the muzzle is the points colour: a mastiff's black mask, a hound's pale face).
  const hy = s.headY;
  const frontZ = s.headZ + s.skullL / 2;
  coat(p, BB.Head, loft([r(hy, skullBackZ, s.skullW * 0.8, s.skullH * 0.8), r(hy + 0.01, s.headZ, s.skullW, s.skullH), r(hy - s.skullH * 0.08, frontZ, s.skullW * 0.82, s.skullH * 0.8)], { seg: 8, phase: 90 }));
  const my = hy - s.skullH * 0.12;
  face(BB.Head, loft([r(my, frontZ - 0.01, s.muzzleW, s.muzzleH), r(my - s.muzzleH * 0.1, frontZ + s.muzzleL, s.muzzleW * 0.78, s.muzzleH * 0.74)], { seg: 6, phase: 90 }), WHITE);
  p.fixed(BB.Head, NOSE, box(s.muzzleW * 0.5, s.muzzleH * 0.35, 0.03, [0, my + s.muzzleH * 0.18, frontZ + s.muzzleL + 0.005]), { shine: 0.4 });
  for (const side of [1, -1]) {
    p.fixed(BB.Head, EYE, box(0.02, s.skullH * 0.14, s.skullL * 0.14, [side * s.skullW * 0.4, hy + s.skullH * 0.16, frontZ - s.skullL * 0.12]), { shine: 0.5 });
  }
  // Lower jaw with its teeth and the inside of the mouth (shows when it opens).
  const jy = hy - s.skullH * 0.38;
  face(BB.Jaw, loft([r(jy, s.headZ + s.skullL * 0.05, s.muzzleW * 0.8, s.muzzleH * 0.42), r(jy - 0.005, frontZ + s.muzzleL * 0.9, s.muzzleW * 0.62, s.muzzleH * 0.3)], { seg: 6, phase: 90 }), 0xd8d8d8);
  p.fixed(BB.Jaw, MOUTH, box(s.muzzleW * 0.5, 0.01, s.skullL * 0.4 + s.muzzleL * 0.6, [0, jy + s.muzzleH * 0.2, frontZ + s.muzzleL * 0.25]));
  for (const side of [1, -1]) {
    p.fixed(BB.Jaw, TOOTH, cone(0.012 + s.muzzleW * 0.04, s.muzzleH * 0.35, 4, [side * s.muzzleW * 0.24, jy + s.muzzleH * 0.3, frontZ + s.muzzleL * 0.8]));
    p.fixed(BB.Head, TOOTH, cone(0.012 + s.muzzleW * 0.04, s.muzzleH * 0.35, 4, [side * s.muzzleW * 0.26, my - s.muzzleH * 0.42, frontZ + s.muzzleL * 0.75], [180, 0, 0]));
  }

  // Front legs: upper (hidden in the chest at the top), lower and paw.
  const lw = s.legW;
  for (const [side, up, lo] of [
    [1, BB.UpperFL, BB.LowerFL],
    [-1, BB.UpperFR, BB.LowerFR],
  ] as const) {
    const x = s.legX * side;
    const z = s.frontZ;
    coat(p, up, loft([r(y + 0.04, z, lw * 1.05, lw * 1.5, x), r((y + s.kneeY) / 2, z - 0.01, lw * 0.9, lw * 1.05, x), r(s.kneeY + 0.02, z, lw * 0.72, lw * 0.8, x)], { seg: 6, caps: false }));
    coat(p, lo, loft([r(s.kneeY + 0.03, z, lw * 0.7, lw * 0.76, x), r(0.07, z + 0.005, lw * 0.6, lw * 0.64, x)], { seg: 6, caps: false }));
    paw(p, lo, x, z, lw);
  }
  // Hind legs: a big thigh, the lower leg slanting back to the hock and down, paw.
  for (const [side, up, lo] of [
    [1, BB.UpperHL, BB.LowerHL],
    [-1, BB.UpperHR, BB.LowerHR],
  ] as const) {
    const x = s.legX * side;
    const z = s.hindZ;
    coat(p, up, loft([r(y + 0.05, z - 0.02, lw * 1.2, lw * 2.1, x * 1.05), r((y + s.hockY) / 2, z + 0.02, lw * 1.0, lw * 1.35, x), r(s.hockY + 0.04, z + 0.05, lw * 0.68, lw * 0.78, x)], { seg: 6, caps: false }));
    coat(p, lo, loft([r(s.hockY + 0.05, z + 0.05, lw * 0.64, lw * 0.72, x), r(s.hockY - 0.04, z - 0.0, lw * 0.56, lw * 0.62, x), r(0.07, z - 0.02, lw * 0.56, lw * 0.6, x)], { seg: 6, caps: false }));
    paw(p, lo, x, z - 0.015, lw);
  }
}

/** A paw on the ground at (x, z), with small dark claws in front. */
function paw(p: RigidParts, bone: number, x: number, z: number, lw: number): void {
  coat(p, bone, loft([r(0.075, z - lw * 0.15, lw * 0.75, lw * 0.75, x), r(0.035, z + lw * 0.35, lw * 0.85, 0.07, x), r(0.02, z + lw * 0.75, lw * 0.7, 0.04, x)], { seg: 6 }), 0xe6e0d8);
  for (const k of [-1, 0, 1]) p.fixed(bone, CLAW, box(0.012, 0.012, 0.025, [x + k * lw * 0.22, 0.012, z + lw * 0.82]));
}

/** A collar in the player's colour round the neck, `t` of the way from its base to the skull. */
function collar(p: RigidParts, s: BeastSpec, t: number, k = 1): V3[] {
  const y0 = s.neckY - 0.02;
  const z0 = s.neckZ - 0.06;
  const y1 = s.headY - 0.03;
  const z1 = s.headZ - s.skullL / 2 + 0.02;
  const y = y0 + (y1 - y0) * t;
  const z = z0 + (z1 - z0) * t;
  const dy = (y1 - y0) * 0.08;
  const dz = (z1 - z0) * 0.08;
  const w = (0.62 * s.width + (s.skullW * 0.86 - 0.62 * s.width) * t) * 1.1 * k;
  const h = (0.62 * s.chest + (s.skullH * 0.9 - 0.62 * s.chest) * t) * 1.1 * k;
  p.add(BB.Head, RigidPaint.Player, WHITE, loft([r(y - dy, z - dz, w, h), r(y + dy, z + dz, w, h)], { seg: 8, phase: 90 }));
  // Points round the collar, for spikes.
  const out: V3[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    out.push([Math.cos(a) * w * 0.5, y + Math.sin(a) * h * 0.5, z]);
  }
  return out;
}

function addMastiff(p: RigidParts): void {
  const s = SPECS.en_mastiff;
  addBase(p, s, 0.95);
  // Drop ears folded from the top of the skull, the points colour.
  for (const side of [1, -1]) {
    points(p, BB.Head, taper(0.02, 0.035, 0.025, 0.075, 0.1, [side * s.skullW * 0.52, s.headY + s.skullH * 0.18, s.headZ - s.skullL * 0.28], [0, 0, side * 22]));
  }
  // Tail hanging down.
  const y = s.bodyY;
  coat(p, BB.Tail, loft([r(y + 0.05, s.rumpZ + 0.02, 0.065, 0.065), r(y - 0.01, s.rumpZ - 0.11, 0.05, 0.05), r(y - 0.17, s.rumpZ - 0.24, 0.03, 0.03)], { seg: 5 }));
  // A spiked iron war collar over the player colour band.
  for (const [x, cy, z] of collar(p, s, 0.35)) {
    const len = 0.07;
    const nx = x;
    const ny = cy - (s.neckY + (s.headY - s.neckY) * 0.35);
    const ang = (Math.atan2(nx, ny) * 180) / Math.PI;
    p.fixed(BB.Head, IRON, cone(0.016, len, 4, [x * 1.25, cy + ny * 0.25, z], [0, 0, -ang]), { shine: 0.7 });
  }
}

function addHound(p: RigidParts): void {
  const s = SPECS.jp_hound;
  addBase(p, s, 0.8);
  // Prick ears, small triangles leaning forward.
  for (const side of [1, -1]) {
    coat(p, BB.Head, cone(0.045, 0.1, 4, [side * s.skullW * 0.3, s.headY + s.skullH * 0.6, s.headZ - s.skullL * 0.12], [10, 0, -side * 12], [1, 1, 0.55]));
  }
  // Pale cheeks and chest (urajiro), the points colour.
  points(p, BB.Body, loft([r(s.bodyY - 0.08, s.frontZ + 0.04, s.width * 0.7, s.chest * 0.7), r(s.bodyY - 0.02, s.chestZ + 0.01, s.width * 0.4, s.chest * 0.45)], { seg: 6, phase: 90 }));
  // A thick tail curled up over the back.
  const y = s.bodyY;
  const z = s.rumpZ;
  coat(p, BB.Tail, loft([r(y + 0.05, z + 0.03, 0.08, 0.08), r(y + 0.17, z - 0.03, 0.085, 0.085), r(y + 0.25, z + 0.04, 0.075, 0.075), r(y + 0.22, z + 0.14, 0.05, 0.05)], { seg: 6 }));
  collar(p, s, 0.3);
}

function addLion(p: RigidParts): void {
  const s = SPECS.eg_lion;
  addBase(p, s, 0.78, 0xf2e2c4);
  // A full mane round the head and down the neck and chest, the points colour.
  const hy = s.headY;
  const back = s.headZ - s.skullL / 2;
  points(
    p,
    BB.Head,
    loft(
      [
        r(s.neckY - 0.06, s.neckZ - 0.1, s.width * 0.75, s.chest * 0.75),
        r((s.neckY + hy) / 2 - 0.02, (s.neckZ + back) / 2, s.width * 1.08, s.chest * 1.15),
        r(hy, back + 0.04, s.skullW * 1.75, s.skullH * 1.9),
        r(hy + 0.02, s.headZ + 0.02, s.skullW * 1.15, s.skullH * 1.25),
      ],
      { seg: 10, phase: 90 },
    ),
  );
  points(p, BB.Body, loft([r(s.bodyY - 0.1, s.frontZ - 0.02, s.width * 0.75, s.chest * 0.8), r(s.bodyY - 0.06, s.chestZ - 0.04, s.width * 0.55, s.chest * 0.62)], { seg: 6, phase: 90 }));
  // Round ears peeping from the mane.
  for (const side of [1, -1]) coat(p, BB.Head, ball(0.05, [side * s.skullW * 0.42, hy + s.skullH * 0.5, s.headZ - s.skullL * 0.05], [1, 1, 0.6], 6, 4));
  // A long tail with a dark tuft.
  const y = s.bodyY;
  const z = s.rumpZ;
  coat(p, BB.Tail, loft([r(y + 0.05, z + 0.03, 0.08, 0.08), r(y - 0.12, z - 0.18, 0.06, 0.06), r(y - 0.38, z - 0.3, 0.045, 0.045), r(y - 0.5, z - 0.46, 0.04, 0.04)], { seg: 5 }));
  points(p, BB.Tail, ball(0.07, [0, y - 0.52, z - 0.52], [1, 1.3, 1], 6, 4));
  // A collar in the player colour, gilded at its edge.
  collar(p, s, 0.55, 1.05);
}

/** One species' model, merged into one geometry on its own rest joints. */
export function buildBeast(id: BeastVisual): BuiltRigid {
  const p = new RigidParts();
  if (id === 'en_mastiff') addMastiff(p);
  else if (id === 'eg_lion') addLion(p);
  else addHound(p);
  return buildRigid(p.list, beastJoints(SPECS[id]));
}
