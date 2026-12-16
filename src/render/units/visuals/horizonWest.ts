// Eastern European and Persian court and field dress. The mounted figures use a
// split skirt and leave room behind the legs for the saddle and stirrups.
import type { UnitTypeDef } from '../../../data/units';
import { Bone } from '../rig';
import { addBody, band, PELVIS, TORSO } from './body';
import { ridingSkirt } from './m2Cavalry';
import { heldLance } from './m2Gear';
import { curvedSword, ellipse, heldShield, patch, quiver, scabbard, straightSword, stud } from './m4Gear';
import { ball, box, cone, cyl, disc, dome, rod, sheet, strip, taper, type V3 } from './shapes';
import type { Palette, Parts, VisualDef } from './types';

const T = Bone.Torso, H = Bone.Head, P = Bone.Pelvis;
const gold = { shine: 0.83 };
const cream = 0xffefcf, crimson = 0xb62c24;
const teal = 0x176375, purple = 0x692367, lapis = 0x254d96;
const sides = [-1, 1] as const;
const courtGold = 0xebbb50;

function colours(cloth1: number, cloth2: number, metal: number, skin: number, hair: number): Palette {
  return { skin, hair, cloth1, cloth2, metal, leather: 0x56311e, wood: 0x864727, accent: courtGold };
}

function dress(p: Parts, mounted: boolean, silk = false): void {
  addBody(p, {
    torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: silk ? 'cloth2' : 'metal',
    thigh: 'cloth2', shin: 'leather', foot: ['leather', {color: 0x352423}],
  });
  if (mounted) ridingSkirt(p, 1.025, 0.716, 0.44, 0.28, 'cloth1');
  else {
    p.add(P, 'cloth1', taper(0.5, 0.31, 0.335, 0.21, 0.35, [0, 0.85, 0]));
    p.add(P, 'accent', taper(0.504, 0.317, 0.49, 0.31, 0.035, [0, 0.691, 0]), gold);
  }
  p.add(P, 'player', band(PELVIS, 1, 0.106, 0.029));
  p.add(P, 'accent', disc(0.046, 0.024, 8, [0, 1, 0.134]), gold);
  for (const s of sides) {
    p.add(s < 0 ? Bone.ForearmR : Bone.ForearmL, 'accent', cyl(0.053, 0.052, 0.045, 6, [0.215 * s, 0.912, 0]), gold);
    p.add(s < 0 ? Bone.ShinR : Bone.ShinL, 'cloth1', cyl(0.07, 0.065, 0.05, 6, [0.1 * s, 0.457, 0]));
  }
}

// A deep centre fold with contrasting facing, piping and a band in the owner's colour.
function mantle(p: Parts, color: number, y: number): void {
  const axis: V3 = [1, 0, 0];
  const skirt: V3[] = [[0, 1.46, -0.115], [0, 1.26, -0.236], [0, y + 0.14, -0.42], [0, y, -0.49]];
  p.add(T, 'cloth1', strip(skirt, [0.45, 0.55, 0.67, 0.705], 0.034, axis), { color });
  p.add(T, 'player', strip([[0, 1.45, -0.14], [0, 1.255, -0.265], [0, y + 0.145, -0.445]],
    [0.18, 0.227, 0.29], 0.021, axis));
  p.add(T, 'accent', strip([[0, y + 0.085, -0.447], [0, y + 0.047, -0.468]], [0.697, 0.708], 0.042, axis), gold);
}

function beard(p: Parts, length: number): void {
  p.add(H, 'hair', taper(0.11, 0.094, 0.193, 0.139, length, [0, 1.565 - length / 2, 0.058], [-7, 0, 0]));
  for (const s of sides) {
    p.add(H, 'hair', rod([0.063 * s, 1.55, 0.108], [0.091 * s, 1.675, 0.035], 0.033, 5, 0.027));
  }
}

function moustache(p: Parts): void {
  for (const s of sides) p.add(H, 'hair', rod([0, 1.566, 0.119], [0.099 * s, 1.494, 0.115], 0.023, 5, 0.004));
}

