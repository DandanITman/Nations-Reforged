// Rome's mounted men (play-test round 8, docs/feedback8-notes.md "roman-sim contract"): the Equites
// (the only Roman cavalry, light horse with a spear and a small round parma), the Legatus (the general,
// a muscled bronze cuirass, a cloak and the vexillum with a gold eagle on his back) and Julius Caesar
// (the hero, grander than the general: a gilded cuirass, a laurel wreath, no standard). Skirts and
// pteruges that would cut into the saddle hang from the thighs (as ridingSkirt). The horses and their
// four-horned saddles come from the mount code (mount/horseTack.ts). The cape, the focale, the parma,
// the Attic helmet and the gladius are the shared Roman gear (romeGear.ts); the riders' own pieces are
// here: the Imperial cavalry helmet, a muscled cuirass and pteruges split for the saddle, the vexillum.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { hair } from './civilGear';
import { ridingSkirt } from './m2Cavalry';
import { heldSpear, scabbard, STEEL } from './m4Gear';
import { backPole } from './m5Gear';
import { longCape } from './r4Heroes';
import { atticHelmet, BRONZE, cape, focale, gladius, HAIR, HORSEHAIR_RED, parma, SKIN } from './romeGear';
import { ball, box, cyl, disc, dome, ring, rod, sheet, slab, strip } from './shapes';
import type { PartOptions, Parts, Slot, VisualDef } from './types';

const RO = NATIONS.rome;
const T = Bone.Torso;
const H = Bone.Head;
const P = Bone.Pelvis;

/** Roman skin, dark hair and bronze (romeGear.ts), the gold and bone of the nation. */
export const RO_SKIN = SKIN;
export const RO_HAIR = HAIR;
export const RO_BRONZE = BRONZE;
export const RO_GOLD = RO.secondary;
export const RO_BONE = RO.accent;

// ---------------------------------------------------------------- armour

/**
 * Pteruges: rows of linen strips hanging from the cuirass, three in front and three behind on the
 * pelvis, two on each thigh (split for the saddle), with a fringe band at their foot.
 */
function pteruges(p: Parts, slot: Slot, opts: PartOptions, fringe: readonly [Slot, PartOptions], top: number, bottom: number): void {
  const h = top - bottom;
  const y = (top + bottom) / 2;
  const lean = Math.tan((8 * Math.PI) / 180);
  for (const z of [1, -1]) {
    for (const x of [-0.092, 0, 0.092]) p.add(P, slot, box(0.084, h, 0.022, [x, y, 0.165 * z], [-8 * z, 0, 0]), opts);
    p.add(P, fringe[0], box(0.28, 0.035, 0.03, [0, bottom + 0.02, (0.165 + (y - bottom - 0.02) * lean + 0.004) * z], [-8 * z, 0, 0]), fringe[1]);
  }
  for (const s of [1, -1]) {
    const bone = s > 0 ? Bone.ThighL : Bone.ThighR;
    for (const z of [0.06, -0.06]) p.add(bone, slot, box(0.022, h, 0.1, [0.222 * s, y, z], [0, 0, -8 * s]), opts);
    p.add(bone, fringe[0], box(0.03, 0.035, 0.22, [(0.222 + (y - bottom - 0.02) * lean + 0.004) * s, bottom + 0.02, 0], [0, 0, -8 * s]), fringe[1]);
  }
}

/** Shoulder pteruges: a short skirt of strips round each upper arm under the cuirass. */
function shoulderStrips(p: Parts, slot: Slot, opts: PartOptions): void {
  for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, slot, cyl(0.07, 0.078, 0.12, 6, [0.218 * s, 1.3, 0]), opts);
}

/**
 * Muscled cuirass (thorax statos): the hull with the chest and belly modelled on it, the shoulder
 * straps and a trimmed lower edge. `metal` is the plate, `trim` the edging.
 */
