// Rome, early Republic and Imperial foot (play-test round 8, docs/feedback8-notes.md "roman-sim
// contract"). Republic (age 1): Hastati with three tall black feathers on the Montefortino, a bronze
// pectoral and the oval scutum, a hasta; Principes the same with a horsehair tuft, a gladius and a
// pilum on the back; Velites in a wolf pelt with a round parma and javelins. Triarii (age 2): veterans
// in mail with a crest and a longer hasta. Imperial (age 2): Legionaries in lorica segmentata and the
// Imperial Gallic helmet, the curved rectangular scutum in the player colour with gold wings and
// thunderbolts, the gladius; Praetorians grander, in a gilded muscled cuirass, an Attic helmet with a
// tall crest, a scorpion on the scutum and a short cape; Sagittarii, Eastern auxiliary archers in a
// conical helmet and mail over a long tunic, with a composite recurve. Nation look: deep imperial red,
// gold and bone; bronze helmets and fittings. Shared gear is in romeGear.ts.

import { Bone } from '../rig';
import { addBody, band, PELVIS } from './body';
import { waistSash } from './m2Gear';
import { heldSpear, quiver } from './m4Gear';
import {
  atticHelmet,
  backPilum,
  BRONZE,
  cape,
  caligae,
  cingulum,
  conicalHelmet,
  focale,
  GILT,
  gladius,
  hamata,
  HAIR,
  heldJavelin,
  heldRecurve,
  HORSEHAIR_BLACK,
  HORSEHAIR_RED,
  imperialGallic,
  IRON,
  javelin,
  LEATHER,
  MADDER,
  montefortino,
  muscleCuirass,
  ovalScutum,
  parma,
  pectoral,
  RO,
  scabbard,
  scutum,
  scutumScorpion,
  scutumWings,
  segmentata,
  SKIN,
  tunic,
  wolfPelt,
  WOOL,
} from './romeGear';
import { box, sheet, unit } from './shapes';
import type { Parts, VisualDef } from './types';

export type RomeFootId = 'ro_hastatus' | 'ro_triarius' | 'ro_princeps' | 'ro_legionary' | 'ro_veles' | 'ro_sagittarius' | 'ro_praetorian';

/** Bare legs and arms in a tunic: the body under the dress helpers (the torso in the tunic colour). */
function tunicBody(p: Parts): void {
  addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
}

/** One bronze greave on the left shin (the Republican front ranks). */
function greave(p: Parts): void {
  p.add(Bone.ShinL, 'metal', sheet(0.064, 0.053, 0.3, 7, -105, 210, [0.1, 0.3, 0.004]), { color: BRONZE, shine: 0.9, double: true });
}

/** Short dark hair showing under the helmet rim at the nape. */
function nape(p: Parts): void {
  p.add(Bone.Head, 'hair', box(0.17, 0.07, 0.05, [0, 1.6, -0.088]));
}

const republic = { skin: SKIN, hair: HAIR, cloth1: MADDER, cloth2: WOOL, metal: BRONZE, wood: 0x6a4a2c, leather: LEATHER, accent: RO.secondary };
const imperial = { ...republic, metal: IRON };

// ---------------------------------------------------------------- Republic

export const HASTATUS: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: republic,
  build(p) {
    tunicBody(p);
    // Young citizen of the first line: a madder tunic, a bronze pectoral square on straps, a plain belt,
    // one greave, caligae; the Montefortino with three tall black feathers.
    const skirt = tunic(p);
    pectoral(p);
    cingulum(p, skirt, { strips: 0 });
    greave(p);
    caligae(p);
    nape(p);
    montefortino(p, { plume: 'feathers', plumeColor: ['hair', { color: HORSEHAIR_BLACK }] });
    // The oval scutum in the player colour, a hasta about 2.2 m.
    ovalScutum(p);
    heldSpear(p, { len: 2.2, r: 0.019, head: 0.26, width: 0.055, headColor: 0xa9b0b7, butt: BRONZE });
  },
};

export const TRIARIUS: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { ...republic, cloth1: 0x7a2620 },
  build(p) {
    tunicBody(p);
    // Veteran of the third line: mail with the doubled shoulder cape over the tunic, a greave, a
    // Montefortino with a tall red horsehair crest, the oval scutum and a longer hasta.
    const skirt = tunic(p, { sleeves: false });
    hamata(p);
    cingulum(p, { ...PELVIS, w0: 0.39, d0: 0.295, w1: 0.355, d1: 0.26, y0: 0.84, y1: 1.045 }, { strips: 0 });
    greave(p);
    caligae(p);
    nape(p);
    montefortino(p, { plume: 'crest', plumeColor: ['cloth1', { color: HORSEHAIR_RED }] });
    p.add(Bone.Pelvis, 'cloth1', band(skirt, 0.6, 0.03), { color: 0x5a1a16 });
    ovalScutum(p);
    heldSpear(p, { len: 2.6, r: 0.02, head: 0.3, width: 0.058, headColor: 0xa9b0b7, butt: BRONZE });
  },
};