function shoulderScales(p: Parts, colour: number): void {
  for (const s of sides) {
    const bone = s < 0 ? Bone.UpperArmR : Bone.UpperArmL;
    p.add(bone, 'metal', dome(0.11, [0.225 * s, 1.398, 0], [1, 0.73, 1.21], 7, 2), { color: colour });
    for (const y of [1.367, 1.301]) {
      p.add(bone, 'metal', cyl(0.088, 0.113, 0.083, 6, [0.236 * s, y, 0], [0, 0, 9 * s], [1, 1, 1.22]), { color: colour });
    }
  }
}

function lamellar(p: Parts, metal: number): void {
  for (let i = 0; i < 4; i++) {
    const y = 1.1 + 0.094 * i;
    p.add(T, 'metal', band(TORSO, y, 0.087, 0.021), { color: metal, shine: 0.64 });
    p.add(T, 'accent', band(TORSO, y - 0.033, 0.014, 0.025), gold);
  }
  shoulderScales(p, metal);
}

function druzhina(p: Parts): void {
  dress(p, true);
  mantle(p, teal, 0.79);
  lamellar(p, 0x68727c);
  beard(p, 0.138);
  // Peaked helmet with a mail curtain, bronze edge and a streaming red tassel.
  p.add(H, 'metal', sheet(0.129, 0.167, 0.208, 8, 57, 246, [0, 1.562, 0]), { double: true });
  p.add(H, 'metal', cyl(0.049, 0.138, 0.15, 9, [0, 1.73, 0]));
  p.add(H, 'accent', cone(0.053, 0.092, 8, [0, 1.849, 0]), gold);
  p.add(H, 'accent', cyl(0.141, 0.144, 0.037, 9, [0, 1.664, 0]), gold);
  p.add(H, 'accent', taper(0.024, 0.012, 0.04, 0.019, 0.114, [0, 1.627, 0.136]), gold);
  p.add(H, 'cloth2', strip([[0, 1.873, 0], [0, 1.924, -0.079], [0, 1.806, -0.222]], [0.036, 0.071, 0.022], 0.034, [1, 0, 0]));
  const shield = heldShield(p, { outline: ellipse(0.58, 0.606, 12), board: ['accent', gold], drop: 0.044, yaw: 18 });
  // Gilt trident over the owner's shield field.
  const mark: [number, number][] = [[-0.155, 0.132], [-0.116, 0.094], [-0.102, -0.022], [-0.025, -0.072],
    [-0.025, 0.133], [0, 0.192], [0.025, 0.133], [0.025, -0.072], [0.102, -0.022],
    [0.116, 0.094], [0.155, 0.132], [0.147, -0.052], [0.027, -0.128], [0, -0.19], [-0.027, -0.128], [-0.147, -0.052]];
  patch(p, shield, mark, 0, 0, 0.026, 'accent', gold);
  heldLance(p, { len: 3.09, back: 0.83, r: 0.021, head: 0.25, headWidth: 0.062 });
}

function cossack(p: Parts): void {
  dress(p, true, true);
  // Short open coat over ivory sleeves. A silk sash trails beside the scabbard.
  p.add(T, 'cloth1', taper(0.357, 0.232, 0.432, 0.258, 0.404, [0, 1.242, 0]));
  for (const s of sides) {
    const bone = s < 0 ? Bone.UpperArmR : Bone.UpperArmL;
    p.add(bone, 'cloth2', ball(0.106, [0.23 * s, 1.292, 0], [0.89, 1.64, 1.06], 6, 4), { color: cream });
    p.add(T, 'accent', rod([0.039 * s, 1.056, 0.12], [0.114 * s, 1.442, 0.132], 0.016, 4), gold);
    p.add(H, 'hair', rod([0.09 * s, 1.62, 0.025], [0.1 * s, 1.492, 0.018], 0.033, 5, 0.011));
  }
  p.add(T, 'player', box(0.115, 0.542, 0.039, [0, 1.233, -0.135], [0, 0, 42]));
  p.add(T, 'player', box(0.098, 0.492, 0.03, [0, 1.239, 0.141], [0, 0, -39]));
  p.add(P, 'cloth2', band(PELVIS, 0.961, 0.064, 0.042));
  p.add(Bone.ThighL, 'cloth2', box(0.052, 0.414, 0.088, [0.237, 0.783, 0.103], [9, 0, 7]));
  moustache(p);
  p.add(H, 'cloth2', dome(0.15, [0, 1.698, 0], [1, 0.98, 1.16], 9, 3, [-15, 0, 0]));
  p.add(H, 'hair', cyl(0.165, 0.139, 0.101, 10, [0, 1.691, 0], [-8, 0, 0]), {color: 0x43261e});
  p.add(H, 'accent', disc(0.037, 0.019, 7, [0.064, 1.714, 0.136]), gold);
  scabbard(p, [0.24, 0.952, 0.09], [0.34, 0.63, -0.57], 0.032, ['leather', {}], ['accent', gold]);
  heldLance(p, { len: 2.52, back: 0.74, r: 0.019, head: 0.24, headWidth: 0.045, pennon: true });
}

