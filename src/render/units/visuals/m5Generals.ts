// Generals (docs/GDD.md sections 3 and 10.2, TECH 24.3 and 24.7): one mounted commander per nation with a
// tall standard in the player colour on his back, so he reads at a glance in the middle of his army.
// Japan: a Sengoku taisho in a lavish o-yoroi laced in scarlet, a gilded crest on his kabuto, the horo
// puffed out behind and a nobori over it, a gunbai war fan at the hip. Egypt: a Mamluk amir in a
// crimson brocade kaftan with gold tiraz bands, a gilded helmet with a plume in the player colour, the
// sanjak with its crescent. England: a commander in bright plate under a surcoat in the player colour,
// a plumed armet, a long swallow-tailed standard with the St George hoist. They hold their swords in
// the sword carry (the clips swing them); the left hand holds the reins, the horse comes from the mount
// code, and skirts that would cut into the saddle hang from the thighs (ridingSkirt).

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, type Hull } from './body';
import { ridingSkirt } from './m2Cavalry';
import { waistSash } from './m2Gear';
import { curvedSword, scabbard, STEEL, straightSword } from './m4Gear';
import { gunbai, horo, nobori, sanjak, standard } from './m5Gear';
import { ball, box, cone, cyl, disc, dome, ring, rod, sheet, strip } from './shapes';
import type { PartOptions, Parts, Slot, VisualDef } from './types';

const JP = NATIONS.japan;
const EG = NATIONS.egypt;
const EN = NATIONS.england;

/** Sode: big lacquered shoulder plates with two lacing rows. */
function sode(p: Parts, opts: PartOptions, lace: number): void {
  for (const s of [1, -1]) {
    const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const x = 0.31 * s;
    const tilt = 10 * s;
    p.add(bone, 'cloth2', box(0.032, 0.26, 0.22, [x, 1.28, 0], [0, 0, tilt]), opts);
    for (const y of [1.31, 1.21]) {
      const bx = x - (y - 1.28) * Math.sin((tilt * Math.PI) / 180);
      p.add(bone, 'cloth2', box(0.038, 0.02, 0.226, [bx, y, 0], [0, 0, tilt]), { color: lace });
    }
  }
}

/** Front and back panels on the pelvis and a side panel on each thigh, in any slot (ridingSkirt takes cloth or metal). */
function splitSkirt(p: Parts, slot: Slot, opts: PartOptions, top: number, bottom: number, w: number, d: number): void {
  const h = top - bottom;
  const y = (top + bottom) / 2;
  p.add(Bone.Pelvis, slot, box(w * 0.62, h, 0.03, [0, y, d / 2 + 0.012], [-8, 0, 0]), opts);
  p.add(Bone.Pelvis, slot, box(w * 0.62, h, 0.03, [0, y, -d / 2 - 0.012], [8, 0, 0]), opts);
  for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, slot, box(0.03, h, d * 0.8, [(w / 2 + 0.012) * s, y, 0], [0, 0, -8 * s]), opts);
}

// ---------------------------------------------------------------- Japan

const JP_LACE = 0xb3261e;
const JP_GOLD = 0xd6aa45;

