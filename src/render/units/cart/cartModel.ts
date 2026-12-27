// Low poly carts (docs/TECH.md section 22.4, GDD section 3): a two-wheeled cart per nation and kind,
// merged with its draft animal into one rigid model. Supply carts are covered wagons (a straw mat,
// linen, canvas or leather tilt); caravans carry their goods open in nation style: rice bales and a
// sake barrel (Japan), amphorae and linen bales (Egypt), casks and sacks (England), wine amphorae in
// straw and grain sacks (Rome). Roman carts roll on the solid wheels of a plaustrum. The player
// colour shows on a pennant at the front corner, stripes round the tilt and the cloth over the goods.

import { fromKits, nationKit } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import { tube } from '../mount/loft';
import { buildRigid, RigidParts, type BuiltRigid } from '../mount/rigidBuild';
import { RigidPaint } from '../mount/rigidMaterial';
import { ball, box, cone, cyl, disc, ring, rod, sheet, slab, type V3 } from '../visuals/shapes';
import {
  AXLE_Z,
  BED_BACK,
  BED_FRONT,
  BED_HALF,
  BED_Y,
  BEARER,
  BENCH_Y,
  CB,
  cartJoints,
  LLAMA,
  TRACK,
  WHEEL_R,
  type Draft,
  type PackKind,
} from './cartRig';
import { addLlama, addMule, addOx, draftFor } from './draftModel';

export const WAGON_KINDS = ['mo_smith','mo_merchant','mo_scholar','mo_ritual','mo_armorer'] as const;
type Wagon = typeof WAGON_KINDS[number];
export type CartKind = 'supply' | 'caravan' | Wagon | PackKind;

export function wagonKind(service?: string): CartKind {
  return service && WAGON_KINDS.includes(service as Wagon) ? service as Wagon : 'caravan';
}

export interface CartModel {
  nation: NationId;
  kind: CartKind;
  draft: Draft;
  built: BuiltRigid;
  /** Culling sphere: centre z in the model and radius (m). */
  centerZ: number;
  radius: number;
  /** Highest point (m), for sinking wrecks out of sight. */
  top: number;
}

interface Style {
  wood: number;
  trim: number;
  iron: number;
  cover: number;
  rope: number;
  /** Spokes per wheel; 0 for a solid plank wheel (the Roman plaustrum). */
  spokes: number;
}

const STYLES: Record<NationId, Style> = fromKits<Style>({
  japan: { wood: 0x5a4030, trim: 0x1d1d1f, iron: 0x34363a, cover: 0xb09660, rope: 0x7a6640, spokes: 8 },
  egypt: { wood: 0xa07a4a, trim: 0x1f4e9c, iron: 0x5a5650, cover: 0xf2ead3, rope: 0x8a7046, spokes: 6 },
  england: { wood: 0x7a5a38, trim: 0x1b2a49, iron: 0x3a3c40, cover: 0xd8d0b8, rope: 0x6a5434, spokes: 8 },
  rome: { wood: 0x8a6440, trim: 0x7d1a1a, iron: 0x4a4440, cover: 0xa8865a, rope: 0x7a6440, spokes: 0 },
});

const WHITE = 0xffffff;
const STRAW = 0xc8b078;
const TERRACOTTA = 0xb5653a;
const LINEN = 0xeee6d2;
const BURLAP = 0xb8a582;

/**
 * Wheel at (x, WHEEL_R, AXLE_Z) turning about x: iron tyre, wooden felloe, spokes, hub; or a solid
 * disc of planks with a cross batten (spokes 0).
 */
function wheel(p: RigidParts, bone: number, x: number, s: Style): void {
  const r = WHEEL_R;
  const c: V3 = [x, r, AXLE_Z];
  p.fixed(bone, s.iron, ring(r - 0.025, 0.03, c, [-90, 90, 0], undefined, 3, 14), { shine: 0.4 });
  if (s.spokes === 0) {
    const sd = Math.sign(x);
    p.fixed(bone, s.wood, disc(r - 0.03, 0.09, 14, c, [0, 90, 0]));
    p.fixed(bone, shadeOf(s.wood, 0.72), box(0.03, 2 * r - 0.16, 0.11, [x + sd * 0.05, r, AXLE_Z]));
    p.fixed(bone, shadeOf(s.wood, 0.72), box(0.03, 0.08, 2 * r - 0.3, [x + sd * 0.05, r, AXLE_Z]));
    p.fixed(bone, s.iron, cyl(0.09, 0.09, 0.22, 6, c, [0, 0, 90]), { shine: 0.4 });
    return;
  }
  p.fixed(bone, s.wood, ring(r - 0.08, 0.032, c, [-90, 90, 0], undefined, 3, 14));
  for (let k = 0; k < s.spokes / 2; k++) p.fixed(bone, s.wood, box(0.035, 2 * r - 0.14, 0.045, c, [(k * 360) / s.spokes, 0, 0]));
  p.fixed(bone, s.trim, cyl(0.075, 0.075, 0.2, 6, c, [0, 0, 90]), { shine: 0.4 });
}

