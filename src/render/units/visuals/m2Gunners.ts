// Gunpowder infantry (docs/GDD.md sections 3 and 5.5 to 5.7): Teppo Ashigaru, Tufekci Musketeers and
// Musketeers. Each carries a matchlock upright with a lit match; silhouettes differ by headgear.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { chestSash, flask, heldGun, sashimono, waistSash } from './m2Gear';
import { ball, box, cone, cyl, rod, sheet, strip, taper } from './shapes';
import type { VisualDef } from './types';

const JP = NATIONS.japan;
const EG = NATIONS.egypt;
const EN = NATIONS.england;

export const TEPPO_ASHIGARU: VisualDef = {
  weapon: 'gun',
  shield: false,
  palette: {
    skin: 0xdcb089,
    hair: 0x17130f,
    cloth1: 0x2e2a36,
    cloth2: JP.secondary,
    metal: 0x2a2b2e,
    wood: 0x4a2316,
    leather: 0x9a8456,
    accent: JP.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: ['metal', { shine: 0.35 }],
      thigh: 'cloth1',
      shin: ['cloth2', { color: 0x3a3440 }],
      foot: 'leather',
    });
    // Okegawa dou in black lacquer with one red band; short lacquered kusazuri.
    const dou: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.25, y0: 1.04, y1: 1.4 };
    p.add(Bone.Torso, 'cloth2', hull(dou), { shine: 0.55 });
    p.add(Bone.Torso, 'accent', band(dou, 1.2, 0.03));
    for (const side of [1, -1]) {
      const arm = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      p.add(arm, 'metal', taper(0.06, 0.2, 0.09, 0.15, 0.17, [side * 0.275, 1.35, 0], [0, 0, side * 15]), { shine: 0.6 });
      p.add(arm, 'accent', box(0.064, 0.026, 0.21, [side * 0.29, 1.29, 0], [0, 0, side * 15]));
    }
    const kusa: Hull = { w0: 0.39, d0: 0.28, w1: 0.34, d1: 0.235, y0: 0.82, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth2', hull(kusa), { shine: 0.5 });
    // Hayago cartridge box on the belt and a lacquered powder flask at the right hip.
    p.add(Bone.Pelvis, 'cloth2', box(0.16, 0.08, 0.06, [0.02, 1.0, 0.15]), { shine: 0.6 });
    p.add(Bone.Pelvis, 'accent', box(0.165, 0.015, 0.065, [0.02, 1.02, 0.15]));
    flask(p, [-0.23, 0.9, 0.04], 0x1b1415, 0xb8923e);
    // Match cord coiled over the left shoulder.
    p.add(Bone.Torso, 'leather', strip([[0.17, 1.42, 0.05], [0.04, 1.3, 0.14], [-0.1, 1.12, 0.14], [-0.18, 1.04, 0.06]], [0.03, 0.03, 0.03, 0.03], 0.025, [0, 0, 1]), {
      color: 0x5a4a38,
    });
    // Tongari jingasa: a tall pointed lacquered hat with a red rim.
    p.add(Bone.Head, 'cloth2', cone(0.27, 0.24, 10, [0, 1.82, 0]), { shine: 0.55 });
    p.add(Bone.Head, 'accent', cyl(0.272, 0.272, 0.014, 10, [0, 1.703, 0]));
    p.add(Bone.Head, 'accent', ball(0.02, [0, 1.94, 0], [1, 1, 1], 5, 4), { shine: 0.8, color: 0xd6aa45 });
    // Sashimono: a narrow tall banner in the player colour.
    sashimono(p, 0.26, 0.72, -0.15, JP.accent);
    // Tanegashima: short, heavy octagonal barrel, dark stock with brass.
    heldGun(p, { len: 1.32, butt: 0.22, bore: 0.017, stock: 0.98, buttDepth: 0.075, fittings: 0xb8923e, octagon: true });
  },
};

