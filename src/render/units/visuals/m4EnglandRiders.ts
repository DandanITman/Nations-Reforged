// England, Ancient to Gunpowder mounted fighters (docs/GDD.md sections 3 and 5.7): the Briton chariot
// warrior (he stands in a wicker chariot drawn by the mount code), Saxon Riders, Hobelars in padded
// jacks, Border Reivers in steel bonnets and jacks of plate, and the Ironsides cuirassiers in
// lobster-pot helmets and buff coats. Skirts are split for the saddle (ridingSkirt).

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { roundShield } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { armband, chestSash, heldLance } from './m2Gear';
import { checkedTrousers, longHair, torc, woadMarks } from './m4England';
import { heldSpear, IRON, scabbard, STEEL, straightSword } from './m4Gear';
import { ball, box, cone, cyl, dome, ring, rod, sheet, strip } from './shapes';
import type { Parts, VisualDef } from './types';

const EN = NATIONS.england;
const SKIN = 0xe7bd9d;
const GOLD = 0xc9a54a;
const BUFF = 0xc8a46a;

/** A cloak in the player colour streaming back from the shoulders. */
function flyingCloak(p: Parts, bottom: number): void {
  p.add(Bone.Torso, 'player', box(0.44, 0.06, 0.26, [0, 1.43, -0.02]));
  p.add(Bone.Torso, 'player', strip([[0, 1.43, -0.15], [0, 1.2, -0.27], [0, bottom, -0.36]], [0.42, 0.46, 0.5], 0.025, [1, 0, 0]), { double: true });
  p.add(Bone.Torso, 'accent', ball(0.03, [-0.15, 1.41, 0.11], [1, 1, 0.6], 6, 4), { color: GOLD, shine: 0.9 });
}

/** Kettle hat or steel bonnet: a round crown and a brim, a band round it. */
function kettleHat(p: Parts, brim: number, band_: 'player' | 'leather'): void {
  p.add(Bone.Head, 'metal', dome(0.128, [0, 1.655, 0], [1, 0.95, 1], 8, 3), { shine: 0.85 });
  p.add(Bone.Head, 'metal', cyl(0.13, brim, 0.05, 12, [0, 1.655, 0]), { shine: 0.85 });
  p.add(Bone.Head, band_, ring(0.129, 0.016, [0, 1.69, 0], undefined, undefined, 4, 12));
}

export const BRITON_CHARIOT: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: 0xa8602a, cloth1: 0x8a5a3a, cloth2: 0x6a4a2a, metal: IRON, wood: 0x6a4a2c, leather: 0x4f3420, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Chariot warrior: bare chest painted with woad, checked trousers, a torc, long red hair, the
    // cloak in the player colour streaming behind.
    woadMarks(p, true);
    checkedTrousers(p, 0x4a2a1a);
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.03));
    torc(p);
    longHair(p, 0xa8602a);
    flyingCloak(p, 0.9);
    heldSpear(p, { len: 2.2, r: 0.019, head: 0.3, width: 0.07, headColor: STEEL });
  },
};

export const SAXON_RIDER: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: 0x8a5a2a, cloth1: 0x3a4a7a, cloth2: 0x6a5a46, metal: 0x9aa1a8, wood: 0x7a5a38, leather: 0x4f3420, accent: 0xb08a4a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', hand: 'leather', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Thegn's rider: a blue tunic split for the saddle with a woven hem, leg wraps, a cloak in the
    // player colour, a spangenhelm with a nasal and cheek guards.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.01));
    ridingSkirt(p, 1.03, 0.72, 0.42, 0.3, 'cloth1');
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'accent', box(0.034, 0.03, 0.235, [0.22 * s, 0.735, 0], [0, 0, -8 * s]));
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.035));
    for (const s of [1, -1]) for (const y of [0.4, 0.3, 0.2]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'cloth2', cyl(0.06, 0.06, 0.03, 6, [0.1 * s, y, 0]), { color: 0xd8ccb0 });
    flyingCloak(p, 0.95);
    p.add(Bone.Head, 'hair', box(0.13, 0.09, 0.06, [0, 1.51, 0.078]));
    p.add(Bone.Head, 'metal', cone(0.13, 0.2, 8, [0, 1.77, 0]), { shine: 0.8 });
    p.add(Bone.Head, 'accent', cyl(0.133, 0.133, 0.03, 8, [0, 1.68, 0]), { shine: 0.8 });
    for (const a of [0, 1, 2, 3]) {
      const t = (a * Math.PI) / 2 + Math.PI / 4;
      p.add(Bone.Head, 'accent', rod([0.136 * Math.sin(t), 1.67, 0.136 * Math.cos(t)], [0, 1.875, 0], 0.012, 4, 0.006), { shine: 0.8 });
    }
    p.add(Bone.Head, 'metal', box(0.024, 0.1, 0.02, [0, 1.61, 0.13]), { shine: 0.85 });
    for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.02, 0.12, 0.08, [0.12 * s, 1.58, 0.04], [0, 0, -6 * s]), { shine: 0.8 });
    // Round shield with the player face, a sword with a lobed brass pommel.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.04, gl[2] + 0.05], 0.3, 12);
    straightSword(p, { blade: 0.76, width: 0.05, metal: STEEL, guard: 0.12, guardSlot: 'accent', pommel: 'ball', grip: 0x3a2a1a });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.6, -0.55], 0.024, ['leather', {}], ['accent', { shine: 0.8 }], 0.03);
  },
};