function cataphract(p: Parts): void {
  dress(p, true);
  mantle(p, purple, 0.707);
  lamellar(p, 0xd8a448);
  p.add(H, 'metal', sheet(0.124, 0.159, 0.18, 8, 46, 268, [0, 1.557, 0]), {double: true});
  p.add(H, 'accent', dome(0.146, [0, 1.651, 0], [1, 1.18, 1.1], 10, 3), gold);
  p.add(H, 'metal', cyl(0.148, 0.15, 0.027, 10, [0, 1.653, 0]), { color: 0x9d6423 });
  for (const s of sides) p.add(H, 'accent', taper(0.047, 0.045, 0.083, 0.061, 0.155, [0.091 * s, 1.582, 0.084], [0, 23 * s, -14 * s]), gold);
  p.add(H, 'accent', taper(0.02, 0.02, 0.046, 0.022, 0.103, [0, 1.625, 0.14]), gold);
  p.add(H, 'cloth2', disc(0.038, 0.029, 7, [0, 1.688, 0.158]), {color: crimson});
  p.add(H, 'cloth1', strip([[0, 1.775, 0.055], [0, 1.961, 0.016], [0, 2.009, -0.189],
    [0, 1.908, -0.356], [0, 1.716, -0.433]], [0.041, 0.11, 0.132, 0.088, 0.009], 0.092, [1, 0, 0]));
  const shield = heldShield(p, { outline: ellipse(0.518, 0.636, 10), board: ['accent', gold], drop: 0.048, yaw: 16 });
  patch(p, shield, [[0, 0.226], [0.046, 0.047], [0.173, 0], [0.046, -0.047], [0, -0.226],
    [-0.046, -0.047], [-0.173, 0], [-0.046, 0.047]], 0, 0, 0.028, 'accent', gold);
  stud(p, shield, 0, 0, 0.034, 0.055, 'cloth1', {});
  heldLance(p, {len: 3.68, back: 0.93, r: 0.023, head: 0.285, headWidth: 0.064, pennon: true});
}

