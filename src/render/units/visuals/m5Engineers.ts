// Engineers (docs/GDD.md sections 3 and 10.4, TECH 24.4 and 24.7): the squads that dig in fast, repair
// field works and disarm traps. Weapon family 'tool': like citizens they carry a spade (Hoe group), an
// axe, a pick and a mallet as swappable items, and the work clips dig, chop, pick and hammer with
// whichever one is in hand. Japan: Kanahori miners in short indigo coats with a lit lamp and a coil of
// rope. Egypt: engineers in a knee-length tunic and a linen headcloth with a fascine bundle on the back.
// England: sappers in buff leather jerkins and leather caps carrying a gabion basket. The player colour
// is on the sash, armband and headband or cap band.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { axe, beard, hair, headWrap, mallet, pick, shade } from './civilGear';
import { armband, chestSash, waistSash } from './m2Gear';
import { headband } from './m4Japan';
import { fascine, gabionBasket, minerLamp, ropeCoil, spade } from './m5Gear';
import { ball, box, cyl, dome, ring } from './shapes';
import type { Parts, VisualDef } from './types';

const EG = NATIONS.egypt;

/** The three swappable work tools every engineer carries besides his digging tool. */
function workTools(p: Parts, wood: number, malletHead: number): void {
  axe(p, wood);
  pick(p, wood);
  mallet(p, wood, malletHead);
}

// ---------------------------------------------------------------- Japan

const COTTON = 0xd9cfb6;
const ROPE = 0xb7a27a;

export const JP_ENGINEER: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: 0xdcb089, hair: 0x17130f, cloth1: 0x34405a, cloth2: COTTON, metal: 0x45464a, wood: 0x8a6a44, leather: 0x9a8456, accent: 0x5a3a24 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['cloth2', { color: 0x2e2a2a }], thigh: ['cloth2', { color: 0x2e2a2a }], shin: 'cloth2', foot: 'leather' });
    // Short indigo coat (hanten) to mid thigh with a pale collar, tekko hand guards, dark momohiki,
    // white kyahan leggings and straw sandals.
    const coat: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.76, y1: 1.05 };
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.01));
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    p.add(Bone.Pelvis, 'cloth1', band(coat, 0.775, 0.03), { color: 0x232b3e });
    p.add(Bone.Torso, 'cloth2', box(0.05, 0.3, 0.02, [0.03, 1.3, 0.12], [0, 0, -30]));
    p.add(Bone.Torso, 'cloth2', box(0.05, 0.22, 0.02, [-0.04, 1.33, 0.116], [0, 0, 30]));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'cloth2', cyl(0.064, 0.052, 0.24, 6, [0.1 * s, 0.28, 0]), { color: shade(COTTON, 1.05) });
    // Player colour: the obi, an armband and the tenugui tied round the brow.
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.075, 0.042));
    armband(p, 1);
    hair(p);
    headband(p, 'player', undefined, 1.64);
    // Miner's kit: a rope over the shoulder and coiled at the right hip, the lamp at the left.
    p.add(Bone.Torso, 'leather', box(0.035, 0.64, 0.26, [0, 1.23, 0], [0, 0, 34]), { color: ROPE });
    ropeCoil(p, ROPE);
    minerLamp(p, [0.24, 0.8, 0.13]);
    spade(p, 'sukii', 0x8a6a44);
    workTools(p, 0x8a6a44, 0x9a7448);
  },
};

// ---------------------------------------------------------------- Egypt

export const EG_ENGINEER: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: 0xb3825a, hair: 0x1d1712, cloth1: 0xc8b48a, cloth2: 0xf0ece0, metal: 0x45464a, wood: 0x7a5a38, leather: 0x7a4a26, accent: EG.secondary },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Sand-coloured tunic to the knee over white trousers, a leather apron, the sleeves rolled up.
    const tunic: Hull = { w0: 0.41, d0: 0.3, w1: 0.34, d1: 0.24, y0: 0.6, y1: 1.05 };
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.01));
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'cloth1', band(tunic, 0.62, 0.03), { color: 0x9a845c });
    p.add(Bone.Pelvis, 'leather', box(0.25, 0.4, 0.022, [0, 0.8, 0.172], [-7, 0, 0]));
    // Player colour: the sash with its hanging ends, an armband and the cord round the headcloth.
    waistSash(p, 1.0, 0.36, 0.27, 0.085, 0.26);
    armband(p, -1);
    headWrap(p, 'cloth2');
    p.add(Bone.Head, 'player', ring(0.122, 0.016, [0, 1.69, -0.01], [4, 0, 0], undefined, 3, 10));
    beard(p, 0.12, 0.07);
    // A fascine bundle across the back on a strap from the left shoulder.
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.26, [0, 1.23, 0], [0, 0, -34]));
    fascine(p, 0x8a7448, 0x5a4428);
    spade(p, 'shovel', 0x7a5a38);
    workTools(p, 0x7a5a38, 0x8a6a46);
  },
};

// ---------------------------------------------------------------- England

const BUFF = 0xa8824e;

export const EN_ENGINEER: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: 0xe7bd9d, hair: 0x6b4628, cloth1: 0xd8ccb0, cloth2: 0x5a4632, metal: 0x45464a, wood: 0x8a6a44, leather: BUFF, accent: 0x3a2618 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: ['cloth2', { color: 0x6e6a60 }], foot: ['leather', { color: 0x3a2618 }] });
    // Buff leather jerkin over a linen shirt, its skirts to the hip, a belt with a pouch, brown
    // breeches, grey hose and ankle boots.
    const skirt: Hull = { w0: 0.38, d0: 0.28, w1: 0.34, d1: 0.24, y0: 0.86, y1: 1.05 };
    p.add(Bone.Torso, 'leather', hull(TORSO, 0.012));
    p.add(Bone.Pelvis, 'leather', hull(skirt));
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.04, 0.048));
    p.add(Bone.Pelvis, 'accent', box(0.07, 0.11, 0.12, [0.215, 0.93, 0.05], [0, 0, 6]), { color: 0x5a3a22 });
    // Player colour: a sash over the right shoulder and the cap band.
    chestSash(p, -1, 0.075, 0.27);
    // Round leather cap with a turned-up brim, the hair showing at the back.
    p.add(Bone.Head, 'hair', ball(0.116, [0, 1.6, -0.03], [1, 0.9, 1], 7, 5));
    p.add(Bone.Head, 'leather', dome(0.126, [0, 1.655, -0.008], [1, 0.95, 1.04], 9, 3), { color: 0x5a3a22 });
    p.add(Bone.Head, 'leather', ring(0.128, 0.026, [0, 1.66, -0.008], undefined, [1, 1, 1.04], 4, 12), { color: 0x4a2e1a });
    p.add(Bone.Head, 'player', ring(0.125, 0.014, [0, 1.69, -0.008], undefined, [1, 1, 1.04], 3, 12));
    gabionBasket(p, 0xa08454, 'accent');
    spade(p, 'spade', 0x8a6a44);
    workTools(p, 0x8a6a44, 0x9a7448);
  },
};
