// England, Ancient to Gunpowder foot (docs/GDD.md sections 3 and 5.7): Iron Age Briton Spearmen,
// Warband and Slingers in woad, checked trousers and torcs; Saxon Fyrd Spearmen and Archers, Huscarls
// with the Dane axe; Tudor Pikemen in comb morions, Yeomen of the Guard in red and gold livery, Tudor
// Longbowmen in sallets and studded jacks; and the engine crew. Nation look: red and navy.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { arrows, bow, roundShield } from './gear';
import { armband, chestSash, waistSash } from './m2Gear';
import {
  backShield,
  daneAxe,
  ellipse,
  heldShield,
  heldSling,
  heldSpear,
  IRON,
  limbRings,
  partisan,
  patch,
  quiver,
  selfBowProfile,
  shinRadius,
  STEEL,
  straightSword,
  stud,
  thighRadius,
} from './m4Gear';
import { ball, box, cone, cyl, dirOf, disc, dome, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import type { Parts, PartOptions, Slot, VisualDef } from './types';

const EN = NATIONS.england;
const SKIN = 0xe7bd9d;
const WOAD = 0x2d4a8a;
const GOLD = 0xc9a54a;
const MAIL = 0x878e96;
const LINEN = 0xece6d6;

const woad = { color: WOAD };

/** Long hair to the shoulders and a drooping moustache. */
export function longHair(p: Parts, color: number): void {
  p.add(Bone.Head, 'hair', ball(0.122, [0, 1.63, -0.02], [1.04, 1, 1.05], 8, 5), { color });
  p.add(Bone.Head, 'hair', box(0.22, 0.2, 0.1, [0, 1.52, -0.08], [8, 0, 0]), { color });
  p.add(Bone.Head, 'hair', box(0.12, 0.022, 0.03, [0, 1.555, 0.115]), { color });
  for (const s of [1, -1]) p.add(Bone.Head, 'hair', box(0.02, 0.06, 0.025, [0.055 * s, 1.53, 0.113]), { color });
}

/** Woad: blue bands painted across the face and round the arms. */
export function woadMarks(p: Parts, chest: boolean): void {
  for (const s of [1, -1]) p.add(Bone.Head, 'cloth2', box(0.05, 0.018, 0.02, [0.052 * s, 1.565, 0.104], [0, 25 * s, -12 * s]), woad);
  limbRings(p, Bone.ForearmL, 0.215, [1.02, 0.95], 0.047, 'cloth2', woad);
  limbRings(p, Bone.ForearmR, -0.215, [1.02, 0.95], 0.047, 'cloth2', woad);
  if (!chest) return;
  limbRings(p, Bone.UpperArmL, 0.215, [1.3, 1.22], 0.058, 'cloth2', woad);
  limbRings(p, Bone.UpperArmR, -0.215, [1.3, 1.22], 0.058, 'cloth2', woad);
  // Spirals on the chest and the back, a band over the belly.
  for (const s of [1, -1]) p.add(Bone.Torso, 'cloth2', ring(0.05, 0.01, [0.085 * s, 1.31, 0.112], [-90, 0, 0], undefined, 3, 8), woad);
  p.add(Bone.Torso, 'cloth2', box(0.24, 0.022, 0.012, [0, 1.3, -0.112], [0, 0, 20]), woad);
  p.add(Bone.Torso, 'cloth2', box(0.24, 0.022, 0.012, [0, 1.3, -0.112], [0, 0, -20]), woad);
  p.add(Bone.Torso, 'cloth2', band(TORSO, 1.14, 0.02, 0.004), woad);
}

/** Gold torc round the neck. */
export function torc(p: Parts): void {
  p.add(Bone.Torso, 'accent', ring(0.075, 0.014, [0, 1.46, 0.01], [-10, 0, 0], undefined, 4, 10), { color: GOLD, shine: 0.9 });
}

/** Checked wool trousers: the legs with darker bands, each hugging the limb's taper. */
export function checkedTrousers(p: Parts, dark: number): void {
  limbRings(p, Bone.ThighL, 0.1, [0.82, 0.7, 0.58], thighRadius, 'cloth2', { color: dark }, 0.025);
  limbRings(p, Bone.ThighR, -0.1, [0.82, 0.7, 0.58], thighRadius, 'cloth2', { color: dark }, 0.025);
  limbRings(p, Bone.ShinL, 0.1, [0.4, 0.28, 0.16], shinRadius, 'cloth2', { color: dark }, 0.025);
  limbRings(p, Bone.ShinR, -0.1, [0.4, 0.28, 0.16], shinRadius, 'cloth2', { color: dark }, 0.025);
}

/** Short cloak pinned at the right shoulder: a capelet and a back panel, with a brooch. */
export function shoulderCloak(p: Parts, slot: Slot, opts: PartOptions, bottom: number): void {
  p.add(Bone.Torso, slot, hull({ w0: 0.47, d0: 0.31, w1: 0.22, d1: 0.2, y0: 1.28, y1: 1.47 }), opts);
  p.add(Bone.Torso, slot, strip([[0, 1.42, -0.14], [0, bottom, -0.17]], [0.42, 0.48], 0.03, [1, 0, 0]), opts);
  p.add(Bone.Torso, 'accent', disc(0.03, 0.02, 8, [-0.13, 1.4, 0.115]), { color: GOLD, shine: 0.9 });
}

/** Leg wraps (winingas): pale bands up the shins. */
function legWraps(p: Parts, color: number): void {
  limbRings(p, Bone.ShinL, 0.1, [0.42, 0.34, 0.26, 0.18], shinRadius, 'cloth2', { color }, 0.03);
  limbRings(p, Bone.ShinR, -0.1, [0.42, 0.34, 0.26, 0.18], shinRadius, 'cloth2', { color }, 0.03);
}

/** Kite shield outline, rounded at the top. */
export const KITE: readonly (readonly [number, number])[] = [
  [-0.23, 0.22],
  [-0.17, 0.32],
  [0, 0.36],
  [0.17, 0.32],
  [0.23, 0.22],
  [0.2, 0.0],
  [0.12, -0.24],
  [0, -0.46],
  [-0.12, -0.24],
  [-0.2, 0.0],
];

// ---------------------------------------------------------------- spear line

export const BRITON_SPEAR: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: 0x9a5a2a, cloth1: 0x5a6a3a, cloth2: 0x8a5a3a, metal: IRON, wood: 0x6a4a2c, leather: 0x4f3420, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Iron Age tribesman: a short wool tunic, checked trousers, woad on the face and arms, a torc.
    const tunic: Hull = { w0: 0.39, d0: 0.28, w1: 0.34, d1: 0.24, y0: 0.76, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'leather', band(tunic, 1.0, 0.035));
    checkedTrousers(p, 0x4a2a1a);
    woadMarks(p, false);
    torc(p);
    longHair(p, 0x9a5a2a);
    // Player colour cloak, a small round shield with its face in the player colour.
    shoulderCloak(p, 'player', {}, 0.92);
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.05, gl[2] + 0.05], 0.27, 12, [1, 1, 1], 'wood');
    heldSpear(p, { len: 2.3, r: 0.019, head: 0.3, width: 0.07, headColor: STEEL });
  },
};