export const HOBELAR: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: 0x6b4628, cloth1: 0x8a6a42, cloth2: 0x5b4632, metal: 0xa7aeb5, wood: 0x7a5a38, leather: 0x4f3420, accent: EN.secondary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', hand: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Light horseman in a quilted aketon split for the saddle, riding boots, a kettle hat.
    const jack: Hull = { w0: 0.35, d0: 0.245, w1: 0.43, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(jack));
    for (const x of [-0.09, 0, 0.09]) p.add(Bone.Torso, 'cloth1', box(0.012, 0.38, 0.27, [x, 1.225, 0]), { color: 0x5e4626 });
    ridingSkirt(p, 1.03, 0.76, 0.42, 0.3, 'cloth1');
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.035));
    // Player colour: a broad sash across the chest, an armband and the hat band.
    chestSash(p, 1, 0.09, 0.285);
    armband(p, -1);
    kettleHat(p, 0.26, 'player');
    p.add(Bone.Head, 'hair', box(0.12, 0.06, 0.05, [0, 1.52, 0.08]));
    heldSpear(p, { len: 2.8, below: 0.55, r: 0.018, head: 0.28, width: 0.05, headColor: STEEL });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.66, -0.45], 0.02, ['leather', {}], ['metal', {}], 0.12);
  },
};

