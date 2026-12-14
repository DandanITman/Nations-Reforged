// Japan civil units (docs/GDD.md sections 3 and 5.8): Hyakusho (citizen), Scout, Konidaba driver,
// Merchant, Caravan driver, Scholar and Kannushi. Plain cotton in indigo and undyed tones; the
// player colour shows on obi, armbands, hat bands and the merchant's bundle.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { backBundle, book, gown, goad, robeSleeves, shade, shide, staff, strawHat, toolSet } from './civilGear';
import { ridingSkirt } from './m2Cavalry';
import { armband, chestSash, sashimono } from './m2Gear';
import { along, ball, box, cone, cyl, disc, dome, offset, perp, ring, rod, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const JP = NATIONS.japan;
const SKIN = 0xdcb089;
const HAIR = 0x17130f;
const STRAW = 0xc4a86a;
const SANDAL = 0x9a8456;
const INDIGO = 0x34466a;
const COTTON = 0xd9cfb6;

/** Hair tied in a topknot (chonmage): shaved pate, side hair and the knot laid forward on the crown. */
function topknot(p: Parts): void {
  p.add(Bone.Head, 'hair', ball(0.117, [0, 1.615, -0.02], [1, 0.92, 1.02], 7, 5));
  p.add(Bone.Head, 'hair', rod([0, 1.725, -0.06], [0, 1.735, 0.04], 0.018, 5));
}

/** Crossed kimono collar over the chest (left over right), in a lighter cloth. */
function collar(p: Parts, color: number): void {
  p.add(Bone.Torso, 'cloth2', box(0.05, 0.3, 0.02, [0.03, 1.3, 0.118], [0, 0, -30]), { color });
  p.add(Bone.Torso, 'cloth2', box(0.05, 0.22, 0.02, [-0.04, 1.33, 0.114], [0, 0, 30]), { color });
}

/** Short coat (happi or kosode) from the shoulders to just over the hips: it clears the thighs of a seated driver. */
function shortCoat(p: Parts, slot: 'cloth1' | 'cloth2', bottom: number): void {
  p.add(Bone.Torso, slot, hull(TORSO, 0.012));
  p.add(Bone.Pelvis, slot, hull({ w0: 0.36, d0: 0.26, w1: 0.33, d1: 0.235, y0: bottom, y1: 1.05 }));
}

/** Katana in the right fist along the sword carry axis: black wrapped hilt, round guard, a gently curved blade. */
function katana(p: Parts): void {
  const g = p.gripR;
  const d = unit(-0.05, 0.85, 0.52);
  const n = perp(d, [0, 0, -1]);
  p.hold(Bone.ForearmR, 'leather', rod(along(g, d, -0.17), along(g, d, 0.07), 0.017, 5), { color: 0x1b1715 });
  p.hold(Bone.ForearmR, 'accent', disc(0.042, 0.012, 8, along(g, d, 0.08), [-58, 0, 0]), { color: 0x8a6a2a, shine: 0.8 });
  const b0 = along(g, d, 0.09);
  p.hold(
    Bone.ForearmR,
    'metal',
    strip([b0, offset(along(b0, d, 0.3), n, 0.008), offset(along(b0, d, 0.55), n, 0.022), offset(along(b0, d, 0.68), n, 0.036)], [0.034, 0.032, 0.028, 0], 0.01, n),
    { shine: 1 },
  );
}

export const JP_CITIZEN: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: INDIGO, cloth2: COTTON, metal: 0x45464a, wood: 0x8a6a44, leather: SANDAL, accent: 0x5a3a24 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Short indigo kosode to mid thigh, pale collar, obi in the player colour, armband on the left arm.
    const kosode: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.72, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(kosode));
    collar(p, COTTON);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.075, 0.042));
    armband(p, 1);
    // Rolled-up sleeves tied back, wrapped leggings and straw sandals.
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'cloth2', cyl(0.062, 0.05, 0.05, 6, [0.1 * s, 0.4, 0]), { color: shade(COTTON, 0.8) });
    topknot(p);
    // Sugegasa: wide conical straw hat with a player colour crown band.
    strawHat(p, 0.31, 0.2, 1.705, STRAW);
    toolSet(p, 0x8a6a44, 0xa0784c);
  },
};