export const FYRD_SPEAR: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: 0x7a5232, cloth1: 0x3a4a6a, cloth2: 0x6a5a46, metal: IRON, wood: 0x7a5a38, leather: 0x5a3d24, accent: 0xb08a4a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Saxon freeman: a knee-length tunic with a woven hem, leg wraps, a leather cap, a seax at the belt.
    const tunic: Hull = { w0: 0.41, d0: 0.3, w1: 0.34, d1: 0.24, y0: 0.62, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'accent', band(tunic, 0.645, 0.03));
    p.add(Bone.Torso, 'accent', band(TORSO, 1.42, 0.03, 0.01));
    p.add(Bone.Pelvis, 'leather', band(tunic, 1.0, 0.035));
    p.add(Bone.Pelvis, 'leather', rod([-0.14, 0.96, 0.15], [0.12, 0.93, 0.16], 0.022, 5, 0.014), { color: 0x2a2018 });
    legWraps(p, 0xd8ccb0);
    p.add(Bone.Head, 'hair', ball(0.12, [0, 1.62, -0.02], [1, 1, 1.04], 7, 5));
    p.add(Bone.Head, 'leather', dome(0.128, [0, 1.66, -0.005], [1, 0.95, 1.05], 8, 3), { color: 0x6a4a2c });
    p.add(Bone.Head, 'hair', box(0.13, 0.08, 0.06, [0, 1.51, 0.078]));
    // Large round linden shield: player face, iron rim and boss.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.08, gl[2] + 0.05], 0.42, 12);
    heldSpear(p, { len: 2.4, r: 0.019, head: 0.3, width: 0.06, headColor: STEEL });
  },
};

