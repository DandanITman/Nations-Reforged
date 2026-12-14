// England civil units (docs/GDD.md sections 3 and 5.8): Villager (citizen), Outrider (scout), Supply
// Wagon driver, Merchant, Caravan driver, Scholar and Priest. Wool in russet, green and brown; the
// player colour shows on armbands, sashes, hoods, hat bands and the priest's stole.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { beard, book, brimHat, goad, gown, hair, horn, inkHorn, robeSleeves, satchel, shade, staff, staffCross, toolSet } from './civilGear';
import { ridingSkirt } from './m2Cavalry';
import { armband, waistSash } from './m2Gear';
import { along, ball, box, cone, cyl, dome, ring, rod, strip, unit } from './shapes';
import type { Parts, VisualDef } from './types';

const EN = NATIONS.england;
const SKIN = 0xe7bd9d;
const HAIR = 0x6b4628;
const LINEN = 0xece6d6;

/** Linen coif: a close white cap over the crown and ears, tied under the chin. */
function coif(p: Parts): void {
  p.add(Bone.Head, 'cloth2', ball(0.124, [0, 1.635, -0.012], [1, 0.98, 1.04], 8, 6), { color: LINEN });
  for (const s of [1, -1]) p.add(Bone.Head, 'cloth2', box(0.02, 0.1, 0.05, [0.1 * s, 1.55, 0.02], [0, 0, 10 * s]), { color: LINEN });
}

/** Arming sword in the right fist along the sword carry axis. */
function shortSword(p: Parts): void {
  const g = p.gripR;
  const d = unit(-0.05, 0.85, 0.52);
  p.hold(Bone.ForearmR, 'metal', ball(0.024, along(g, d, -0.1), [1, 1, 1], 6, 4), { shine: 0.8 });
  p.hold(Bone.ForearmR, 'leather', rod(along(g, d, -0.09), along(g, d, 0.07), 0.016, 5));
  p.hold(Bone.ForearmR, 'metal', strip([along(g, d, 0.065), along(g, d, 0.09)], [0.16, 0.16], 0.026, [1, 0, 0]), { shine: 0.8 });
  p.hold(Bone.ForearmR, 'metal', strip([along(g, d, 0.09), along(g, d, 0.6), along(g, d, 0.72)], [0.046, 0.036, 0], 0.012, [1, 0, 0]), { shine: 1 });
}

export const EN_CITIZEN: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x8a5a36, cloth2: 0x5b5848, metal: 0x45464a, wood: 0x7a5a38, leather: 0x4f3420, accent: LINEN },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Villager: russet wool tunic to mid thigh, leather belt, grey hose; the player colour as a sash and an armband.
    const tunic: Hull = { w0: 0.41, d0: 0.3, w1: 0.34, d1: 0.24, y0: 0.7, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'leather', band(tunic, 1.0, 0.035));
    p.add(Bone.Torso, 'cloth1', box(0.1, 0.12, 0.02, [0, 1.38, 0.112]), { color: LINEN });
    waistSash(p, 0.95, 0.38, 0.28, 0.07, 0.24);
    armband(p, 1);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'leather', cyl(0.064, 0.058, 0.14, 6, [0.1 * s, 0.1, 0.01]));
    coif(p);
    toolSet(p, 0x7a5a38, 0x9a7a52);
  },
};

export const EN_SCOUT: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x3d4a2c, cloth2: 0x5b4632, metal: 0xa7aeb5, wood: 0x6b4a2b, leather: 0x4a3020, accent: 0xc9a54a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Outrider: green jerkin split for the saddle, riding boots; a player colour hood and capelet with a liripipe.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.012));
    ridingSkirt(p, 1.03, 0.78, 0.4, 0.29, 'cloth1');
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.03));
    p.add(Bone.Torso, 'player', hull({ w0: 0.48, d0: 0.32, w1: 0.2, d1: 0.18, y0: 1.28, y1: 1.47 }));
    p.add(Bone.Head, 'player', ball(0.14, [0, 1.64, -0.025], [1, 1.02, 1.06], 8, 6), { color: 0xc8c8c8 });
    p.add(Bone.Head, 'player', strip([[0, 1.7, -0.13], [0, 1.6, -0.25], [0.02, 1.42, -0.3]], [0.07, 0.05, 0.03], 0.03, [1, 0, 0]), { color: 0xa8a8a8 });
    p.add(Bone.Head, 'skin', box(0.14, 0.12, 0.03, [0, 1.6, 0.112]));
    horn(p, 0xd8c8a0);
    shortSword(p);
  },
};