/**
 * Bed, side boards (low rails on an open caravan, so its goods show), axle, shafts to the animal's
 * shoulders, the driver's bench and footboard.
 */
function chassis(p: RigidParts, d: Draft, s: Style, side: number): void {
  const C = CB.Cart;
  const len = BED_FRONT - BED_BACK;
  const mid = (BED_FRONT + BED_BACK) / 2;
  p.fixed(C, s.wood, box(2 * BED_HALF, 0.06, len, [0, BED_Y, mid]));
  for (const sd of [1, -1]) {
    p.fixed(C, s.wood, box(0.05, side, len, [BED_HALF * sd, BED_Y + side / 2, mid]));
    p.fixed(C, s.trim, box(0.06, 0.04, len + 0.02, [BED_HALF * sd, BED_Y + side + 0.01, mid]));
  }
  p.fixed(C, s.wood, box(2 * BED_HALF, side - 0.04, 0.05, [0, BED_Y + (side - 0.04) / 2, BED_BACK]));
  p.fixed(C, s.wood, box(2 * BED_HALF, 0.12, 0.05, [0, BED_Y + 0.06, BED_FRONT]));
  p.fixed(C, s.iron, rod([-TRACK - 0.06, WHEEL_R, AXLE_Z], [TRACK + 0.06, WHEEL_R, AXLE_Z], 0.035, 6), { shine: 0.3 });
  // Shafts: beams under the bed that rise to the animal's shoulders.
  const sx = d.shaftX;
  for (const sd of [1, -1]) {
    const a: V3 = [0.42 * sd, BED_Y - 0.06, BED_BACK + 0.05];
    const b: V3 = [0.42 * sd, BED_Y - 0.06, BED_FRONT + 0.05];
    const c: V3 = [sx * sd, d.bodyY + 0.02, d.az + 0.6];
    p.fixed(C, s.wood, rod(a, b, 0.04, 5));
    p.fixed(C, s.wood, rod(b, c, 0.035, 5, 0.028));
    p.fixed(C, s.trim, rod([c[0], c[1] - 0.01, c[2] - 0.05], [c[0], c[1] + 0.01, c[2] + 0.06], 0.036, 5), { shine: 0.4 });
  }
  p.fixed(C, s.wood, rod([-0.42, BED_Y - 0.04, BED_FRONT + 0.3], [0.42, BED_Y - 0.04, BED_FRONT + 0.3], 0.03, 4));
  // Bench across the front of the bed, and a footboard below the driver's feet.
  p.fixed(C, s.wood, box(0.9, 0.05, 0.3, [0, BENCH_Y - 0.025, 0.04]));
  for (const sd of [1, -1]) p.fixed(C, s.wood, box(0.05, BENCH_Y - BED_Y - 0.05, 0.05, [0.4 * sd, (BENCH_Y + BED_Y) / 2 - 0.02, 0.04]));
  p.fixed(C, s.wood, box(0.8, 0.04, 0.32, [0, 0.54, BED_FRONT + 0.2], [8, 0, 0]));
  for (const sd of [1, -1]) p.fixed(C, s.wood, rod([0.36 * sd, 0.54, BED_FRONT + 0.06], [0.36 * sd, BED_Y - 0.03, BED_FRONT], 0.018, 4));
  // Reins from the driver's hands to the harness at the animal's shoulders.
  for (const sd of [1, -1]) p.fixed(C, 0x2e2018, tube([0.09 * sd, 1.0, 0.3], [(d.shaftX - 0.1) * sd, d.bodyY + 0.16, d.az + 0.48], 0.008, 3));
}