export const JP_GENERAL: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xdcb089, hair: 0x17130f, cloth1: 0x4a2c56, cloth2: JP.secondary, metal: 0x2e3034, wood: 0x1d1613, leather: 0x4f3a2a, accent: JP_GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.45 }], hand: 'leather', thigh: 'cloth1', shin: ['metal', { shine: 0.45 }], foot: ['leather', { color: 0x2a2018 }] });
    const lacquer = { shine: 0.6 };
    // O-yoroi of a great lord: a boxy black dou laced in scarlet over a purple brocade hitatare, a
    // gilded breast panel, the top rimmed in gold; the kusazuri split for the saddle.
    p.add(Bone.Torso, 'cloth2', box(0.44, 0.4, 0.29, [0, 1.235, 0]), lacquer);
    for (const y of [1.1, 1.18, 1.26]) p.add(Bone.Torso, 'cloth2', box(0.446, 0.02, 0.296, [0, y, 0]), { color: JP_LACE });
    p.add(Bone.Torso, 'accent', box(0.3, 0.14, 0.02, [0, 1.355, 0.152]), { color: 0xb5893a, shine: 0.75 });
    p.add(Bone.Torso, 'accent', box(0.45, 0.026, 0.3, [0, 1.43, 0]), { shine: 0.9 });
    ridingSkirt(p, 1.04, 0.78, 0.45, 0.31, 'cloth2', lacquer);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.036, 0.02, 0.256, [0.24 * s, 0.86, 0]), { color: JP_LACE });
    sode(p, lacquer, JP_LACE);
    // Kabuto: a black bowl, the flared shikoro with a scarlet edge, turn-backs, a red menpo, the tall
    // gold kuwagata horns and a gilded sun crest between them.
    p.add(Bone.Head, 'metal', dome(0.152, [0, 1.655, 0], [1, 0.98, 1.05], 10, 3), { shine: 0.65 });
    p.add(Bone.Head, 'metal', sheet(0.154, 0.26, 0.15, 10, 50, 260, [0, 1.585, 0]), { shine: 0.55, double: true });
    p.add(Bone.Head, 'metal', sheet(0.156, 0.262, 0.018, 10, 50, 260, [0, 1.515, 0]), { color: JP_LACE, double: true });
    for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.075, 0.1, 0.018, [0.16 * s, 1.62, 0.1], [0, 40 * s, 0]), { shine: 0.6 });
    p.add(Bone.Head, 'cloth2', box(0.15, 0.08, 0.06, [0, 1.535, 0.1]), { color: 0x8a1f18, shine: 0.6 });
    for (const s of [1, -1]) {
      p.add(Bone.Head, 'accent', strip([[0.06 * s, 1.7, 0.16], [0.13 * s, 1.84, 0.17], [0.19 * s, 2.0, 0.14], [0.21 * s, 2.14, 0.08]], [0.045, 0.055, 0.04, 0.01], 0.014, [1, 0, 0]), { shine: 0.95 });
    }
    p.add(Bone.Head, 'accent', disc(0.06, 0.022, 10, [0, 1.76, 0.165], [-12, 0, 0]), { shine: 0.95 });
    // Behind him the horo in the player colour and, over it, his nobori with a gold mon.
    horo(p, 1.3, -0.35, 0.28);
    nobori(p, 0.38, 0.98, -0.17, JP_GOLD);
    // Katana in hand, its scabbard at the left hip, the gunbai at the right.
    curvedSword(p, 0.72, 0.07, ['accent', { shine: 0.85 }], 0x1b1715, true);
    scabbard(p, [0.2, 0.98, 0.15], [0.23, 0.82, -0.6], 0.024, ['cloth2', { shine: 0.55 }], ['leather', { color: 0x1b1715 }], 0.2);
    gunbai(p, 0x1d1d1f, JP_LACE, JP_GOLD);
  },
};

// ---------------------------------------------------------------- Egypt

const EG_GOLD = 0xd8b04a;
const KAFTAN = 0x7a1626;

/** Gilded Mamluk helmet: a tall bowl with a gold band, a plume in the player colour, a mail aventail and a nasal, wrapped in a white turban. */
function amirHelmet(p: Parts): void {
  p.add(Bone.Head, 'metal', dome(0.138, [0, 1.665, 0], [1, 1.32, 1], 10, 4), { shine: 0.85 });
  p.add(Bone.Head, 'accent', cyl(0.142, 0.142, 0.045, 10, [0, 1.69, 0]), { color: EG_GOLD, shine: 0.9 });
  p.add(Bone.Head, 'cloth2', ring(0.13, 0.05, [0, 1.65, -0.005], [4, 0, 0], undefined, 5, 10));
  p.add(Bone.Head, 'accent', cyl(0.018, 0.026, 0.12, 6, [0, 1.9, 0]), { color: EG_GOLD, shine: 0.9 });
  p.add(Bone.Head, 'player', strip([[0, 1.95, 0], [0, 2.1, -0.06], [0, 2.2, -0.18], [0, 2.22, -0.3]], [0.035, 0.07, 0.06, 0.012], 0.03, [1, 0, 0]));
  p.add(Bone.Head, 'metal', sheet(0.13, 0.172, 0.19, 10, 40, 280, [0, 1.55, -0.005]), { color: 0x8c939b, shine: 0.45, double: true });
  p.add(Bone.Head, 'metal', box(0.022, 0.11, 0.02, [0, 1.6, 0.14]), { shine: 0.85 });
  p.add(Bone.Head, 'hair', box(0.13, 0.08, 0.06, [0, 1.51, 0.078]));
}