export const EN_SUPPLY: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: EN.secondary, cloth2: 0x6b5a46, metal: 0xa7aeb5, wood: 0x7a5a38, leather: 0x4f3420, accent: EN.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Army waggoner: navy padded jack to the hips, belt, a kettle hat with a player colour band and an armband.
    const jack: Hull = { w0: 0.35, d0: 0.245, w1: 0.42, d1: 0.262, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(jack));
    for (const x of [-0.09, 0, 0.09]) p.add(Bone.Torso, 'cloth1', box(0.012, 0.38, 0.266, [x, 1.225, 0]), { color: 0x111a2e });
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.37, d0: 0.27, w1: 0.34, d1: 0.245, y0: 0.86, y1: 1.05 }));
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.035, 0.035));
    armband(p, 1);
    beard(p, 0.12, 0.06);
    p.add(Bone.Head, 'metal', dome(0.128, [0, 1.655, 0], [1, 0.9, 1], 8, 3));
    p.add(Bone.Head, 'metal', cyl(0.13, 0.26, 0.05, 12, [0, 1.655, 0]));
    p.add(Bone.Head, 'player', ring(0.129, 0.018, [0, 1.69, 0], undefined, undefined, 4, 12));
    goad(p, 0.9, 0x7a5a38);
  },
};

export const EN_MERCHANT: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2e4a3a, cloth2: 0xd9ccb0, metal: 0xc9a54a, wood: 0x5a3e26, leather: 0x6b3a22, accent: 0xc9a54a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth2', thigh: 'cloth1', shin: 'cloth1', foot: ['leather', { color: 0x2a2220 }] });
    // Merchant: long green houppelande with pale fur trim and big sleeves, a purse on a strap, a chaperon
    // hat in the player colour with its tail over the shoulder.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.016));
    gown(p, 'cloth1', 0.14, 0.12);
    p.add(Bone.Pelvis, 'cloth2', hull({ w0: 0.48, d0: 0.355, w1: 0.47, d1: 0.348, y0: 0.13, y1: 0.19 }));
    p.add(Bone.Torso, 'cloth2', hull({ w0: 0.4, d0: 0.26, w1: 0.24, d1: 0.2, y0: 1.36, y1: 1.46 }));
    robeSleeves(p, 'cloth1', {}, 0.17);
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.05));
    satchel(p, 'leather', { color: 0x6b3a22 });
    p.add(Bone.Head, 'player', ring(0.12, 0.05, [0, 1.71, -0.01], [4, 0, 0], undefined, 6, 12));
    p.add(Bone.Head, 'player', ball(0.1, [0, 1.75, -0.02], [1.1, 0.7, 1.1], 7, 4), { color: 0xc0c0c0 });
    p.add(Bone.Head, 'player', strip([[-0.1, 1.72, -0.06], [-0.18, 1.55, -0.1], [-0.2, 1.36, -0.08]], [0.09, 0.08, 0.07], 0.025, [0, 0, 1]), { color: 0xa0a0a0 });
    hair(p);
    beard(p, 0.12, 0.06);
    const top = staff(p, 1.6, 0.017);
    p.hold(Bone.ForearmR, 'accent', ball(0.032, top, [1, 1, 1], 6, 4), { shine: 0.8 });
  },
};