export const PIKEMAN: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: 0x5a3a22, cloth1: EN.secondary, cloth2: 0x7a3a2a, metal: 0xb4bbc2, wood: 0x8a6a42, leather: 0x2a2220, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'metal', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: ['cloth2', { color: 0x9a948a }], foot: 'leather' });
    // Tudor pikeman: a peascod breastplate and backplate, tassets over navy breeches, a comb morion.
    const plate: Hull = { w0: 0.33, d0: 0.25, w1: 0.4, d1: 0.26, y0: 1.04, y1: 1.42 };
    p.add(Bone.Torso, 'metal', hull(plate), { shine: 0.85 });
    p.add(Bone.Torso, 'metal', strip([[0, 1.4, 0.13], [0, 1.16, 0.145], [0, 1.05, 0.13]], [0.02, 0.03, 0.02], 0.02, [1, 0, 0]), { shine: 0.9 });
    p.add(Bone.Torso, 'leather', band(plate, 1.06, 0.03), { color: 0x3a2618 });
    const breeches: Hull = { w0: 0.42, d0: 0.31, w1: 0.34, d1: 0.24, y0: 0.66, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(breeches));
    for (const s of [1, -1]) {
      const thigh = s > 0 ? Bone.ThighL : Bone.ThighR;
      p.add(thigh, 'metal', box(0.17, 0.22, 0.04, [0.1 * s, 0.82, 0.07], [-6, 0, 0]), { shine: 0.85 });
      p.add(thigh, 'metal', box(0.174, 0.012, 0.044, [0.1 * s, 0.82, 0.072], [-6, 0, 0]), { color: 0x5a5e64 });
      p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1', ball(0.08, [0.22 * s, 1.37, 0], [1, 1.1, 1], 6, 4));
    }
    // Field sash in the player colour.
    chestSash(p, -1, 0.09, 0.285);
    p.add(Bone.Pelvis, 'player', box(0.1, 0.07, 0.07, [0.17, 0.99, 0.1]));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.22, 0.02, [0.19, 0.87, 0.13], [0, 0, -8]), { color: 0xd0d0d0 });
    // Comb morion: a round crown, a tall comb front to back, a brim swept up to points.
    p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
    p.add(Bone.Head, 'metal', dome(0.13, [0, 1.665, 0], [1, 1.05, 1.08], 10, 4), { shine: 0.9 });
    const comb: [number, number][] = [
      [-0.12, 0],
      [-0.1, 0.07],
      [-0.04, 0.12],
      [0.04, 0.12],
      [0.1, 0.07],
      [0.12, 0],
    ];
    p.add(Bone.Head, 'metal', slab(comb, 0.014, [0, 1.75, 0], [0, 90, 0]), { shine: 0.9 });
    p.add(Bone.Head, 'metal', disc(0.2, 0.012, 12, [0, 1.665, 0], [90, 0, 0], [0.82, 1.32, 1]), { shine: 0.85 });
    for (const z of [1, -1]) p.add(Bone.Head, 'metal', strip([[0, 1.665, 0.24 * z], [0, 1.72, 0.3 * z], [0, 1.78, 0.32 * z]], [0.12, 0.06, 0], 0.012, [1, 0, 0]), { shine: 0.85 });
    p.add(Bone.Head, 'player', strip([[-0.06, 1.72, -0.06], [-0.1, 1.82, -0.14], [-0.12, 1.85, -0.25]], [0.05, 0.06, 0.02], 0.02, [0, 1, 0]), { color: 0xe0e0e0 });
    // Pike about 5.2 m, ash shaft, iron head and butt.
    heldSpear(p, { len: 5.2, r: 0.018, head: 0.24, width: 0.036, headColor: STEEL, butt: IRON });
  },
};