export const BORDER_REIVER: VisualDef = {
  weapon: 'lance',
  shield: false,
  palette: { skin: SKIN, hair: 0x5a3a22, cloth1: 0x3e3a34, cloth2: 0x5a5a4a, metal: 0x9aa1a8, wood: 0x7a5a38, leather: 0x2e241c, accent: 0x8a8c90 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'leather', hand: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Jack of plate: dark quilted canvas with rows of small plate studs, split for the saddle; long
    // riding boots to the thigh.
    const jack: Hull = { w0: 0.35, d0: 0.25, w1: 0.42, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(jack));
    for (const y of [1.1, 1.18, 1.26, 1.34]) for (const x of [-0.12, -0.04, 0.04, 0.12]) p.add(Bone.Torso, 'accent', box(0.028, 0.028, 0.272, [x, y, 0]), { shine: 0.7 });
    ridingSkirt(p, 1.03, 0.8, 0.42, 0.3, 'cloth1');
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'leather', cyl(0.085, 0.08, 0.2, 7, [0.1 * s, 0.56, 0]));
    // Player colour: a scarf at the throat with its ends flying and a sash at the waist.
    p.add(Bone.Torso, 'player', hull({ w0: 0.26, d0: 0.22, w1: 0.2, d1: 0.18, y0: 1.38, y1: 1.47 }, 0.012));
    p.add(Bone.Torso, 'player', strip([[-0.05, 1.42, -0.12], [-0.1, 1.34, -0.24], [-0.14, 1.28, -0.34]], [0.06, 0.05, 0.03], 0.01, [1, 0, 0]), { double: true, color: 0xd8d8d8 });
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.07, 0.04));
    // Steel bonnet: a morion cap with a pointed crown, a small stalk and a narrow brim.
    p.add(Bone.Head, 'hair', box(0.13, 0.08, 0.06, [0, 1.515, 0.078]));
    p.add(Bone.Head, 'metal', cone(0.128, 0.22, 10, [0, 1.77, -0.01]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', cyl(0.13, 0.13, 0.05, 10, [0, 1.68, -0.01]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', cyl(0.19, 0.19, 0.012, 12, [0, 1.66, -0.01], [-4, 0, 0], [1, 1, 1.15]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', cone(0.012, 0.05, 4, [0, 1.9, -0.01]), { shine: 0.85 });
    // Light lance with a pennon in the player colour.
    heldLance(p, { len: 3.4, back: 0.85, r: 0.017, head: 0.22, headWidth: 0.04, pennon: true });
  },
};

export const IRONSIDES: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: 0x5a3a22, cloth1: BUFF, cloth2: 0x2a2220, metal: 0x4a4e55, wood: 0x3a2618, leather: 0x1e1814, accent: 0xb4bbc2 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', hand: 'leather', thigh: 'cloth1', shin: 'leather', foot: 'leather' });
    // Cuirassier: a blackened breastplate and backplate over a buff coat whose skirts are split for the
    // saddle, a gauntlet on the bridle arm, tall jackboots.
    const plate: Hull = { w0: 0.34, d0: 0.255, w1: 0.41, d1: 0.27, y0: 1.04, y1: 1.42 };
    p.add(Bone.Torso, 'metal', hull(plate), { shine: 0.75 });
    p.add(Bone.Torso, 'metal', strip([[0, 1.4, 0.137], [0, 1.16, 0.15], [0, 1.06, 0.137]], [0.02, 0.03, 0.02], 0.02, [1, 0, 0]), { shine: 0.8 });
    p.add(Bone.Torso, 'accent', band(plate, 1.05, 0.02), { shine: 0.9 });
    ridingSkirt(p, 1.04, 0.74, 0.43, 0.31, 'cloth1');
    p.add(Bone.ForearmL, 'metal', cyl(0.06, 0.05, 0.2, 7, [0.215, 0.92, 0]), { shine: 0.75 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'leather', cyl(0.085, 0.07, 0.12, 7, [0.1 * s, 0.5, 0.01]));
    // Player colour: the field sash round the waist tied in a big bow at the hip, and over the shoulder.
    p.add(Bone.Torso, 'player', box(0.08, 0.6, 0.29, [0, 1.23, 0], [0, 0, 34]));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.09, 0.05));
    p.add(Bone.Pelvis, 'player', ball(0.06, [-0.2, 0.98, 0.08], [1, 0.8, 0.6], 6, 4));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.26, 0.02, [-0.22, 0.84, 0.1], [0, 0, 8]), { color: 0xd0d0d0 });
    // Lobster-pot helmet: a round skull, a peak with a three-bar face guard, ear flaps and the
    // articulated tail over the neck.
    p.add(Bone.Head, 'hair', box(0.13, 0.06, 0.05, [0, 1.535, 0.08]));
    p.add(Bone.Head, 'metal', dome(0.134, [0, 1.655, -0.005], [1, 1.02, 1.05], 10, 4), { shine: 0.8 });
    p.add(Bone.Head, 'metal', strip([[0, 1.67, 0.1], [0, 1.66, 0.2]], [0.22, 0.2], 0.012, [1, 0, 0]), { shine: 0.8 });
    for (const x of [-0.035, 0, 0.035]) p.add(Bone.Head, 'metal', box(0.012, 0.15, 0.012, [x, 1.585, 0.19], [-8, 0, 0]), { shine: 0.8 });
    for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.02, 0.14, 0.1, [0.135 * s, 1.56, 0.02]), { shine: 0.8 });
    for (let i = 0; i < 3; i++) {
      const y = 1.6 - i * 0.045;
      p.add(Bone.Head, 'metal', sheet(0.14 + i * 0.01, 0.15 + i * 0.01, 0.05, 10, 110, 140, [0, y, -0.01 - i * 0.02]), { shine: 0.8, double: true });
    }
    // Backsword with a basket hilt.
    straightSword(p, { blade: 0.86, width: 0.042, metal: STEEL, guard: 0, guardSlot: 'accent', pommel: 'basket', grip: 0x2a1a12 });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.56, -0.62], 0.022, ['leather', {}], ['accent', { shine: 0.8 }], 0.03);
  },
};