/** Player colour pennant on a pole at the front left corner of the bed. */
function pennant(p: RigidParts, s: Style): void {
  const x = BED_HALF - 0.02;
  const z = BED_FRONT - 0.06;
  const top = 2.15;
  p.fixed(CB.Cart, s.wood, rod([x, BED_Y, z], [x, top, z], 0.016, 4));
  const flag: [number, number][] = [
    [0, 0],
    [0.5, -0.04],
    [0.38, -0.13],
    [0.5, -0.22],
    [0, -0.26],
  ];
  p.add(CB.Cart, RigidPaint.Player, WHITE, slab(flag, 0.01, [x, top - 0.02, z - 0.01], [0, 90, 0]), { double: true });
}

/** Covered wagon: a tilt over hoops, closed at both ends, two player colour stripes. */
function tilt(p: RigidParts, s: Style): void {
  const C = CB.Cart;
  const z0 = BED_BACK + 0.02;
  const z1 = -0.08;
  const r = BED_HALF + 0.05;
  const cy = BED_Y + 0.3;
  const zc = (z0 + z1) / 2;
  p.add(C, RigidPaint.Fixed, s.cover, sheet(r, r, z1 - z0, 10, 90, 180, [0, cy, zc], [90, 0, 0]), { double: true });
  // The tilt's sides drop to the boards.
  for (const sd of [1, -1]) p.fixed(C, s.cover, box(0.02, 0.06, z1 - z0, [r * sd, cy - 0.03, zc]));
  const half: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    half.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  p.fixed(C, s.cover, slab(half, 0.02, [0, cy, z0], [0, 0, 0]));
  p.fixed(C, shadeOf(s.cover, 0.82), slab(half, 0.02, [0, cy, z1], [0, 0, 0]));
  p.fixed(C, 0x2a2420, slab(half, 0.022, [0, cy, z1 + 0.003], [0, 0, 0], [0.55, 0.6, 1]));
  for (const z of [z0 + 0.3, z1 - 0.3]) p.add(C, RigidPaint.Player, WHITE, sheet(r + 0.012, r + 0.012, 0.12, 10, 90, 180, [0, cy, z], [90, 0, 0]), { double: true });
  for (const z of [z0 + 0.06, zc, z1 - 0.04]) p.fixed(C, s.wood, sheet(r + 0.008, r + 0.008, 0.035, 10, 90, 180, [0, cy, z], [90, 0, 0]), { double: true });
}

/** Rice bales (tawara) with rope rings, a sake barrel and a bundle in the player colour. */
function jpGoods(p: RigidParts, s: Style): void {
  const C = CB.Cart;
  const y0 = BED_Y + 0.03;
  const bale = (x: number, y: number, z: number): void => {
    p.fixed(C, STRAW, cyl(0.17, 0.17, 0.5, 8, [x, y, z], [90, 0, 0]));
    for (const dz of [-0.16, 0.16]) p.fixed(C, s.rope, ring(0.172, 0.015, [x, y, z + dz], [-90, 0, 0], undefined, 3, 8));
    p.fixed(C, 0xa89058, cyl(0.13, 0.13, 0.52, 8, [x, y, z], [90, 0, 0]));
  };
  // Bales lying along the bed, two layers, a sake barrel and a bundle up front.
  for (const x of [-0.34, 0, 0.34]) bale(x, y0 + 0.17, -0.95);
  for (const x of [-0.17, 0.17]) bale(x, y0 + 0.47, -0.95);
  const bz = -0.42;
  p.fixed(C, 0x9a7448, cyl(0.2, 0.2, 0.44, 8, [-0.24, y0 + 0.22, bz]));
  for (const y of [0.08, 0.36]) p.fixed(C, s.trim, cyl(0.205, 0.205, 0.035, 8, [-0.24, y0 + y, bz]));
  p.fixed(C, 0xe8dcc0, cyl(0.2, 0.2, 0.012, 8, [-0.24, y0 + 0.44, bz]));
  p.add(C, RigidPaint.Player, WHITE, box(0.34, 0.3, 0.3, [0.22, y0 + 0.15, bz]));
  p.add(C, RigidPaint.Player, 0xc8c8c8, ball(0.06, [0.22, y0 + 0.32, bz + 0.09], [1.4, 0.8, 1], 6, 4));
}

