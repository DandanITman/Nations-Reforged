// Egypt, Classical to Gunpowder mounted fighters (docs/GDD.md sections 3 and 5.6): the War Chariot
// archer and the Heavy Chariot spearman (they stand in chariots drawn by the mount code), Bedouin
// Raiders and Lancers in desert robes, and the heavy Burji Mamluks. Skirts are split for the saddle
// (ridingSkirt) so they also clear the legs of a chariot fighter.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { bow, roundShield } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { armband, heldLance, waistSash } from './m2Gear';
import { armlets, headcloth, scaleCorslet, wig } from './m4Egypt';
import { ANGULAR_BOW, archTop, backShield, BRONZE, curvedSword, heldSpear, quiver } from './m4Gear';
import { along, ball, box, cone, cyl, ring, rod, sheet, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const EG = NATIONS.egypt;
const SKIN = 0xb3825a;
const HAIR = 0x1d1712;
const LINEN = 0xf4f1e8;
const MAIL = 0x8c939b;

/** Keffiyeh over the head and shoulders, held by a black double agal cord. */
function keffiyeh(p: Parts, cloth: number, trim: number): void {
  p.add(Bone.Head, 'cloth2', ball(0.138, [0, 1.65, -0.02], [1.05, 1, 1.08], 8, 6), { color: cloth });
  p.add(Bone.Head, 'cloth2', strip([[0, 1.62, -0.1], [0, 1.42, -0.18]], [0.3, 0.36], 0.03, [1, 0, 0]), { color: cloth });
  for (const s of [1, -1]) p.add(Bone.Head, 'cloth2', strip([[0.12 * s, 1.6, 0.0], [0.15 * s, 1.42, 0.02]], [0.09, 0.12], 0.02, [0, 0, 1]), { color: cloth });
  p.add(Bone.Head, 'cloth2', strip([[0, 1.43, -0.18], [0, 1.4, -0.19]], [0.36, 0.36], 0.032, [1, 0, 0]), { color: trim });
  p.add(Bone.Head, 'hair', ring(0.122, 0.014, [0, 1.73, -0.02], [4, 0, 0], undefined, 3, 10), { color: 0x111111 });
  p.add(Bone.Head, 'hair', ring(0.124, 0.014, [0, 1.705, -0.02], [4, 0, 0], undefined, 3, 10), { color: 0x111111 });
  p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
}

/** Desert robe: a long thobe split for the saddle. */
function thobe(p: Parts, bottom: number): void {
  p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
  ridingSkirt(p, 1.03, bottom, 0.42, 0.3, 'cloth1');
}

/** Open cloak (bisht or aba) over the shoulders and down the back, trimmed at the edges. */
function cloak(p: Parts, color: number, trim: number, bottom: number): void {
  p.add(Bone.Torso, 'cloth2', box(0.48, 0.08, 0.29, [0, 1.42, -0.015]), { color });
  p.add(Bone.Torso, 'cloth2', strip([[0, 1.43, -0.155], [0, bottom, -0.24]], [0.46, 0.56], 0.035, [1, 0, 0]), { color });
  for (const s of [1, -1]) {
    p.add(Bone.Torso, 'cloth2', box(0.08, 0.42, 0.04, [0.17 * s, 1.23, 0.08], [0, 0, 4 * s]), { color });
    p.add(Bone.Torso, 'accent', box(0.016, 0.42, 0.044, [0.13 * s, 1.23, 0.09], [0, 0, 4 * s]), { color: trim, shine: 0.7 });
  }
}

export const WAR_CHARIOT: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: BRONZE, wood: 0x5a3a22, leather: 0x7a4a26, accent: EG.primary },
  build(p) {
    addBody(p, { torso: ['metal', { shine: 0.7 }], pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xc8a46a }] });
    // New Kingdom chariot archer: a bronze scale corslet with short linen sleeves, a kilt split at the sides.
    scaleCorslet(p, BRONZE);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1', cyl(0.074, 0.066, 0.13, 7, [0.215 * s, 1.34, 0]));
    ridingSkirt(p, 1.03, 0.66, 0.4, 0.29, 'cloth1');
    p.add(Bone.Pelvis, 'cloth2', band(PELVIS, 1.0, 0.04, 0.035));
    // Player colour: a broad sash at the waist, the headband and its streamers, the armbands.
    p.add(Bone.Torso, 'player', band(TORSO, 1.06, 0.07, 0.03));
    armband(p, 1, 1.25, 0.07);
    armband(p, -1, 1.25, 0.07);
    wig(p);
    p.add(Bone.Head, 'player', ring(0.13, 0.016, [0, 1.66, 0], [6, 0, 0], [1.05, 1, 1.06], 3, 12));
    for (const s of [1, -1]) p.add(Bone.Head, 'player', strip([[0.03 * s, 1.65, -0.13], [0.06 * s, 1.52, -0.22], [0.1 * s, 1.42, -0.3]], [0.04, 0.035, 0.02], 0.01, [1, 0, 0]), { double: true, color: 0xd8d8d8 });
    armlets(p, 'accent', { shine: 0.8 });
    // Quiver on the back on a strap from the right shoulder, the angular composite bow in the left fist.
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.27, [0, 1.23, 0], [0, 0, 36]));
    quiver(p, Bone.Torso, [0.1, 0.98, -0.17], [-0.06, 1.46, -0.2], 0.05, 'cloth2', {}, 5, ['accent', { shine: 0.7 }]);
    const axis = unit(0.05, 1, 0.35);
    bow(p, Bone.ForearmL, p.gripL, axis, unit(0, -0.35, 1), ANGULAR_BOW, [1, 5], 0.009, 0.018, { shine: 0.4 });
    p.hold(Bone.ForearmL, 'accent', rod(along(p.gripL, axis, 0.07), along(p.gripL, axis, 0.1), 0.021, 5), { shine: 0.8 });
  },
};