// ---------------------------------------------------------------- shock line

export const BRITON_WARBAND: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: 0xd8c8a0, cloth1: 0x8a5a3a, cloth2: 0x6a4a2a, metal: STEEL, wood: 0x6a4a2c, leather: 0x4f3420, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'skin', pelvis: 'cloth2', sleeve: 'skin', cuff: 'skin', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Bare-chested and painted with woad, checked trousers, a belt in the player colour, a torc.
    woadMarks(p, true);
    checkedTrousers(p, 0x3a2a1a);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.08, 0.035));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.28, 0.02, [0.13, 0.86, 0.12], [8, 0, 6]), { color: 0xd0d0d0 });
    torc(p);
    // Limed hair stiffened into spikes, a moustache.
    p.add(Bone.Head, 'hair', ball(0.122, [0, 1.63, -0.02], [1.04, 1, 1.05], 8, 5));
    const spikes: V3[] = [
      [0, 1.76, 0.02],
      [0.07, 1.74, -0.02],
      [-0.07, 1.74, -0.02],
      [0.04, 1.73, -0.09],
      [-0.04, 1.73, -0.09],
      [0, 1.7, -0.13],
    ];
    for (const s of spikes) p.add(Bone.Head, 'hair', cone(0.04, 0.13, 4, [s[0], s[1], s[2]], [-30 + s[2] * 200, 0, -s[0] * 300]));
    p.add(Bone.Head, 'hair', box(0.12, 0.022, 0.03, [0, 1.555, 0.115]), { color: 0xb8a070 });
    for (const s of [1, -1]) p.add(Bone.Head, 'hair', box(0.02, 0.06, 0.025, [0.055 * s, 1.53, 0.113]), { color: 0xb8a070 });
    // Long oval shield: player face, a wooden spine and an iron boss.
    const f = heldShield(p, { outline: ellipse(0.5, 0.96, 14), drop: 0.18, board: ['wood', {}] });
    p.hold(Bone.ForearmL, 'wood', box(0.035, 0.8, 0.02, f.at(0, 0, 0.025), [0, f.yaw, 0]));
    stud(p, f, 0, 0, 0.03, 0.07, 'metal', { color: IRON, shine: 0.7 });
    patch(p, f, ellipse(0.14, 0.08, 8), 0, 0.33, 0.025, 'accent', { color: GOLD, shine: 0.6 });
    patch(p, f, ellipse(0.14, 0.08, 8), 0, -0.33, 0.025, 'accent', { color: GOLD, shine: 0.6 });
    // Long iron sword with a bronze antenna hilt.
    straightSword(p, { blade: 0.76, width: 0.05, metal: STEEL, guard: 0.07, guardSlot: 'accent', guardColor: 0xb4874a, pommel: 'antennae', grip: 0x3a2a1a });
  },
};