// Iranian fluted tiara and blue patterned tunic. Cyrus has an open, taller
// crown with an inset dark top. The guard wears a ribbed solid cap.
function persian(p: Parts, king: boolean): void {
  dress(p, king, true);
  beard(p, king ? 0.176 : 0.114);
  const top = king ? 1.911 : 1.834;
  const rim = king ? 0.164 : 0.132;
  p.add(H, 'accent', cyl(rim, 0.119, top - 1.654, 10, [0, (top + 1.654) / 2, 0]), gold);
  p.add(H, 'metal', cyl(0.134, 0.13, 0.032, 10, [0, 1.662, 0]), {color: 0xaf7422});
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * i / 4;
    const sn = Math.sin(a), cs = Math.cos(a);
    p.add(H, 'accent', rod([0.119 * sn, 1.67, 0.119 * cs], [rim * sn, top + 0.011, rim * cs], 0.012, 4, 0.019),
      {color: 0xffda78, shine: 0.82});
  }
  p.add(T, 'player', box(0.077, 0.473, 0.033, [0, 1.241, 0.128], [0, 0, -35]));
  p.add(T, 'accent', band(TORSO, 1.421, 0.043, 0.008), gold);
  p.add(T, 'accent', band(TORSO, 1.071, 0.051, 0.008), gold);
  for (const s of sides) {
    for (const y of [1.153, 1.28, 1.382]) {
      p.add(T, 'accent', box(0.044, 0.044, 0.012, [s * 0.123, y, 0.111], [0, 0, 45]), gold);
    }
  }
  if (king) {
    mantle(p, lapis, 0.692);
    shoulderScales(p, 0xe1ac3e);
    p.add(H, 'hair', cyl(0.14, 0.14, 0.018, 10, [0, top, 0]));
    p.add(H, 'hair', sheet(0.132, 0.19, 0.265, 10, 76, 208, [0, 1.541, -0.032]), {double: true});
    p.add(T, 'accent', disc(0.057, 0.039, 8, [-0.132, 1.402, 0.14]), gold);
    curvedSword(p, 0.9, 0.152, ['accent', gold], 0x4a2518);
  } else {
    quiver(p, T, [0.12, 0.933, -0.176], [-0.223, 1.539, -0.188], 0.079, 'leather', {}, 3, ['accent', gold]);
    p.add(T, 'player', box(0.118, 0.48, 0.021, [0, 1.245, -0.116], [0, 0, 36]));
    for (const x of [-0.164, 0, 0.164])
      p.add(P, 'accent', box(0.055, 0.055, 0.025, [x, 0.797, 0.139], [-8, 0, 45]), gold);
    const shield = heldShield(p, { outline: ellipse(0.563, 0.834, 10), board: ['accent', gold], drop: 0.086, yaw: 10 });
    const rays: [number, number][] = [];
    for (let i = 0; i < 16; i++) {
      const a = Math.PI * i / 8, r = i % 2 === 0 ? 0.202 : 0.093;
      rays.push([r * Math.sin(a), 1.396 * r * Math.cos(a)]);
    }
    patch(p, shield, rays, 0, 0, 0.026, 'accent', gold);
    stud(p, shield, 0, 0, 0.033, 0.083, 'cloth1', {});
    straightSword(p, { blade: 0.677, width: 0.067, guard: 0.127, guardSlot: 'accent', pommel: 'antennae', leaf: true });
  }
}