export const HEAVY_CHARIOT: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: BRONZE, wood: 0x6a4a2a, leather: 0x6b4226, accent: EG.primary },
  build(p) {
    addBody(p, { torso: ['metal', { shine: 0.7 }], pelvis: 'cloth1', sleeve: ['metal', { shine: 0.6 }], cuff: 'skin', thigh: 'skin', shin: ['leather', { color: 0x7a4a26 }], foot: ['leather', { color: 0xc8a46a }] });
    // Heavy chariot spearman: a long bronze scale coat to the knee with scale sleeves and lapis edging.
    scaleCorslet(p, BRONZE);
    ridingSkirt(p, 1.04, 0.58, 0.44, 0.31, 'metal', { color: BRONZE, shine: 0.7 });
    for (const s of [1, -1]) {
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.034, 0.03, 0.25, [0.23 * s, 0.6, 0], [0, 0, -8 * s]));
      p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'metal', cyl(0.08, 0.072, 0.18, 7, [0.215 * s, 1.31, 0]), { shine: 0.7 });
    }
    p.add(Bone.Pelvis, 'cloth2', box(0.27, 0.03, 0.03, [0, 0.6, 0.17], [-8, 0, 0]));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.05, 0.05));
    // Striped headcloth with lappets.
    headcloth(p, ['cloth1', {}], ['cloth2', {}]);
    // The shield rides on his back while both hands are free for the spear and the chariot rail.
    backShield(p, archTop(0.46, 0.76, 0.02), [0, 1.18, -0.2], ['leather', {}]);
    heldSpear(p, { len: 2.6, r: 0.02, head: 0.3, width: 0.065, headColor: BRONZE, butt: BRONZE });
  },
};

export const BEDOUIN_RAIDER: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xece6d6, cloth2: 0x3a2a20, metal: 0xc2c8cf, wood: 0x4a2a16, leather: 0x6b4226, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'leather', foot: 'leather' });
    // White thobe, a dark bisht trimmed in gold, a red and white keffiyeh under a black agal.
    thobe(p, 0.6);
    cloak(p, 0x3a2a20, EG.primary, 0.82);
    keffiyeh(p, 0xb8443a, 0xece6d6);
    // Player colour: a broad sash and an armband.
    waistSash(p, 1.0, 0.36, 0.27, 0.1, 0.3);
    armband(p, 1, 1.24, 0.07);
    // Khanjar in the sash, the scimitar drawn.
    const k0: V3 = [-0.04, 1.02, 0.16];
    p.add(Bone.Pelvis, 'metal', strip([k0, [-0.02, 0.9, 0.18], [0.04, 0.84, 0.17]], [0.05, 0.045, 0.02], 0.025, [1, 0, 0]), { color: 0xc2c8cf, shine: 0.9 });
    p.add(Bone.Pelvis, 'accent', rod(k0, [-0.05, 1.1, 0.15], 0.016, 5), { shine: 0.8 });
    curvedSword(p, 0.74, 0.11, ['accent', { shine: 0.8 }], 0x3a2214);
  },
};