export const HUSCARL: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: { skin: SKIN, hair: 0x8a5a2a, cloth1: 0x3a4a6a, cloth2: 0x6a5a46, metal: 0x9aa1a8, wood: 0x7a5a38, leather: 0x4f3420, accent: GOLD },
  build(p) {
    addBody(p, { torso: ['metal', { color: MAIL, shine: 0.45 }], pelvis: ['metal', { color: MAIL, shine: 0.45 }], sleeve: ['metal', { color: MAIL, shine: 0.45 }], cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Mail hauberk to the knee over a tunic whose hem shows in the player colour, leg wraps.
    p.add(Bone.Pelvis, 'player', hull({ w0: 0.43, d0: 0.32, w1: 0.36, d1: 0.26, y0: 0.56, y1: 0.7 }));
    const skirt: Hull = { w0: 0.43, d0: 0.32, w1: 0.34, d1: 0.24, y0: 0.62, y1: 1.04 };
    p.add(Bone.Pelvis, 'metal', hull(skirt), { color: MAIL, shine: 0.45 });
    p.add(Bone.Pelvis, 'leather', band(skirt, 1.0, 0.04));
    legWraps(p, 0xd8ccb0);
    // Conical nasal helm over a mail coif, a long beard.
    p.add(Bone.Head, 'metal', sheet(0.125, 0.16, 0.2, 10, 40, 280, [0, 1.57, -0.005]), { color: MAIL, shine: 0.45, double: true });
    p.add(Bone.Head, 'metal', cone(0.132, 0.24, 9, [0, 1.79, 0]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', cyl(0.134, 0.134, 0.03, 9, [0, 1.68, 0]), { shine: 0.85 });
    p.add(Bone.Head, 'metal', box(0.026, 0.12, 0.02, [0, 1.61, 0.13]), { shine: 0.85 });
    p.add(Bone.Head, 'hair', box(0.13, 0.12, 0.07, [0, 1.49, 0.07], [12, 0, 0]));
    // Kite shield slung on the back, the Dane axe on the shoulder.
    backShield(p, KITE, [0.02, 1.16, -0.2], ['wood', {}], 6);
    daneAxe(p, 0x7a5a38);
  },
};

export const YEOMAN_GUARD: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: { skin: SKIN, hair: 0x5a3a22, cloth1: EN.primary, cloth2: 0x1a1a1c, metal: STEEL, wood: 0x5a3a20, leather: 0x1a1a1c, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Tudor livery: a scarlet coat skirted to the knee, bands of gold lace, the crowned rose front and
    // back, a white ruff and a flat black bonnet.
    const coat: Hull = { w0: 0.33, d0: 0.235, w1: 0.395, d1: 0.25, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'cloth1', hull(coat));
    const skirt: Hull = { w0: 0.46, d0: 0.34, w1: 0.34, d1: 0.24, y0: 0.6, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    for (const y of [0.63, 0.69]) p.add(Bone.Pelvis, 'accent', band(skirt, y, 0.018), { shine: 0.7 });
    p.add(Bone.Pelvis, 'accent', band(skirt, 1.0, 0.04), { shine: 0.7 });
    for (const s of [1, -1]) {
      p.add(Bone.Torso, 'accent', box(0.02, 0.36, 0.02, [0.13 * s, 1.22, 0.122], [0, 0, 6 * s]), { shine: 0.7 });
      p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, 'accent', cyl(0.05, 0.05, 0.03, 7, [0.215 * s, 0.9, 0]), { shine: 0.7 });
      p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1', ball(0.082, [0.22 * s, 1.36, 0], [1, 1.1, 1], 6, 4));
    }
    for (const z of [0.13, -0.13]) {
      p.add(Bone.Torso, 'accent', disc(0.06, 0.012, 10, [0, 1.25, z]), { shine: 0.8 });
      p.add(Bone.Torso, 'cloth1', disc(0.045, 0.014, 10, [0, 1.25, z * 1.02]), { color: 0xf2eee4 });
      p.add(Bone.Torso, 'cloth1', disc(0.026, 0.016, 10, [0, 1.25, z * 1.04]));
      p.add(Bone.Torso, 'accent', box(0.08, 0.04, 0.014, [0, 1.33, z * 1.0]), { shine: 0.8 });
    }
    p.add(Bone.Torso, 'cloth2', cyl(0.13, 0.12, 0.06, 10, [0, 1.47, 0.005]), { color: 0xf6f3ea });
    // Player colour: a sash across the chest, the bonnet band and the knee ribbons.
    chestSash(p, 1, 0.075, 0.27);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'player', cyl(0.064, 0.06, 0.04, 7, [0.1 * s, 0.44, 0]));
    p.add(Bone.Head, 'hair', ball(0.117, [0, 1.62, -0.016], [1, 1, 1.02], 7, 5));
    p.add(Bone.Head, 'hair', box(0.13, 0.08, 0.06, [0, 1.515, 0.078]));
    p.add(Bone.Head, 'cloth2', cyl(0.17, 0.17, 0.035, 12, [0, 1.73, 0], [-6, 0, 8]));
    p.add(Bone.Head, 'cloth2', cyl(0.12, 0.13, 0.06, 10, [0, 1.77, -0.01], [-6, 0, 8]));
    p.add(Bone.Head, 'player', cyl(0.132, 0.132, 0.025, 10, [0, 1.755, -0.008], [-6, 0, 8]));
    // Partisan with a player colour fringe.
    partisan(p, 0x5a3a20, ['player', {}]);
  },
};

// ---------------------------------------------------------------- archers

export const BRITON_SLINGER: VisualDef = {
  weapon: 'sling',
  shield: false,
  palette: { skin: SKIN, hair: 0x7a4a22, cloth1: 0xa8987a, cloth2: 0x5a6a3a, metal: IRON, wood: 0x6a4a2c, leather: 0x5a3d24, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Undyed tunic, green checked trousers, woad on the face, a cloak in the player colour.
    const tunic: Hull = { w0: 0.39, d0: 0.28, w1: 0.34, d1: 0.24, y0: 0.76, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'leather', band(tunic, 1.0, 0.035));
    checkedTrousers(p, 0x3a4424);
    woadMarks(p, false);
    longHair(p, 0x7a4a22);
    shoulderCloak(p, 'player', {}, 0.95);
    // A bag of sling stones at the left hip on a strap from the right shoulder; the sling hangs from the right fist.
    p.add(Bone.Torso, 'leather', box(0.04, 0.64, 0.256, [0, 1.23, 0], [0, 0, 36]));
    p.add(Bone.Pelvis, 'leather', ball(0.09, [0.22, 0.9, 0.04], [0.8, 1, 1], 7, 5));
    p.add(Bone.Pelvis, 'leather', cyl(0.04, 0.05, 0.04, 6, [0.22, 0.99, 0.04]), { color: 0x3a2818 });
    heldSling(p, 0.46, 0x5a3d24);
  },
};

export const SAXON_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: 0x9a6a32, cloth1: 0x8a4a32, cloth2: 0x6a6a5a, metal: IRON, wood: 0xa07a48, leather: 0x5a3d24, accent: 0xb08a4a },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Madder-red tunic with a woven hem, leg wraps, long hair and beard, a cloak in the player colour.
    const tunic: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.68, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'accent', band(tunic, 0.705, 0.03));
    p.add(Bone.Pelvis, 'leather', band(tunic, 1.0, 0.035));
    legWraps(p, 0xd8ccb0);
    longHair(p, 0x9a6a32);
    p.add(Bone.Head, 'hair', box(0.13, 0.09, 0.06, [0, 1.51, 0.078]), { color: 0x9a6a32 });
    shoulderCloak(p, 'player', {}, 0.98);
    // Quiver at the right hip; a short self bow about 1.45 m.
    quiver(p, Bone.Pelvis, [-0.22, 0.66, -0.02], [-0.2, 1.04, -0.14], 0.05, 'leather', {}, 5);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), selfBowProfile(1.45, 0.13), [0, 8], 0.009, 0.018);
  },
};