export const TUFEKCI: VisualDef = {
  weapon: 'gun',
  shield: false,
  palette: {
    skin: 0xb3825a,
    hair: 0x1d1712,
    cloth1: 0xe2d8c0,
    cloth2: 0xf2ead3,
    metal: 0x5e6066,
    wood: 0x6a3a1e,
    leather: 0xc9a032,
    accent: EG.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: 'cloth1',
      thigh: 'cloth2',
      shin: 'cloth2',
      foot: 'leather',
    });
    // Lapis vest with gold frogging over a long cream coat to below the knees, lapis hem.
    p.add(Bone.Torso, 'cloth1', hull({ ...TORSO, y1: 1.447 }, 0.012), { color: EG.secondary });
    for (const y of [1.16, 1.24, 1.32]) p.add(Bone.Torso, 'accent', box(0.16, 0.02, 0.02, [0, y, 0.125]), { shine: 0.7 });
    p.add(Bone.Torso, 'accent', band(TORSO, 1.065, 0.03, 0.02), { shine: 0.7 });
    // Split skirt panels bend with the thighs instead of clipping through the kneeling rank.
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.41, d0: 0.28, w1: 0.33, d1: 0.23, y0: 0.86, y1: 1.04 }));
    for (const side of [1, -1]) {
      const leg = side > 0 ? Bone.ThighL : Bone.ThighR;
      p.add(leg, 'cloth1', taper(0.214, 0.31, 0.194, 0.235, 0.47, [side * 0.103, 0.675, 0]));
      p.add(leg, 'cloth1', box(0.22, 0.035, 0.315, [side * 0.103, 0.46, 0]), { color: EG.secondary });
      p.add(side > 0 ? Bone.ForearmL : Bone.ForearmR, 'accent', cyl(0.053, 0.05, 0.043, 6, [side * 0.215, 0.89, 0]), { shine: 0.8 });
    }
    // Broad player colour waist sash with hanging ends.
    waistSash(p, 1.0, 0.36, 0.26, 0.12, 0.34);
    // Tall white felt bork with the back flap and a gold spoon holder in front.
    p.add(Bone.Head, 'cloth2', cyl(0.13, 0.12, 0.36, 9, [0, 1.84, -0.02]));
    p.add(Bone.Head, 'cloth2', ball(0.13, [0, 2.02, -0.02], [1, 0.4, 1], 9, 3));
    p.add(Bone.Head, 'cloth2', sheet(0.13, 0.15, 0.4, 6, 150, 60, [0, 1.84, -0.04], [-12, 0, 0]), { double: true, color: 0xe8dfc6 });
    p.add(Bone.Head, 'cloth2', strip([[0, 2.0, -0.12], [0, 1.72, -0.2], [0, 1.45, -0.19]], [0.16, 0.18, 0.16], 0.02, [1, 0, 0]), { color: 0xe8dfc6 });
    p.add(Bone.Head, 'accent', cyl(0.135, 0.125, 0.06, 9, [0, 1.69, -0.02]), { shine: 0.8 });
    p.add(Bone.Head, 'accent', box(0.05, 0.16, 0.02, [0, 1.79, 0.112]), { shine: 0.9 });
    // Moustache.
    p.add(Bone.Head, 'hair', box(0.11, 0.025, 0.03, [0, 1.555, 0.115]));
    // Powder horn on a cord at the right hip.
    p.add(Bone.Pelvis, 'cloth2', rod([-0.2, 0.92, 0.08], [-0.24, 0.82, -0.04], 0.03, 6, 0.012), { color: 0xd9cba4, shine: 0.4 });
    // Long musket with a gilded stock.
    heldGun(p, { len: 1.62, butt: 0.34, bore: 0.0135, stock: 1.0, buttDepth: 0.11, fittings: EG.primary });
  },
};