export const BEDOUIN_LANCER: VisualDef = {
  weapon: 'lance',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xd9c7a0, cloth2: 0x6a4a32, metal: 0xb4bbc2, wood: 0x8a7a4a, leather: 0x6b4226, accent: 0xece6d6 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'leather', foot: 'leather' });
    // Sand thobe under a brown and white striped aba, white keffiyeh, black agal.
    thobe(p, 0.62);
    cloak(p, 0x6a4a32, 0xece6d6, 0.78);
    for (const x of [-0.12, 0.12]) p.add(Bone.Torso, 'accent', strip([[x, 1.42, -0.17], [x * 1.2, 0.8, -0.25]], [0.06, 0.07], 0.04, [1, 0, 0]));
    keffiyeh(p, 0xf2eee4, 0xd8d0bc);
    waistSash(p, 1.0, 0.36, 0.27, 0.09, 0.28);
    armband(p, -1, 1.24, 0.07);
    // Long reed lance with a slim head, a black ostrich tuft and a player colour pennon.
    const len = 4.3;
    const back = 1.0;
    const head = 0.3;
    heldLance(p, { len, back, r: 0.016, head, headWidth: 0.034, pennon: true });
    const g = p.gripR;
    p.hold(Bone.ForearmR, 'hair', ball(0.06, [g[0], g[1] + len - back - head - 0.05, g[2]], [1, 1.5, 1], 6, 4), { color: 0x141414 });
  },
};

export const BURJI_MAMLUK: VisualDef = {
  weapon: 'lance',
  shield: true,
  palette: { skin: 0xc79a72, hair: 0x4a3020, cloth1: 0x8a1e1a, cloth2: 0xf2ead3, metal: 0xa4abb3, wood: 0x4a2a16, leather: 0x6b3a22, accent: EG.primary },
  build(p) {
    addBody(p, { torso: ['metal', { color: MAIL, shine: 0.45 }], pelvis: 'cloth1', sleeve: ['metal', { color: MAIL, shine: 0.45 }], cuff: ['metal', { shine: 0.75 }], hand: 'leather', thigh: 'cloth1', shin: 'leather', foot: 'leather' });
    // Circassian heavy cavalry: lamellar over mail with gilded edges, plate shoulders and vambraces,
    // a red kaftan and mail skirts split for the saddle.
    const lam: Hull = { w0: 0.35, d0: 0.245, w1: 0.42, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'metal', hull(lam), { shine: 0.65 });
    for (const y of [1.09, 1.16, 1.23, 1.3, 1.37]) p.add(Bone.Torso, 'metal', band(lam, y, 0.01, 0.004), { color: 0x4a4c50, shine: 0.3 });
    p.add(Bone.Torso, 'accent', band(lam, 1.415, 0.025), { shine: 0.85 });
    p.add(Bone.Torso, 'accent', band(lam, 1.04, 0.03), { shine: 0.85 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'metal', box(0.16, 0.13, 0.17, [0.245 * s, 1.36, 0], [0, 0, -14 * s]), { shine: 0.7 });
    ridingSkirt(p, 1.03, 0.66, 0.42, 0.3, 'cloth1');
    ridingSkirt(p, 1.03, 0.8, 0.43, 0.31, 'metal', { color: MAIL, shine: 0.45 });
    waistSash(p, 1.02, 0.36, 0.27, 0.08, 0.24);
    // Tall pointed helmet with a nasal, a mail aventail round the face and a plume.
    p.add(Bone.Head, 'metal', cone(0.134, 0.34, 9, [0, 1.81, 0]), { shine: 0.85 });
    p.add(Bone.Head, 'accent', cyl(0.138, 0.138, 0.04, 9, [0, 1.66, 0]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', sheet(0.13, 0.175, 0.2, 10, 30, 300, [0, 1.56, -0.005]), { color: MAIL, shine: 0.45, double: true });
    p.add(Bone.Head, 'metal', box(0.022, 0.12, 0.02, [0, 1.6, 0.135]), { shine: 0.85 });
    p.add(Bone.Head, 'cloth2', strip([[0, 1.95, -0.02], [0, 2.06, -0.08], [0, 2.1, -0.18]], [0.03, 0.05, 0.015], 0.015, [1, 0, 0]), { double: true });
    p.add(Bone.Head, 'hair', box(0.13, 0.08, 0.06, [0, 1.51, 0.078]));
    // Small round shield, a lance in gold and red with a player colour pennon.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.04, gl[2] + 0.05], 0.24, 12);
    heldLance(p, { len: 3.6, back: 0.9, r: 0.02, bands: [EG.primary, 0x8a1e1a], head: 0.3, headWidth: 0.045, pennon: true });
  },
};
