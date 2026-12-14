// Egypt civil units (docs/GDD.md sections 3 and 5.8): Fellah (citizen), Desert Guide (scout), Supply
// Caravan driver, Merchant, Caravan driver, Scholar and Priest of Amun. White linen with gold and
// lapis; the player colour shows on belts, armbands, sashes and turban bands.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { beard, book, broadCollar, gown, goad, headWrap, leopardSkin, robeSleeves, satchel, shade, staff, toolSet } from './civilGear';
import { ridingSkirt } from './m2Cavalry';
import { armband, chestSash } from './m2Gear';
import { along, ball, box, cyl, ring, rod, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const EG = NATIONS.egypt;
const SKIN = 0xb3825a;
const HAIR = 0x1d1712;
const LINEN = 0xf4f1e8;
const SAND = 0xd9c7a0;

/** Big wound turban: a crown of white linen in two rolls. */
function turban(p: Parts, color: number, big = 1): void {
  p.add(Bone.Head, 'cloth1', ball(0.14 * big, [0, 1.69, -0.01], [1.06, 0.72, 1.1], 8, 5), { color });
  p.add(Bone.Head, 'cloth1', ring(0.12 * big, 0.05 * big, [0, 1.655, -0.005], undefined, undefined, 5, 10), { color });
}

/** Scimitar in the right fist along the sword carry axis: gold guard, a curved blade. */
function scimitar(p: Parts): void {
  const g = p.gripR;
  const d = unit(-0.05, 0.85, 0.52);
  const back = unit(0, -0.52, 0.85);
  p.hold(Bone.ForearmR, 'leather', rod(along(g, d, -0.12), along(g, d, 0.07), 0.016, 5), { color: 0x3a2214 });
  p.hold(Bone.ForearmR, 'accent', strip([along(g, d, 0.065), along(g, d, 0.09)], [0.15, 0.15], 0.026, [1, 0, 0]), { color: EG.primary, shine: 0.8 });
  const b0 = along(g, d, 0.09);
  const at = (t: number, s: number): V3 => {
    const a = along(b0, d, t);
    return [a[0] + back[0] * s, a[1] + back[1] * s, a[2] + back[2] * s];
  };
  p.hold(Bone.ForearmR, 'metal', strip([at(0, 0), at(0.25, 0.015), at(0.48, 0.05), at(0.64, 0.11)], [0.04, 0.042, 0.04, 0], 0.01, [1, 0, 0]), { shine: 1 });
}

export const EG_CITIZEN: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: SAND, metal: 0x45464a, wood: 0x9a7448, leather: 0x7a5232, accent: EG.secondary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'leather' });
    // Fellah at work: bare chest, white linen kilt to the knee with a front panel, a player colour belt.
    const kilt: Hull = { w0: 0.42, d0: 0.3, w1: 0.33, d1: 0.225, y0: 0.6, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(kilt));
    p.add(Bone.Pelvis, 'cloth1', box(0.14, 0.34, 0.03, [0, 0.79, 0.15], [-8, 0, 0]), { color: shade(LINEN, 0.92) });
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.07, 0.035));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.2, 0.02, [0.12, 0.88, 0.14], [8, 0, 6]), { color: 0xd6d6d6 });
    armband(p, 1, 1.26, 0.062);
    // Headcloth of undyed linen, tied behind.
    headWrap(p, 'cloth2');
    toolSet(p, 0x9a7448, 0xb08a58);
  },
};