function muscleCuirass(p: Parts, metal: readonly [Slot, PartOptions], trim: readonly [Slot, PartOptions]): Hull {
  const plate: Hull = { w0: 0.31, d0: 0.225, w1: 0.4, d1: 0.25, y0: 1.03, y1: 1.43 };
  p.add(T, metal[0], hull(plate), metal[1]);
  for (const s of [1, -1]) p.add(T, metal[0], ball(0.092, [0.078 * s, 1.315, 0.1], [1, 0.68, 0.5], 6, 4), metal[1]);
  p.add(T, metal[0], ball(0.1, [0, 1.15, 0.09], [1, 1.05, 0.42], 6, 4), metal[1]);
  p.add(T, trim[0], band(plate, 1.045, 0.03, 0.01), trim[1]);
  for (const s of [1, -1]) p.add(T, metal[0], box(0.07, 0.025, 0.23, [0.12 * s, 1.44, 0]), metal[1]);
  return plate;
}

// ---------------------------------------------------------------- helmets

/**
 * Imperial cavalry helmet (Weiler and Niederbieber types): a deep bronze bowl with a brow ridge, big
 * cheek guards, a short flared neck guard and a knob on top carrying a small plume.
 */
function cavalryHelmet(p: Parts, plume: readonly [Slot, PartOptions]): void {
  const bronze = { shine: 0.85 };
  p.add(H, 'accent', dome(0.132, [0, 1.655, -0.004], [1, 1.04, 1.06], 10, 4), bronze);
  p.add(H, 'accent', cyl(0.134, 0.134, 0.07, 10, [0, 1.625, -0.004]), bronze);
  p.add(H, 'accent', sheet(0.14, 0.14, 0.022, 10, -60, 120, [0, 1.672, 0]), { color: 0xc8954e, shine: 0.9, double: true });
  p.add(H, 'accent', sheet(0.138, 0.17, 0.07, 8, 125, 110, [0, 1.565, -0.004]), { ...bronze, double: true });
  for (const s of [1, -1]) p.add(H, 'accent', box(0.018, 0.15, 0.1, [0.122 * s, 1.545, 0.045], [0, 0, -7 * s]), bronze);
  p.add(H, 'accent', cyl(0.016, 0.022, 0.05, 6, [0, 1.81, -0.01]), bronze);
  p.add(H, plume[0], strip([[0, 1.83, 0.0], [0, 1.9, -0.06], [0, 1.92, -0.17], [0, 1.86, -0.25]], [0.04, 0.08, 0.07, 0.02], 0.04, [1, 0, 0]), plume[1]);
}

// ---------------------------------------------------------------- standard

/**
 * Vexillum with the aquila: a pole on the back, a cross bar near its top with a square cloth in the
 * player colour and a gold fringe hanging from it, and a gold eagle with spread wings on top.
 */
function aquilaVexillum(p: Parts, back: number): void {
  const top = backPole(p, { back, top: 2.86, r: 0.015, holder: ['leather', {}] });
  const gold = { color: RO_GOLD, shine: 0.9 };
  const z = top[2];
  const bar = top[1] - 0.16;
  p.add(T, 'wood', rod([-0.3, bar, z], [0.3, bar, z], 0.011, 4));
  for (const s of [1, -1]) p.add(T, 'accent', ball(0.022, [0.31 * s, bar, z], [1, 1, 1], 5, 3), gold);
  p.add(T, 'player', box(0.54, 0.5, 0.014, [0, bar - 0.27, z]));
  p.add(T, 'accent', box(0.54, 0.045, 0.02, [0, bar - 0.54, z]), gold);
  p.add(T, 'accent', box(0.4, 0.06, 0.022, [0, bar - 0.12, z]), gold);
  // The eagle: a plinth, the body and head, the wings spread up and out.
  p.add(T, 'accent', box(0.08, 0.05, 0.06, [0, top[1] + 0.03, z]), gold);
  p.add(T, 'accent', ball(0.045, [0, top[1] + 0.1, z + 0.005], [0.75, 1, 1.1], 6, 4), gold);
  p.add(T, 'accent', ball(0.024, [0, top[1] + 0.155, z + 0.035], [1, 1, 1.2], 5, 3), gold);
  const wings: [number, number][] = [
    [0, -0.02],
    [0.07, 0.02],
    [0.17, 0.12],
    [0.2, 0.24],
    [0.13, 0.17],
    [0.04, 0.09],
    [-0.04, 0.09],
    [-0.13, 0.17],
    [-0.2, 0.24],
    [-0.17, 0.12],
    [-0.07, 0.02],
  ];
  p.add(T, 'accent', slab(wings, 0.016, [0, top[1] + 0.07, z - 0.01]), gold);
}