export const JP_SCOUT: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2b2a33, cloth2: 0x4a3f36, metal: 0xc2c8cf, wood: 0x2a1c15, leather: 0x4f3a2a, accent: JP.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', hand: 'leather', thigh: 'cloth2', shin: 'cloth1', foot: 'leather' });
    // Dark riding kosode and split hakama panels for the saddle; a player colour sash and armbands.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.01));
    ridingSkirt(p, 1.03, 0.78, 0.4, 0.28, 'cloth2');
    collar(p, 0x55525e);
    chestSash(p, 1, 0.07, 0.262);
    armband(p, 1);
    armband(p, -1);
    // Zukin hood: dark wrap over the head and neck, the face open, a player colour hachimaki over it.
    p.add(Bone.Head, 'cloth1', ball(0.135, [0, 1.63, -0.03], [1, 1.04, 1.04], 8, 6));
    p.add(Bone.Head, 'cloth1', box(0.2, 0.2, 0.06, [0, 1.48, -0.12], [12, 0, 0]));
    p.add(Bone.Head, 'player', ring(0.132, 0.02, [0, 1.68, -0.02], [6, 0, 0], undefined, 4, 10));
    p.add(Bone.Head, 'player', box(0.03, 0.16, 0.02, [0.03, 1.6, -0.165], [12, 0, -22]));
    // A small sashimono in the player colour marks the light rider.
    sashimono(p, 0.22, 0.42, -0.15, JP.accent, 'cloth1');
    katana(p);
  },
};

export const JP_SUPPLY: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2e2a2a, cloth2: 0x1d1d1f, metal: 0x3b3e44, wood: 0x6a4a2a, leather: SANDAL, accent: JP.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Baggage train driver: dark happi coat with a red collar, black momohiki, the player colour at the waist and arm.
    shortCoat(p, 'cloth1', 0.86);
    collar(p, JP.primary);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.07, 0.035));
    armband(p, 1);
    topknot(p);
    // Jingasa: flat lacquered war hat, player colour rim.
    p.add(Bone.Head, 'cloth2', cone(0.3, 0.12, 10, [0, 1.77, 0]), { shine: 0.55 });
    p.add(Bone.Head, 'player', cyl(0.305, 0.305, 0.018, 10, [0, 1.708, 0]));
    goad(p, 0.85, 0x6a4a2a);
  },
};

export const JP_MERCHANT: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x7a5a2e, cloth2: 0x2e2a26, metal: 0x8a6a2a, wood: 0x5a3e26, leather: SANDAL, accent: 0xd8c8a0 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth2', cuff: 'cloth2', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Ochre kimono to the ankles under a dark haori jacket.
    gown(p, 'cloth1', 0.14, 0.08);
    p.add(Bone.Torso, 'cloth2', hull(TORSO, 0.018));
    p.add(Bone.Pelvis, 'cloth2', hull({ w0: 0.4, d0: 0.3, w1: 0.36, d1: 0.26, y0: 0.74, y1: 1.05 }));
    p.add(Bone.Torso, 'accent', box(0.05, 0.36, 0.02, [0.035, 1.24, 0.126], [0, 0, -8]));
    p.add(Bone.Torso, 'accent', box(0.05, 0.36, 0.02, [-0.035, 1.24, 0.126], [0, 0, 8]));
    robeSleeves(p, 'cloth2', {}, 0.15);
    topknot(p);
    // The big furoshiki bundle on his back in the player colour: the trader's mark; a coin purse at the obi.
    backBundle(p, 'player');
    p.add(Bone.Pelvis, 'leather', box(0.07, 0.15, 0.17, [0.205, 0.93, 0.04], [0, 0, 6]), { color: 0x5a3a22 });
    p.add(Bone.Pelvis, 'accent', box(0.075, 0.03, 0.06, [0.21, 1.02, 0.04]), { color: 0x8a6a2a, shine: 0.6 });
    const top = staff(p, 1.55, 0.017);
    p.hold(Bone.ForearmR, 'accent', ball(0.03, top, [1, 1, 1], 6, 4), { color: 0x3a2a1a });
  },
};