export const TUDOR_LONGBOW: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: 0x6b4628, cloth1: 0xe8e2d2, cloth2: EN.secondary, metal: STEEL, wood: 0xb08a52, leather: 0x5a3d24, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth2', cuff: 'cloth2', thigh: 'cloth2', shin: ['cloth2', { color: 0x7a3a2a }], foot: 'leather' });
    // Brigandine jack covered in white livery, rows of gilt rivets, a cross in the player colour
    // front and back; navy doublet sleeves and hose.
    const jack: Hull = { w0: 0.35, d0: 0.25, w1: 0.42, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(jack));
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.355, d1: 0.255, y0: 0.74, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'leather', band(skirt, 1.0, 0.035));
    for (const z of [0.134, -0.134]) {
      p.add(Bone.Torso, 'player', box(0.09, 0.38, 0.012, [0, 1.225, z]));
      p.add(Bone.Torso, 'player', box(0.32, 0.09, 0.012, [0, 1.29, z]));
    }
    p.add(Bone.Pelvis, 'player', band(skirt, 0.77, 0.05));
    for (const s of [1, -1]) for (const y of [1.1, 1.2, 1.3]) p.add(Bone.Torso, 'accent', box(0.012, 0.012, 0.24, [0.19 * s, y, 0]), { shine: 0.9 });
    p.add(Bone.ForearmL, 'leather', cyl(0.052, 0.046, 0.13, 6, [0.215, 0.95, 0]));
    // Sallet: a round skull with a long tail over the neck.
    p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
    p.add(Bone.Head, 'metal', dome(0.135, [0, 1.655, -0.01], [1, 0.95, 1.08], 10, 4), { shine: 0.9 });
    p.add(Bone.Head, 'metal', sheet(0.136, 0.15, 0.05, 10, 100, 160, [0, 1.635, -0.01], undefined, [1, 1, 1.08]), { shine: 0.85, double: true });
    p.add(Bone.Head, 'metal', strip([[0, 1.635, -0.13], [0, 1.58, -0.2], [0, 1.52, -0.245]], [0.22, 0.19, 0.12], 0.014, [1, 0, 0]), { shine: 0.85 });
    // Longbow about 1.95 m, a linen arrow bag at the right hip, a buckler at the left.
    const prof: [number, number][] = selfBowProfile(1.95, 0.15);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), prof, [0, 8], 0.009, 0.019);
    const qb: V3 = [-0.22, 0.7, 0.02];
    const qm: V3 = [-0.2, 1.0, -0.07];
    p.add(Bone.Pelvis, 'cloth1', rod(qb, qm, 0.07, 6, 0.05), { color: 0xd9ceb4 });
    arrows(p, Bone.Pelvis, qm, dirOf(qb, qm), 6, 0.3);
    const bc: V3 = [0.2, 0.86, -0.1];
    p.add(Bone.Pelvis, 'metal', disc(0.13, 0.02, 10, bc, [0, 110, 0]));
    p.add(Bone.Pelvis, 'metal', rod(bc, [bc[0] + 0.05, bc[1], bc[2] - 0.018], 0.04, 6, 0.012), { shine: 1 });
  },
};