/** Amphorae standing in the bed, linen bales tied with rope, a player colour cloth over them. */
function egGoods(p: RigidParts, s: Style): void {
  const C = CB.Cart;
  const y0 = BED_Y + 0.03;
  const jar = (x: number, z: number, k: number): void => {
    p.fixed(C, TERRACOTTA, ball(0.17 * k, [x, y0 + 0.3 * k, z], [1, 1.5, 1], 8, 6));
    p.fixed(C, TERRACOTTA, cyl(0.055 * k, 0.075 * k, 0.16 * k, 6, [x, y0 + 0.62 * k, z]));
    p.fixed(C, 0x8a4a2a, cyl(0.075 * k, 0.07 * k, 0.035, 6, [x, y0 + 0.71 * k, z]));
    for (const sd of [1, -1]) p.fixed(C, TERRACOTTA, ring(0.05 * k, 0.012, [x + 0.08 * k * sd, y0 + 0.58 * k, z], [0, 90, 0], undefined, 3, 6));
  };
  for (const [x, z, k] of [
    [-0.3, -1.06, 1.1],
    [0.02, -1.08, 1.2],
    [0.32, -1.04, 1.05],
    [-0.28, -0.74, 1.15],
    [0.3, -0.76, 1],
  ] as const) {
    jar(x, z, k);
  }
  p.fixed(C, LINEN, box(0.4, 0.34, 0.3, [0.2, y0 + 0.17, -0.4]));
  p.fixed(C, s.rope, box(0.41, 0.35, 0.03, [0.2, y0 + 0.17, -0.4]));
  p.fixed(C, LINEN, box(0.36, 0.3, 0.28, [0.02, y0 + 0.49, -0.42], [0, 12, 0]));
  p.add(C, RigidPaint.Player, WHITE, box(0.42, 0.04, 0.34, [0.02, y0 + 0.66, -0.42], [0, 12, 0]));
  p.add(C, RigidPaint.Player, 0xd0d0d0, box(0.04, 0.24, 0.34, [0.22, y0 + 0.55, -0.38], [0, 12, 0]));
  p.fixed(C, s.trim, box(0.32, 0.3, 0.26, [-0.24, y0 + 0.15, -0.4]));
}

/** Casks lying in the bed with iron hoops, sacks, a player colour cloth over the sacks. */
function enGoods(p: RigidParts, s: Style): void {
  const C = CB.Cart;
  const y0 = BED_Y + 0.03;
  const cask = (x: number, y: number, z: number): void => {
    p.fixed(C, 0x8a6236, cyl(0.17, 0.17, 0.46, 8, [x, y, z], [0, 0, 90]));
    p.fixed(C, 0x8a6236, cyl(0.2, 0.17, 0.12, 8, [x - 0.08, y, z], [0, 0, 90]));
    p.fixed(C, 0x8a6236, cyl(0.17, 0.2, 0.12, 8, [x + 0.08, y, z], [0, 0, 90]));
    for (const dx of [-0.19, 0.19]) p.fixed(C, s.iron, ring(0.18, 0.012, [x + dx, y, z], [0, 90, 0], undefined, 3, 8), { shine: 0.4 });
  };
  cask(0, y0 + 0.2, -1.04);
  cask(0, y0 + 0.2, -0.64);
  cask(0, y0 + 0.54, -0.84);
  cask(0, y0 + 0.88, -0.98);
  for (const [x, z, k] of [
    [-0.26, -0.3, 1],
    [0.22, -0.3, 0.9],
    [0.0, -0.32, 0.85],
  ] as const) {
    p.fixed(C, BURLAP, ball(0.18 * k, [x, y0 + 0.16 * k, z], [1, 0.9, 0.8], 7, 5));
    p.fixed(C, s.rope, cyl(0.04 * k, 0.06 * k, 0.08, 5, [x, y0 + 0.32 * k, z]));
  }
  p.add(C, RigidPaint.Player, WHITE, box(0.5, 0.03, 0.3, [0.0, y0 + 0.36, -0.3], [0, 0, 4]));
  p.add(C, RigidPaint.Player, 0xd0d0d0, box(0.03, 0.18, 0.3, [0.26, y0 + 0.26, -0.3]));
}

/**
 * Wine amphorae (pointed, two handled) lying in a straw bed in two layers, grain sacks up front, one
 * tied in red, and a player colour cloth thrown over them.
 */