export const EG_SCOUT: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: SAND, cloth2: 0x6a5a48, metal: 0xc2c8cf, wood: 0x4a2a16, leather: 0x6b4226, accent: EG.secondary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Desert guide: a flowing sand robe split for the saddle, a dark over-cloak, a player sash and armbands.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
    ridingSkirt(p, 1.03, 0.66, 0.42, 0.3, 'cloth1');
    p.add(Bone.Torso, 'cloth2', box(0.47, 0.06, 0.28, [0, 1.425, -0.02]));
    p.add(Bone.Torso, 'cloth2', strip([[0, 1.43, -0.14], [0, 0.82, -0.2]], [0.44, 0.5], 0.03, [1, 0, 0]));
    chestSash(p, -1, 0.07, 0.268);
    armband(p, 1);
    // Headcloth over the head and shoulders with a dark cord ring, the veil across the face.
    p.add(Bone.Head, 'cloth1', ball(0.138, [0, 1.65, -0.02], [1.05, 1, 1.08], 8, 6), { color: LINEN });
    p.add(Bone.Head, 'cloth1', strip([[0, 1.62, -0.1], [0, 1.4, -0.17]], [0.28, 0.36], 0.03, [1, 0, 0]), { color: LINEN });
    p.add(Bone.Head, 'player', ring(0.13, 0.022, [0, 1.72, -0.02], [4, 0, 0], undefined, 4, 10));
    p.add(Bone.Head, 'cloth2', box(0.2, 0.09, 0.07, [0, 1.535, 0.08]), { color: 0x2c3a5a });
    scimitar(p);
  },
};

export const EG_SUPPLY: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: EG.secondary, cloth2: LINEN, metal: 0x8a8c90, wood: 0x6a4a2a, leather: 0x8a6a3a, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth2', pelvis: 'cloth2', sleeve: 'cloth2', cuff: 'cloth2', thigh: 'cloth2', shin: 'skin', foot: 'leather' });
    // Army carter: lapis vest over a white shirt, gold belt, short white trousers; a turban with a player band.
    p.add(Bone.Torso, 'cloth1', hull({ w0: 0.33, d0: 0.235, w1: 0.395, d1: 0.25, y0: 1.04, y1: 1.42 }));
    p.add(Bone.Torso, 'cloth2', box(0.1, 0.36, 0.02, [0, 1.23, 0.122]));
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.065, 0.025), { shine: 0.6 });
    armband(p, 1);
    turban(p, LINEN, 0.95);
    p.add(Bone.Head, 'player', ring(0.125, 0.02, [0, 1.7, -0.005], undefined, undefined, 4, 10));
    beard(p, 0.12, 0.07);
    goad(p, 0.85, 0x6a4a2a);
  },
};

export const EG_MERCHANT: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x7a2e24, cloth2: LINEN, metal: 0xc9a032, wood: 0x5a3a22, leather: 0x8a5a2e, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth2', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Long madder-red robe with gold trim, a player colour sash, a leather satchel and a big turban.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
    gown(p, 'cloth1', 0.12, 0.12);
    p.add(Bone.Pelvis, 'accent', hull({ w0: 0.47, d0: 0.35, w1: 0.462, d1: 0.344, y0: 0.13, y1: 0.18 }), { shine: 0.6 });
    p.add(Bone.Torso, 'accent', box(0.06, 0.4, 0.02, [0, 1.23, 0.124]), { shine: 0.6 });
    robeSleeves(p, 'cloth1', {}, 0.15);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.085, 0.05));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.3, 0.02, [-0.1, 0.84, 0.175], [8, 0, -6]), { color: 0xd8d8d8 });
    satchel(p, 'leather');
    turban(p, LINEN, 1.08);
    p.add(Bone.Head, 'accent', ball(0.03, [0, 1.71, 0.135], [1, 1.2, 0.6], 6, 4), { shine: 0.8 });
    beard(p, 0.14, 0.1);
    const top = staff(p, 1.62, 0.017);
    p.hold(Bone.ForearmR, 'accent', ball(0.035, top, [1, 1.3, 1], 6, 4), { shine: 0.8 });
  },
};