export const EN_CARAVAN: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x6b6a3a, cloth2: 0x5b4632, metal: 0x45464a, wood: 0x7a5a38, leather: 0x4f3420, accent: 0x4a3a2a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Carter: olive tunic to the hips, belt, a brimmed felt hat with a player colour band, player armband.
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.37, d0: 0.27, w1: 0.34, d1: 0.245, y0: 0.86, y1: 1.05 }));
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.035, 0.035));
    armband(p, 1);
    hair(p);
    beard(p, 0.12, 0.07);
    brimHat(p, 'accent', 0.12, 0.25, 0.13, 1.71);
    p.add(Bone.Head, 'player', cyl(0.122, 0.124, 0.035, 10, [0, 1.735, 0]));
    goad(p, 0.9, 0x7a5a38);
  },
};

export const EN_SCHOLAR: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x1e1c22, cloth2: LINEN, metal: 0xc9a54a, wood: 0x3a2a1a, leather: 0x6a2a24, accent: 0x6a4a2a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: ['leather', { color: 0x2a2220 }] });
    // Clerk of the schools: black gown to the ankles with wide sleeves, a round black cap, and the
    // academic hood draped on his back in the player colour; an ink horn at the belt.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.016));
    gown(p, 'cloth1', 0.1, 0.12);
    robeSleeves(p, 'cloth1', {}, 0.17);
    p.add(Bone.Torso, 'cloth2', box(0.12, 0.05, 0.02, [0, 1.42, 0.118]));
    p.add(Bone.Torso, 'player', hull({ w0: 0.44, d0: 0.3, w1: 0.22, d1: 0.19, y0: 1.3, y1: 1.46 }));
    p.add(Bone.Torso, 'player', strip([[0, 1.36, -0.15], [0, 1.1, -0.2], [0, 0.9, -0.2]], [0.22, 0.2, 0.08], 0.03, [1, 0, 0]), { color: 0xb0b0b0 });
    inkHorn(p, 0x4a3a2a);
    hair(p);
    p.add(Bone.Head, 'cloth1', dome(0.122, [0, 1.67, -0.012], [1, 0.75, 1.04], 8, 3));
    p.add(Bone.Head, 'cloth1', cone(0.03, 0.07, 5, [0, 1.79, -0.012]));
    book(p, 0x6a2a24, 0xc9a54a);
  },
};

export const EN_PRIEST: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x1e1b1d, cloth2: LINEN, metal: 0xc9a54a, wood: 0x5a3e26, leather: 0x2a2220, accent: 0xc9a54a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Priest: dark cassock to the ankles with a cord belt, a stole in the player colour hanging from the
    // neck, a tonsure, and a staff with a brass cross.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
    gown(p, 'cloth1', 0.08, 0.1);
    robeSleeves(p, 'cloth1', {}, 0.15);
    p.add(Bone.Pelvis, 'cloth2', band(PELVIS, 1.0, 0.025, 0.06), { color: shade(LINEN, 0.85) });
    for (const s of [1, -1]) {
      p.add(Bone.Torso, 'player', box(0.06, 0.44, 0.02, [0.07 * s, 1.22, 0.128], [0, 0, 4 * s]));
      p.add(Bone.Pelvis, 'player', box(0.06, 0.62, 0.02, [0.075 * s, 0.74, 0.168], [-5, 0, 0]));
      p.add(Bone.Pelvis, 'cloth2', box(0.064, 0.06, 0.022, [0.075 * s, 0.44, 0.188], [-5, 0, 0]), { color: 0xc9a54a, shine: 0.6 });
    }
    p.add(Bone.Torso, 'player', hull({ w0: 0.26, d0: 0.21, w1: 0.2, d1: 0.18, y0: 1.38, y1: 1.45 }, 0.01));
    // Tonsure: a ring of hair round a bare crown.
    p.add(Bone.Head, 'hair', ring(0.104, 0.035, [0, 1.66, -0.01], undefined, undefined, 4, 10));
    const top = staff(p, 1.62, 0.017);
    staffCross(p, top, 'accent', { shine: 0.8 });
  },
};