// ---------------------------------------------------------------- Equites

export const RO_EQUES: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: RO_BONE, cloth2: 0x5a4030, metal: 0x8d949b, wood: 0x7a5a38, leather: 0x5a3420, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'metal', pelvis: 'cloth1', sleeve: ['metal', { shine: 0.5 }], cuff: 'skin', thigh: 'cloth2', shin: 'skin', foot: 'leather' });
    const mail = { shine: 0.5 };
    // Lorica hamata: a mail shirt split for the saddle over a pale tunic, a doubled mail cape on the
    // shoulders, a leather belt; knee breeches and laced boots.
    const shirt: Hull = { w0: 0.34, d0: 0.24, w1: 0.41, d1: 0.255, y0: 1.02, y1: 1.43 };
    p.add(T, 'metal', hull(shirt), mail);
    p.add(T, 'metal', hull({ w0: 0.45, d0: 0.3, w1: 0.22, d1: 0.19, y0: 1.3, y1: 1.47 }), { color: 0x7d848b, shine: 0.55 });
    ridingSkirt(p, 1.03, 0.83, 0.43, 0.3, 'metal', mail);
    ridingSkirt(p, 0.87, 0.75, 0.41, 0.29, 'cloth1');
    p.add(P, 'leather', band(PELVIS, 1.0, 0.045, 0.04));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'leather', cyl(0.064, 0.056, 0.18, 6, [0.1 * s, 0.12, 0.005]));
    // Player colour: the plume, a short cloak and the parma's face.
    cavalryHelmet(p, ['player', {}]);
    cape(p, { cloth: ['player', { color: 0xd0d0d0 }], bottom: 1.0, brooch: ['accent', { shine: 0.9 }] });
    focale(p, ['cloth1', {}]);
    // Parma equestris: a small round shield, the player colour face, a bronze rim and boss.
    parma(p, { r: 0.28, drop: 0.05, rim: ['accent', { shine: 0.8 }], boss: ['accent', { shine: 0.9 }] });
    // Hasta: a light cavalry spear, the spatha in its scabbard at the left hip.
    heldSpear(p, { len: 2.6, below: 0.5, r: 0.017, head: 0.26, width: 0.05, headColor: STEEL });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.62, -0.52], 0.022, ['leather', {}], ['cloth1', {}], 0.1);
  },
};

// ---------------------------------------------------------------- Legatus

export const RO_GENERAL: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0x8a1e1a, cloth2: 0xeee4cc, metal: 0xb38246, wood: 0x5a3a22, leather: 0x4a2418, accent: RO_GOLD },
  build(p) {
    addBody(p, { torso: 'metal', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'skin', shin: 'leather', foot: 'leather' });
    const bronze = ['metal', { shine: 0.9 }] as const;
    const gold = ['accent', { shine: 0.9 }] as const;
    // A muscled bronze cuirass edged in gold over a red tunic, white linen pteruges with a gold fringe
    // at the shoulders and the hips (split for the saddle), the red cinctorium knotted round the
    // waist, high laced calcei.
    muscleCuirass(p, bronze, gold);
    shoulderStrips(p, 'cloth2', {});
    pteruges(p, 'cloth2', {}, gold, 1.05, 0.79);
    p.add(T, 'cloth1', band(TORSO, 1.12, 0.035, 0.035), { color: 0xa82420 });
    // Attic helmet with a gold diadem and a tall red crest.
    atticHelmet(p, { metal: bronze, trim: gold, plumeColor: ['cloth1', { color: HORSEHAIR_RED }] });
    // Player colour: the paludamentum from the shoulders, a fold over the left arm, and the vexillum.
    longCape(p, 'player', {}, 0.9, gold);
    p.add(Bone.UpperArmL, 'player', box(0.14, 0.2, 0.15, [0.235, 1.33, -0.01]));
    p.add(T, 'accent', disc(0.035, 0.024, 8, [-0.16, 1.42, 0.12]), gold[1]);
    aquilaVexillum(p, -0.17);
    // The gladius with a gold guard and pommel, its scabbard at the left hip.
    gladius(p, { blade: 0.6, hilt: ['accent', {}] });
    scabbard(p, [0.21, 0.98, 0.13], [0.24, 0.72, -0.4], 0.026, ['leather', {}], ['accent', { shine: 0.9 }], 0.03);
  },
};