export const EG_CARAVAN: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: SAND, cloth2: LINEN, metal: 0x8a8c90, wood: 0x6a4a2a, leather: 0x7a5232, accent: 0x2a2420 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'skin', foot: 'leather' });
    // Caravaneer: sand shirt and wrap, headcloth with a dark cord and a player colour band, player armband.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.012));
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.36, d0: 0.26, w1: 0.33, d1: 0.235, y0: 0.85, y1: 1.05 }));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.04));
    armband(p, 1);
    p.add(Bone.Head, 'cloth2', ball(0.136, [0, 1.65, -0.02], [1.04, 1, 1.06], 8, 6));
    p.add(Bone.Head, 'cloth2', strip([[0, 1.62, -0.1], [0, 1.42, -0.16]], [0.26, 0.32], 0.03, [1, 0, 0]));
    p.add(Bone.Head, 'accent', ring(0.128, 0.02, [0, 1.715, -0.02], [4, 0, 0], undefined, 4, 10));
    p.add(Bone.Head, 'player', ring(0.131, 0.016, [0, 1.69, -0.02], [4, 0, 0], undefined, 4, 10));
    beard(p, 0.12, 0.07);
    goad(p, 0.85, 0x6a4a2a);
  },
};

export const EG_SCHOLAR: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: EG.secondary, metal: 0xc9a032, wood: 0x5a3a22, leather: 0x2a4a6a, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Learned man: long white robe under an open lapis mantle, a player colour stole, a great turban with a tail.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.012));
    gown(p, 'cloth1', 0.1, 0.1);
    p.add(Bone.Torso, 'cloth2', hull({ ...TORSO, w0: TORSO.w0 + 0.02, d0: TORSO.d0 + 0.02 }, 0.022));
    p.add(Bone.Torso, 'cloth1', box(0.12, 0.42, 0.02, [0, 1.22, 0.132]));
    p.add(Bone.Pelvis, 'cloth2', hull({ w0: 0.46, d0: 0.34, w1: 0.37, d1: 0.27, y0: 0.2, y1: 1.05 }));
    p.add(Bone.Pelvis, 'cloth1', box(0.16, 0.86, 0.02, [0, 0.62, 0.18], [-5, 0, 0]));
    robeSleeves(p, 'cloth2', {}, 0.16);
    for (const x of [0.075, -0.075]) p.add(Bone.Torso, 'player', box(0.045, 0.42, 0.02, [x, 1.22, 0.134]));
    p.add(Bone.Pelvis, 'player', box(0.045, 0.3, 0.02, [0.075, 0.88, 0.175], [-5, 0, 0]));
    p.add(Bone.Pelvis, 'player', box(0.045, 0.3, 0.02, [-0.075, 0.88, 0.175], [-5, 0, 0]));
    turban(p, LINEN, 1.15);
    p.add(Bone.Head, 'cloth1', strip([[0.06, 1.66, -0.12], [0.08, 1.45, -0.17]], [0.1, 0.08], 0.02, [1, 0, 0]), { color: LINEN });
    beard(p, 0.14, 0.12);
    book(p, 0x2a4a6a, 0xc9a032);
  },
};

export const EG_PRIEST: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: LINEN, cloth2: shade(LINEN, 0.9), metal: 0xc9a032, wood: 0x3a2414, leather: 0x7a5232, accent: EG.primary },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'cloth1', shin: 'skin', foot: 'leather' });
    // Priest of Amun: shaved head, long pleated linen kilt, leopard skin, broad collar and a gold-headed staff.
    gown(p, 'cloth1', 0.22, 0.12);
    p.add(Bone.Pelvis, 'cloth2', box(0.16, 0.7, 0.03, [0, 0.62, 0.17], [-6, 0, 0]));
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.08, 0.05));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.36, 0.02, [0.0, 0.8, 0.185], [-6, 0, 0]), { color: 0xd8d8d8 });
    armband(p, 1, 1.24, 0.062);
    armband(p, -1, 1.24, 0.062);
    leopardSkin(p);
    broadCollar(p, EG.primary, EG.secondary);
    // Shaved head: no hair, no headcloth.
    const top = staff(p, 1.82, 0.016, { color: 0x3a2414 });
    p.hold(Bone.ForearmR, 'accent', cyl(0.03, 0.022, 0.1, 6, [top[0], top[1] + 0.04, top[2]]), { shine: 0.9 });
    p.hold(Bone.ForearmR, 'accent', ball(0.045, [top[0], top[1] + 0.11, top[2]], [1, 0.8, 1.3], 6, 4), { shine: 0.9 });
  },
};