// ---------------------------------------------------------------- siege engine crew

export const EN_ENGINE_CREW: VisualDef = {
  weapon: 'crew',
  shield: false,
  palette: { skin: SKIN, hair: 0x6b4628, cloth1: 0x7a5a3a, cloth2: LINEN, metal: 0x8a8c90, wood: 0x7a5a38, leather: 0x4f3420, accent: 0x5a4632 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'accent', shin: 'accent', foot: 'leather' });
    // Carpenter of the engines: a brown tunic, a leather apron, a white coif, the player colour hood
    // down on the shoulders, a sash and an armband.
    const tunic: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.72, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'leather', strip([[0, 1.0, 0.13], [0, 0.66, 0.17]], [0.3, 0.32], 0.02, [1, 0, 0]));
    p.add(Bone.Torso, 'leather', box(0.24, 0.22, 0.02, [0, 1.12, 0.12]));
    waistSash(p, 0.98, 0.37, 0.27, 0.07, 0.24);
    armband(p, 1);
    p.add(Bone.Torso, 'player', hull({ w0: 0.46, d0: 0.31, w1: 0.2, d1: 0.18, y0: 1.3, y1: 1.47 }));
    p.add(Bone.Head, 'cloth2', ball(0.124, [0, 1.635, -0.012], [1, 0.98, 1.04], 8, 6));
    for (const s of [1, -1]) p.add(Bone.Head, 'cloth2', box(0.02, 0.1, 0.05, [0.1 * s, 1.55, 0.02], [0, 0, 10 * s]));
    p.add(Bone.Head, 'hair', box(0.12, 0.06, 0.05, [0, 1.52, 0.08]));
  },
};