export const PRINCEPS: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: republic,
  build(p) {
    tunicBody(p);
    // Man of the second line: the pectoral, a Montefortino with a black horsehair tuft, a pilum on the
    // back for the first volley, the oval scutum and the gladius.
    const skirt = tunic(p);
    pectoral(p);
    cingulum(p, skirt, { strips: 0 });
    greave(p);
    caligae(p);
    nape(p);
    montefortino(p, { plume: 'tuft' });
    backPilum(p, { len: 1.9 });
    ovalScutum(p);
    gladius(p);
  },
};

export const VELES: VisualDef = {
  weapon: 'throw',
  shield: true,
  palette: { ...republic, cloth1: WOOL, cloth2: MADDER },
  build(p) {
    tunicBody(p);
    // Youngest and poorest: an off-white tunic, no armour, a plain bronze cap under a wolf pelt.
    const skirt = tunic(p, { cloth: 'cloth1', trim: 'cloth2' });
    cingulum(p, skirt, { strips: 0 });
    caligae(p);
    montefortino(p, { cheeks: false, knob: false });
    wolfPelt(p);
    // A round parma in the player colour with two spare javelins behind it, a javelin in the throwing hand.
    parma(p);
    const gl = p.gripL;
    for (const x of [-0.03, 0.02]) javelin(p, Bone.ForearmL, [gl[0] + x, gl[1] - 0.42, gl[2] - 0.03], unit(0.04 + x, 1, -0.12), { held: true, len: 1.2 });
    heldJavelin(p);
  },
};

// ---------------------------------------------------------------- Imperial

export const LEGIONARY: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: imperial,
  build(p) {
    tunicBody(p);
    // The legion: lorica segmentata over a madder tunic, the cingulum with its studded apron, caligae,
    // a wool focale, the Imperial Gallic helmet with a crest knob only (the rank and file).
    const skirt = tunic(p, { hem: 0.6 });
    segmentata(p);
    cingulum(p, skirt);
    caligae(p);
    focale(p);
    imperialGallic(p);
    // The curved rectangular scutum in the player colour with gold wings and thunderbolts, the gladius,
    // its empty scabbard at the right hip.
    const f = scutum(p);
    scutumWings(p, f);
    gladius(p);
    scabbard(p, -1);
  },
};

export const PRAETORIAN: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { ...imperial, metal: BRONZE, accent: GILT },
  build(p) {
    tunicBody(p);
    // The Guard: a gilded muscled cuirass with bone white pteruges, an Attic helmet with a tall crest in
    // the player colour, a short cape in the player colour over the shoulders.
    const skirt = tunic(p, { hem: 0.6 });
    muscleCuirass(p, { metal: ['metal', { color: 0xb88a42, shine: 0.95 }] });
    cingulum(p, skirt, { metal: ['accent', { shine: 0.9 }] });
    caligae(p);
    atticHelmet(p);
    cape(p, { bottom: 0.9 });
    // The scutum with the Guard's scorpion over the boss, wings beside it and a gold border; the gladius.
    const f = scutum(p, { boss: ['accent', { shine: 0.95 }] });
    scutumWings(p, f, { bolts: 0 });
    scutumScorpion(p, f);
    gladius(p, { hilt: ['accent', {}] });
    scabbard(p, -1, ['leather', { color: 0x3a2618 }], ['accent', { shine: 0.9 }]);
  },
};

export const SAGITTARIUS: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { ...imperial, cloth1: 0xcfc2a6, cloth2: 0x6a5a44, leather: 0x6b4226 },
  build(p) {
    tunicBody(p);
    // Eastern auxiliary archer: a long tunic to the shins in the player colour, mail to the hips, a
    // conical iron helmet with a mail curtain, a belt; a quiver on the back and the composite recurve.
    const skirt = tunic(p, { cloth: 'player', hem: 0.36, sleeves: false });
    hamata(p, { doubling: false });
    cingulum(p, { ...skirt, w1: 0.355, d1: 0.26 }, { strips: 0, y: 0.98 });
    waistSash(p, 1.03, 0.37, 0.28, 0.05, 0.22);
    caligae(p);
    conicalHelmet(p);
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.262, [0, 1.23, 0], [0, 0, 36]));
    quiver(p, Bone.Torso, [0.1, 0.98, -0.17], [-0.06, 1.46, -0.2], 0.05, 'leather', {}, 5, ['accent', { color: BRONZE, shine: 0.7 }]);
    heldRecurve(p);
  },
};

export const ROME_FOOT: Record<RomeFootId, VisualDef> = {
  ro_hastatus: HASTATUS,
  ro_triarius: TRIARIUS,
  ro_princeps: PRINCEPS,
  ro_legionary: LEGIONARY,
  ro_veles: VELES,
  ro_sagittarius: SAGITTARIUS,
  ro_praetorian: PRAETORIAN,
};