// ---------------------------------------------------------------- Julius Caesar

const LAUREL = 0x4c6a2c;
const PURPLE = 0x4a1a46;

/** Laurel wreath round the head: a band of leaves, their tips laid back, tied with ribbons at the nape. */
function laurel(p: Parts): void {
  const leaf = { color: LAUREL };
  p.add(H, 'cloth2', ring(0.12, 0.016, [0, 1.665, -0.01], [-8, 0, 0], [1, 1, 1.06], 3, 12), leaf);
  for (let i = 0; i < 10; i++) {
    const a = ((i + 0.5) / 10) * Math.PI * 2;
    const x = Math.sin(a) * 0.123;
    const z = Math.cos(a) * 0.128 - 0.01;
    const y = 1.665 + 0.014 * Math.cos(a);
    p.add(H, 'cloth2', box(0.05, 0.022, 0.012, [x, y + 0.012, z], [0, (a * 180) / Math.PI + 90, 24]), leaf);
  }
  p.add(H, 'accent', strip([[0, 1.64, -0.13], [0.02, 1.55, -0.15], [0.03, 1.46, -0.15]], [0.04, 0.035, 0.03], 0.008, [1, 0, 0]), { color: RO_GOLD, shine: 0.6, double: true });
}

export const RO_HERO: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: RO_SKIN, hair: 0x3a2a1c, cloth1: PURPLE, cloth2: 0xf2ead6, metal: 0xd4a640, wood: 0x5a3a22, leather: 0x3a1a12, accent: RO_GOLD },
  build(p) {
    addBody(p, { torso: 'metal', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'skin', shin: 'leather', foot: 'leather' });
    const gilt = ['metal', { shine: 0.95 }] as const;
    const gold = ['accent', { shine: 0.95 }] as const;
    // Imperator: a gilded muscled cuirass with a gorgoneion on the breast over the purple tunica
    // palmata; white pteruges fringed in gold, the purple sash, high red calcei.
    muscleCuirass(p, gilt, gold);
    p.add(T, 'accent', disc(0.04, 0.02, 8, [0, 1.3, 0.14]), { color: 0xe8dcc0, shine: 0.6 });
    p.add(T, 'accent', disc(0.026, 0.024, 8, [0, 1.3, 0.146]), { shine: 0.95 });
    shoulderStrips(p, 'cloth2', {});
    pteruges(p, 'cloth2', {}, gold, 1.05, 0.79);
    p.add(T, 'cloth1', band(TORSO, 1.1, 0.04, 0.035));
    p.add(T, 'cloth1', box(0.08, 0.06, 0.035, [0.05, 1.1, 0.14]));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'leather', cyl(0.064, 0.06, 0.05, 6, [0.1 * s, 0.44, 0]), { color: 0x8a1e1a });
    // Bare head: short hair combed forward and the laurel wreath.
    hair(p);
    p.add(H, 'hair', box(0.16, 0.035, 0.05, [0, 1.69, 0.08], [-20, 0, 0]));
    laurel(p);
    // Player colour: the long paludamentum hemmed in gold, a fold over the left arm, and the tunic
    // sleeves edged in it (the tunic itself is purple).
    longCape(p, 'player', { color: 0xc0c0c0 }, 0.84, gold);
    p.add(Bone.UpperArmL, 'player', box(0.15, 0.22, 0.16, [0.236, 1.32, -0.01]), { color: 0xc0c0c0 });
    p.add(T, 'accent', disc(0.04, 0.026, 8, [-0.16, 1.42, 0.12]), gold[1]);
    p.add(Bone.UpperArmR, 'player', cyl(0.06, 0.058, 0.05, 7, [-0.215, 1.2, 0]));
    // A gladius with a gilded hilt, its gold scabbard at the left hip.
    gladius(p, { blade: 0.6, hilt: ['accent', { color: 0xe0b448 }] });
    scabbard(p, [0.21, 0.98, 0.13], [0.24, 0.72, -0.4], 0.026, ['accent', { shine: 0.9 }], ['accent', { color: 0xe8dcc0, shine: 0.6 }], 0.03);
  },
};