export const EG_GENERAL: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xb3825a, hair: 0x1d1712, cloth1: KAFTAN, cloth2: 0xf2ead3, metal: 0xc2c8cf, wood: 0x4a2a16, leather: 0x6b2a1e, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['accent', { color: EG_GOLD, shine: 0.85 }], hand: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Brocade kaftan in crimson over a white silk qaba: the front crossed over with a gold edge, gold
    // tiraz bands round the upper sleeves, gilded vambraces; split for the saddle with a gold hem.
    const k: Hull = { w0: 0.34, d0: 0.245, w1: 0.41, d1: 0.255, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(k));
    p.add(Bone.Torso, 'accent', box(0.05, 0.42, 0.262, [-0.03, 1.23, 0], [0, 0, -18]), { color: EG_GOLD, shine: 0.7 });
    p.add(Bone.Torso, 'accent', band(k, 1.41, 0.04, 0.012), { color: EG_GOLD, shine: 0.8 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'accent', cyl(0.06, 0.057, 0.07, 7, [0.215 * s, 1.28, 0]), { color: EG_GOLD, shine: 0.7 });
    ridingSkirt(p, 1.03, 0.66, 0.43, 0.31, 'cloth1');
    p.add(Bone.Pelvis, 'accent', box(0.276, 0.04, 0.034, [0, 0.69, 0.176], [-8, 0, 0]), { color: EG_GOLD, shine: 0.7 });
    p.add(Bone.Pelvis, 'accent', box(0.276, 0.04, 0.034, [0, 0.69, -0.176], [8, 0, 0]), { color: EG_GOLD, shine: 0.7 });
    // Player colour: the broad silk sash, the plume and the banner.
    waistSash(p, 1.0, 0.37, 0.28, 0.1, 0.3);
    amirHelmet(p);
    // The sanjak on his back, a gold-hilted saber in hand, its scabbard at the left hip.
    sanjak(p, -0.16, EG_GOLD);
    curvedSword(p, 0.76, 0.12, ['accent', { color: EG_GOLD, shine: 0.85 }], 0x3a2214);
    scabbard(p, [0.2, 0.98, 0.14], [0.25, 0.66, -0.55], 0.024, ['leather', { color: 0x2a1a12 }], ['accent', { color: EG_GOLD, shine: 0.85 }], 0.04);
  },
};

// ---------------------------------------------------------------- England

const EN_GOLD = 0xc9a54a;