function roGoods(p: RigidParts, s: Style): void {
  const C = CB.Cart;
  const y0 = BED_Y + 0.03;
  p.fixed(C, STRAW, box(1.0, 0.08, 0.92, [0, y0 + 0.04, -0.8]));
  // An amphora lying along z at (x, y), its body centred at z, the neck toward `dir`.
  const amphora = (x: number, y: number, z: number, dir: number): void => {
    p.fixed(C, TERRACOTTA, ball(0.14, [x, y, z], [1, 1, 2.2], 8, 6));
    p.fixed(C, TERRACOTTA, cyl(0.045, 0.06, 0.16, 6, [x, y, z + dir * 0.36], [90, 0, 0]));
    p.fixed(C, 0x8a4a2a, cyl(0.055, 0.055, 0.03, 6, [x, y, z + dir * 0.45], [90, 0, 0]));
    p.fixed(C, TERRACOTTA, cone(0.045, 0.14, 6, [x, y, z - dir * 0.36], [dir * -90, 0, 0]));
    for (const sd of [1, -1]) p.fixed(C, TERRACOTTA, ring(0.06, 0.012, [x + 0.07 * sd, y, z + dir * 0.33], [0, 0, 90], undefined, 3, 6));
  };
  for (const [x, dir] of [
    [-0.33, 1],
    [0, -1],
    [0.33, 1],
  ] as const) {
    amphora(x, y0 + 0.21, -0.8, dir);
  }
  amphora(-0.165, y0 + 0.47, -0.84, -1);
  amphora(0.165, y0 + 0.47, -0.82, 1);
  p.fixed(C, STRAW, box(0.7, 0.05, 0.3, [0, y0 + 0.58, -0.84], [0, 8, 0]));
  for (const [x, z, k] of [
    [-0.26, -0.22, 1],
    [0.24, -0.24, 0.95],
    [0.0, -0.25, 0.85],
  ] as const) {
    p.fixed(C, BURLAP, ball(0.17 * k, [x, y0 + 0.16 * k, z], [1, 0.9, 0.8], 7, 5));
    p.fixed(C, x < -0.1 ? s.trim : s.rope, cyl(0.04 * k, 0.06 * k, 0.08, 5, [x, y0 + 0.31 * k, z]));
  }
  p.add(C, RigidPaint.Player, WHITE, box(0.48, 0.03, 0.3, [0.12, y0 + 0.34, -0.24], [0, 0, -5]));
  p.add(C, RigidPaint.Player, 0xd0d0d0, box(0.03, 0.18, 0.3, [0.36, y0 + 0.24, -0.24]));
}

/** Packed versions of the workshop wagons, behind the driver's bench. The
 * driver, animal, wheels and hitch use the same rig as an ordinary caravan. */
function workshop(p: RigidParts, kind: Wagon): void {
  const bone=CB.Cart, gold=0xf4b832, wood=0x844424, iron=0x57525b, red=0xb72b26, blue=0x2362ad;
  const y=BED_Y+.03,z=-.747;
  if(kind==='mo_smith') {
    p.fixed(bone,iron,box(.946,.62,.88,[0,y+.31,z]));
    p.fixed(bone,TERRACOTTA,cyl(.26,.592,.38,4,[0,y+.81,z],[0,45,0]));
    p.fixed(bone,iron,cyl(.16,.26,.56,8,[0,y+1.19,z]));
    for(const h of [.57,.97,1.38]) p.fixed(bone,gold,cyl(h<.7?.49:.239,h<.7?.49:.248,.074,8,[0,y+h,z]));
    p.fixed(bone,0x2b1715,box(.54,.389,.061,[0,y+.34,z-.441]));
    p.fixed(bone,TERRACOTTA,box(.37,.16,.023,[0,y+.246,z-.48]));
  } else if (kind==='mo_ritual') {
    p.fixed(bone,LINEN,cyl(.52,.52,.78,12,[0,y+.39,z]));
    p.add(bone,RigidPaint.Player,WHITE,cyl(.54,.54,.14,12,[0,y+.68,z]));
    p.fixed(bone,LINEN,cyl(.13,.567,.42,12,[0,y+.96,z]));
    p.fixed(bone,gold,cyl(.16,.16,.07,9,[0,y+1.21,z]));
    for(let i=0;i<8;i++) {
      const t=i*Math.PI/4;
      p.fixed(bone,gold,rod([.56*Math.sin(t),y+.77,z+.56*Math.cos(t)],[0,y+1.27,z],.024,5));
    }
  } else if(kind==='mo_armorer') {
    p.fixed(bone,wood,box(.62,.85,.67,[0,y+.47,z]));
    p.fixed(bone,iron,ball(.389,[0,y+1.03,z],[1,1.12,1],10,6));
    p.fixed(bone,gold,cyl(.409,.408,.086,10,[0,y+1.07,z]));
    p.fixed(bone,red,rod([0,y+1.39,z],[.12,y+1.69,z],.09,6));
    for(const side of [-1,1]) {
      p.fixed(bone,gold,disc(.41,.093,10,[side*.34,y+.55,z],[0,90,0]));
      p.fixed(bone,blue,disc(.337,.092,10,[side*.39,y+.55,z],[0,90,0]));
      p.fixed(bone,gold,disc(.16,.07,10,[side*.456,y+.55,z],[0,90,0]));
    }
  } else {
    const books=kind==='mo_scholar';
    for(const side of [-1,1]) {
      for(const end of [-1,1]) p.fixed(bone,wood,box(.069,1.01,.065,[side*.429,y+.5,z+.4*end]));
      for(let i=-2;i<=2;i++) p.fixed(bone,i%2?LINEN:books?blue:red,
        box(.711,.049,.222,[side*.317,y+1.16,z+i*.222],[0,0,-side*24]));
    }
    for(let j=-1;j<=1;j++) for(let i=0;i<2;i++) {
      const h=y+.22+i*.279;
      p.fixed(bone,books?LINEN:(j%2?0x138678:red),disc(.141,.842,8,[j*.287,h,z]));
      p.fixed(bone,books?wood:gold,disc(books?.069:.113,.926,8,[j*.287,h,z]));
    }
    p.fixed(bone,wood,box(.062,.068,1.171,[0,y+1.299,z]));
  }
}