function empress(p: Parts, kyiv: boolean): void {
  dress(p, true, true);
  mantle(p, kyiv ? teal : purple, 0.609);
  // Centre fold, brocade collar and diagonal gold braid.
  p.add(T, 'cloth2', taper(0.119, 0.038, 0.198, 0.038, 0.397, [0, 1.243, 0.11], [2, 0, 0]));
  p.add(T, 'accent', rod([0.026, 1.042, 0.129], [-0.158, 1.442, 0.155], 0.021, 5), gold);
  p.add(T, 'accent', cyl(0.098, 0.201, 0.091, 10, [0, 1.46, 0], undefined, [1, 1, 0.844]), gold);
  // A parted hairline framing the temples. Both veils and pendants move with the head.
  p.add(H, 'hair', dome(0.119, [0, 1.634, 0], [1, 0.91, 1.05], 8, 2));
  for (const s of sides) {
    p.add(H, 'hair', rod([0.098 * s, 1.565, 0.037], [0.067 * s, 1.666, 0.072], 0.023, 5, 0.049));
    const bone = s < 0 ? Bone.UpperArmR : Bone.UpperArmL;
    p.add(bone, kyiv ? 'leather' : 'cloth1', ball(0.134, [0.221 * s, 1.401, 0], [1.04, 0.74, 1.16], 7, 4),
      kyiv ? {color: 0x85532f} : {});
    p.add(T, 'accent', disc(0.062, 0.038, 8, [0.171 * s, 1.383, 0.144]), gold);
    p.add(T, 'cloth1', disc(0.03, 0.015, 6, [0.171 * s, 1.383, 0.166]), {color: kyiv ? 0x16a684 : 0xa52543, shine: 0.78});
  }
  if (kyiv) {
    // Olga's ivory headcloth descends behind a sable mantle.
    p.add(H, 'cloth2', sheet(0.144, 0.215, 0.355, 10, 61, 238, [0, 1.493, -0.039], [15, 0, 0]),
      {color: cream, double: true});
    for (const s of sides) {
      p.add(H, 'cloth2', strip([[0.109 * s, 1.669, 0.084], [0.136 * s, 1.549, 0.049], [0.183 * s, 1.441, -0.021]],
        [0.04, 0.061, 0.095], 0.024, [1, 0, 0]), {color: cream});
    }
    p.add(H, 'cloth1', dome(0.138, [0, 1.704, 0], [1, 0.776, 1.025], 8, 2), {color: crimson});
    p.add(H, 'accent', cyl(0.158, 0.143, 0.073, 10, [0, 1.692, 0]), gold);
    for (const s of [-1, 0, 1]) {
      const z = s === 0 ? 0.151 : 0.112;
      p.add(H, 'accent', cone(0.049, s === 0 ? 0.153 : 0.1, 5, [s * 0.094, 1.759, z - 0.014]), gold);
      p.add(H, 'cloth1', disc(0.022, 0.018, 6, [s * 0.094, 1.716, z + 0.009]), {color: crimson});
    }
    straightSword(p, { blade: 0.85, width: 0.06, guard: 0.208, guardSlot: 'accent', pommel: 'ball' });
  } else {
    // Theodora's circular pearl diadem and long hanging strings of pendilia.
    p.add(H, 'hair', ball(0.109, [0, 1.622, -0.104], [1.33, 0.91, 1.13], 7, 3));
    p.add(H, 'accent', cyl(0.162, 0.145, 0.118, 10, [0, 1.706, 0]), gold);
    p.add(H, 'cloth1', cyl(0.157, 0.156, 0.049, 10, [0, 1.71, 0]));
    p.add(H, 'cloth1', dome(0.145, [0, 1.753, 0], [1, 0.575, 1], 9, 2));
    for (const s of sides) {
      p.add(H, 'accent', rod([s * 0.147, 1.688, 0.03], [s * 0.167, 1.472, 0.076], 0.01, 4), gold);
      for (let i = 0; i < 5; i++) {
        p.add(H, 'cloth2', ball(0.023, [s * (0.148 + i * 0.005), 1.661 - i * 0.047, 0.033 + i * 0.01],
          [1, 1.09, 1], 5, 2), {color: cream, shine: 0.54});
      }
    }
    for (const s of [-1, 0, 1]) {
      p.add(H, 'accent', box(0.067, 0.067, 0.035, [s * 0.108, 1.714, s ? 0.108 : 0.155], [0, s * 44, 45]), gold);
      p.add(H, 'cloth2', disc(0.022, 0.014, 6, [s * 0.121, 1.714, s ? 0.124 : 0.176], [0, s * 44, 0]),
        {color: s ? crimson : 0x168cac, shine: 0.86});
    }
    curvedSword(p, 0.826, 0.099, ['accent', gold], 0x57301b);
  }
}

/** Keep the original carry family so formation, saddle and action animation grips agree. */
export function westVisual(type: UnitTypeDef, base: VisualDef): VisualDef | undefined {
  const hero = type.special === 'hero';
  const elite = type.id.endsWith('_elite');
  const make = (palette: Palette, build: VisualDef['build']): VisualDef =>
    ({weapon: base.weapon, shield: base.shield, palette, build});
  if (type.id === 'kr_cossack') return make(colours(0x70311e, crimson, 0x84786e, 0xe5ad7a, 0x432219), cossack);
  if (!hero && !elite) return;
  switch (type.nation) {
    case 'kievan_rus':
      return hero ? make(colours(teal, 0xe1b686, 0xbba074, 0xf0c9a1, 0x45271c), p => empress(p, true))
        : make(colours(teal, 0xb4271b, 0x7d8994, 0xdba079, 0x593623), druzhina);
    case 'byzantines':
      return hero ? make(colours(purple, 0xb34378, 0x998456, 0xe8b08a, 0x30201e), p => empress(p, false))
        : make(colours(purple, 0xc78f3b, 0xaa762f, 0xd69e75, 0x3c2217), cataphract);
    case 'persians':
      return make(colours(lapis, 0xbd832c, 0xba863f, 0xca8a60, 0x2b1a1a), p => persian(p, hero));
  }
}