export const EN_GENERAL: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xe7bd9d, hair: 0x6b4628, cloth1: EN.accent, cloth2: EN.secondary, metal: 0xc0c7ce, wood: 0x5a3a22, leather: 0x3a2618, accent: EN_GOLD },
  build(p) {
    addBody(p, { torso: 'metal', pelvis: 'metal', sleeve: 'metal', cuff: 'metal', hand: 'metal', thigh: 'metal', shin: 'metal', foot: 'metal' });
    // Surcoat in the player colour over full plate: a gold border, a gold chevron, a gilded sword
    // belt, the skirts split for the saddle.
    const coat: Hull = { w0: 0.345, d0: 0.245, w1: 0.405, d1: 0.255, y0: 1.03, y1: 1.4 };
    p.add(Bone.Torso, 'player', hull(coat));
    p.add(Bone.Torso, 'accent', band(coat, 1.385, 0.03), { shine: 0.8 });
    for (const s of [1, -1]) p.add(Bone.Torso, 'accent', box(0.04, 0.22, 0.262, [0.075 * s, 1.24, 0], [0, 0, -50 * s]), { shine: 0.75 });
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.04, 0.045), { shine: 0.8 });
    splitSkirt(p, 'player', {}, 1.03, 0.72, 0.43, 0.3);
    p.add(Bone.Pelvis, 'accent', box(0.276, 0.03, 0.034, [0, 0.74, 0.17], [-8, 0, 0]), { shine: 0.8 });
    // Plate: big pauldrons with raised guards, couters, gauntlet cuffs, poleyns and gilded spurs.
    for (const s of [1, -1]) {
      const upper = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const fore = s > 0 ? Bone.ForearmL : Bone.ForearmR;
      const shin = s > 0 ? Bone.ShinL : Bone.ShinR;
      p.add(upper, 'metal', ball(0.1, [0.238 * s, 1.385, 0], [1, 0.85, 1.1], 7, 4), { shine: 0.95 });
      p.add(upper, 'metal', box(0.02, 0.09, 0.18, [0.19 * s, 1.47, 0], [0, 0, 12 * s]), { shine: 0.95 });
      p.add(fore, 'metal', ball(0.056, [0.215 * s, 1.11, -0.03], [1, 1, 1], 6, 4), { shine: 0.95 });
      p.add(fore, 'metal', cyl(0.06, 0.048, 0.08, 7, [0.215 * s, 0.9, 0]), { shine: 0.95 });
      p.add(shin, 'metal', ball(0.068, [0.1 * s, 0.49, 0.03], [1, 1, 1], 6, 4), { shine: 0.95 });
      p.add(shin, 'accent', rod([0.1 * s, 0.06, -0.08], [0.1 * s, 0.06, -0.17], 0.009, 4), { shine: 0.9 });
    }
    // Armet: a round skull, a pointed visor with a dark sight, the bevor at the chin, a gilded wreath
    // and a big plume in the player colour and white.
    p.add(Bone.Head, 'metal', dome(0.138, [0, 1.655, -0.005], [1, 1.05, 1.05], 10, 4), { shine: 0.95 });
    p.add(Bone.Head, 'metal', cyl(0.138, 0.12, 0.17, 10, [0, 1.575, -0.005]), { shine: 0.95 });
    p.add(Bone.Head, 'metal', cone(0.1, 0.13, 6, [0, 1.62, 0.14], [90, 0, 0], [1.1, 1, 0.7]), { shine: 0.95 });
    p.add(Bone.Head, 'metal', sheet(0.142, 0.142, 0.02, 10, -50, 100, [0, 1.655, 0]), { color: 0x0d0d0f, shine: 0, double: true });
    p.add(Bone.Head, 'accent', ring(0.13, 0.018, [0, 1.73, -0.005], [-6, 0, 0], undefined, 4, 12), { shine: 0.85 });
    p.add(Bone.Head, 'player', strip([[0, 1.76, -0.08], [0, 1.9, -0.14], [0, 1.98, -0.26], [0, 1.94, -0.38]], [0.06, 0.11, 0.09, 0.02], 0.05, [1, 0, 0]));
    p.add(Bone.Head, 'cloth1', strip([[0.03, 1.77, -0.06], [0.05, 1.87, -0.1], [0.07, 1.92, -0.2]], [0.04, 0.07, 0.015], 0.035, [1, 0, 0]));
    // The standard on his back, an arming sword with a gilded guard, its scabbard at the left hip.
    standard(p, -0.16, EN.accent, EN.primary, EN_GOLD);
    straightSword(p, { blade: 0.8, width: 0.048, metal: STEEL, guard: 0.15, guardSlot: 'accent', pommel: 'ball', grip: 0x2a1a12 });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.56, -0.6], 0.023, ['leather', {}], ['accent', { shine: 0.85 }], 0.03);
  },
};