export const JP_CARAVAN: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x8a6a46, cloth2: COTTON, metal: 0x45464a, wood: 0x6a4a2a, leather: SANDAL, accent: 0x3a2e24 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Carter: brown kosode tucked up over pale momohiki, player obi and armband, a straw hat.
    shortCoat(p, 'cloth1', 0.85);
    collar(p, COTTON);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.075, 0.04));
    armband(p, 1);
    topknot(p);
    strawHat(p, 0.29, 0.19, 1.705, shade(STRAW, 0.92));
    goad(p, 0.85, 0x6a4a2a);
  },
};

export const JP_SCHOLAR: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2f3550, cloth2: 0x1d1d1f, metal: 0x8a6a2a, wood: 0x3a2a1a, leather: 0x6a2a24, accent: 0xd8cdb0 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: ['leather', { color: 0x2a2220 }] });
    // Long dark robe with wide sleeves, pale under-collar, the player colour at the waist and as a stole.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
    gown(p, 'cloth1', 0.12, 0.1);
    robeSleeves(p, 'cloth1', {}, 0.17);
    collar(p, 0xd8cdb0);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.065, 0.045));
    p.add(Bone.Torso, 'player', box(0.05, 0.4, 0.02, [0.07, 1.22, 0.124]));
    p.add(Bone.Torso, 'player', box(0.05, 0.4, 0.02, [-0.07, 1.22, 0.124]));
    topknot(p);
    // Small folded black cap (ori-eboshi) over the knot.
    p.add(Bone.Head, 'cloth2', box(0.12, 0.08, 0.17, [0, 1.75, -0.01], [-8, 0, 0]), { shine: 0.4 });
    p.add(Bone.Head, 'cloth2', box(0.1, 0.05, 0.08, [0, 1.79, 0.05], [-30, 0, 0]), { shine: 0.4 });
    book(p, 0x6a2a24, 0xc9a54a);
  },
};

export const JP_PRIEST: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xf4f2ea, cloth2: 0x8fa3c4, metal: 0x8a6a2a, wood: 0xd9c7a0, leather: 0x2a2220, accent: 0x111114 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Kannushi: white joe with very wide sleeves over pale blue hakama to the ankles.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.016));
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.38, d0: 0.28, w1: 0.34, d1: 0.24, y0: 0.82, y1: 1.05 }));
    gown(p, 'cloth2', 0.1, 0.16);
    robeSleeves(p, 'cloth1', {}, 0.2);
    for (const s of [1, -1]) {
      const fore = s > 0 ? Bone.ForearmL : Bone.ForearmR;
      p.add(fore, 'cloth1', box(0.21, 0.12, 0.23, [0.218 * s, 0.86, 0.004]));
    }
    // Player colour: the sash at the waist and the cords round the sleeve hems.
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.02, 0.07, 0.05));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.3, 0.02, [0.06, 0.84, 0.17], [8, 0, 4]));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, 'player', box(0.214, 0.022, 0.236, [0.218 * s, 0.805, 0.004]));
    // Tall black eboshi, raked back, its chin cord pale.
    p.add(Bone.Head, 'hair', ball(0.116, [0, 1.62, -0.016], [1, 1, 1], 7, 5));
    p.add(Bone.Head, 'accent', cyl(0.085, 0.112, 0.3, 8, [0, 1.83, -0.04], [-10, 0, 0], [1, 1, 1.1]), { shine: 0.45 });
    p.add(Bone.Head, 'accent', dome(0.085, [0, 1.975, -0.065], [1, 0.6, 1.1], 8, 2), { shine: 0.45 });
    p.add(Bone.Head, 'cloth1', box(0.012, 0.12, 0.012, [0.1, 1.6, 0.03], [0, 0, 8]));
    // Haraegushi: a pale wand with white paper shide streamers.
    const g = p.gripR;
    const top: V3 = [g[0], g[1] + 0.62, g[2]];
    p.hold(Bone.ForearmR, 'wood', rod([g[0], g[1] - 0.12, g[2]], top, 0.014, 5));
    p.hold(Bone.ForearmR, 'wood', cone(0.04, 0.08, 6, [top[0], top[1] + 0.02, top[2]]), { color: 0xe8dcc0 });
    shide(p, top, 6, 0.34);
  },
};