function shadeOf(hex: number, k: number): number {
  const r = Math.round(((hex >> 16) & 255) * k);
  const g = Math.round(((hex >> 8) & 255) * k);
  const b = Math.round((hex & 255) * k);
  return (r << 16) | (g << 8) | b;
}

/** The merged cart and animal model of a nation and kind. */
export function buildCart(nation: NationId, kind: CartKind): CartModel {
  const kit = nationKit(nation);
  const s = STYLES[nation];
  const p = new RigidParts();
  if (kind === 'llama') addLlama(p);
  if (kind === 'bearer') backFrame(p);
  if (kind === 'llama' || kind === 'bearer') return modelOf(nation, kind, p, kind === 'llama' ? LLAMA : BEARER);
  const d = draftFor(nation);
  chassis(p, d, s, kind === 'supply' ? 0.26 : 0.14);
  wheel(p, CB.WheelL, TRACK, s);
  wheel(p, CB.WheelR, -TRACK, s);
  pennant(p, s);
  if (kind === 'supply') tilt(p, s);
  else if (kind !== 'caravan') workshop(p, kind);
  else if (kit === 'japan') jpGoods(p, s);
  else if (kit === 'egypt') egGoods(p, s);
  else if (kit === 'rome') roGoods(p, s);
  else enGoods(p, s);
  if (kit === 'england' || kit === 'rome') addOx(p);
  else addMule(p);
  return modelOf(nation, kind, p, d);
}

/** The load on a bearer's back: a wicker frame with cacao sacks, a rolled mat and a cloth in the player's colour. */
function backFrame(p: RigidParts): void {
  const B = CB.Body;
  const z = BEARER.az;
  p.fixed(B, 0xa87c46, box(0.4, 0.62, 0.2, [0, 1.28, z]));
  for (const y of [1.06, 1.28, 1.5]) p.fixed(B, 0x6a4a2a, box(0.42, 0.035, 0.22, [0, y, z]));
  p.fixed(B, BURLAP, ball(0.17, [0.09, 1.68, z], [1, 0.85, 0.8], 7, 5));
  p.fixed(B, 0x9a6a44, ball(0.15, [-0.12, 1.66, z], [1, 0.85, 0.8], 7, 5));
  p.fixed(B, STRAW, cyl(0.075, 0.075, 0.56, 7, [0, 0.95, z - 0.05], [0, 0, 90]));
  p.add(B, RigidPaint.Player, WHITE, box(0.43, 0.26, 0.23, [0, 1.38, z]));
  // The carrying strap over his shoulders.
  for (const s of [1, -1]) p.fixed(B, 0xd8c8a0, rod([0.13 * s, 1.5, z + 0.1], [0.13 * s, 1.52, z + 0.36], 0.018, 4));
}

function modelOf(nation: NationId, kind: CartKind, p: RigidParts, d: Draft): CartModel {
  const built = buildRigid(p.list, cartJoints(d));
  const z0 = built.min[2];
  const z1 = built.max[2];
  const centerZ = (z0 + z1) / 2;
  const hx = Math.max(-built.min[0], built.max[0]);
  const hy = built.max[1] / 2;
  return { nation, kind, draft: d, built, centerZ, radius: Math.hypot((z1 - z0) / 2, hx, hy) + 0.2, top: built.max[1] };
}