export const MUSKETEER: VisualDef = {
  weapon: 'gun',
  shield: false,
  palette: {
    skin: 0xe7bd9d,
    hair: 0x5a3a22,
    cloth1: EN.primary,
    cloth2: EN.secondary,
    metal: 0x4a4c50,
    wood: 0x5a3a20,
    leather: 0xc8a46a,
    accent: 0xe9e4d4,
  },
  build(p) {
    addBody(p, {
      torso: 'leather',
      pelvis: 'cloth2',
      sleeve: 'cloth1',
      cuff: 'cloth1',
      thigh: 'cloth2',
      shin: ['cloth2', { color: 0x8a8a86 }],
      foot: ['leather', { color: 0x2a2220 }],
    });
    // Buff coat: thick leather body and skirts to mid thigh, red sleeves.
    const coat: Hull = { w0: 0.34, d0: 0.24, w1: 0.4, d1: 0.255, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'leather', hull(coat));
    p.add(Bone.Torso, 'accent', band(coat, 1.397, 0.053, 0.01));
    for (const side of [1, -1]) {
      p.add(side > 0 ? Bone.ForearmL : Bone.ForearmR, 'accent', cyl(0.057, 0.052, 0.064, 6, [side * 0.215, 0.9, 0]));
    }
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.35, d1: 0.25, y0: 0.72, y1: 1.04 };
    p.add(Bone.Pelvis, 'leather', hull(skirt));
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.02), { color: 0x3a2618 });
    // Bandolier over the left shoulder with wooden charge bottles; player colour field sash the other way.
    p.add(Bone.Torso, 'leather', box(0.05, 0.64, 0.275, [0, 1.23, 0], [0, 0, 36]), { color: 0x3a2618 });
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const x = -0.17 + 0.3 * t;
      const y = 1.03 + 0.37 * t;
      p.add(Bone.Torso, 'wood', cyl(0.018, 0.018, 0.07, 5, [x, y - 0.05, 0.14]), { color: 0x7a5a36 });
    }
    chestSash(p, -1, 0.085, 0.272);
    p.add(Bone.Pelvis, 'player', box(0.1, 0.07, 0.07, [0.17, 0.98, 0.1]));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.22, 0.02, [0.19, 0.86, 0.13], [0, 0, -8]), { color: 0xd0d0d0 });
    // Wide brimmed felt hat with a player colour band and plume.
    p.add(Bone.Head, 'cloth2', cyl(0.11, 0.12, 0.13, 10, [0, 1.76, -0.005]), { color: 0x2a2624 });
    p.add(Bone.Head, 'cloth2', cyl(0.25, 0.25, 0.018, 12, [0, 1.7, 0], [-6, 0, 0]), { color: 0x2a2624 });
    p.add(Bone.Head, 'player', cyl(0.115, 0.122, 0.035, 10, [0, 1.73, -0.005]));
    p.add(Bone.Head, 'player', strip([[0.08, 1.76, -0.06], [0.16, 1.88, -0.11], [0.23, 1.91, -0.2], [0.29, 1.86, -0.31]], [0.03, 0.083, 0.066, 0], 0.02, [0, 1, 0]));
    p.add(Bone.Head, 'accent', strip([[0.09, 1.75, -0.05], [0.19, 1.84, -0.08], [0.28, 1.84, -0.23]], [0.018, 0.043, 0], 0.016, [0, 1, 0]));
    // Hanger at the left hip, bullet bag at the right.
    p.add(Bone.Pelvis, 'metal', rod([0.2, 0.95, 0.1], [0.24, 0.55, -0.4], 0.02, 5, 0.016));
    p.add(Bone.Pelvis, 'leather', box(0.08, 0.1, 0.05, [-0.21, 0.9, 0.06]), { color: 0x3a2618 });
    // Musket.
    heldGun(p, { len: 1.55, butt: 0.34, bore: 0.014, stock: 0.95, buttDepth: 0.11, fittings: 0x8a8c90 });
  },
};
