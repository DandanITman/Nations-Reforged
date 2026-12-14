// Japan, Classical to Gunpowder riders (docs/GDD.md sections 3 and 5.5): Kofun Riders in leather
// lamellar, Bushi Horse Archers with the horo cape in the player colour, Kiba Raiders with a red
// jingasa and a yari, and the all-red Akazonae with their tall gold horns. The horses are drawn by
// mount/MountRenderer; skirts that would cut into the saddle hang from the thighs (ridingSkirt).

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, type Hull } from './body';
import { arrows, bow } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { heldLance, sashimono } from './m2Gear';
import { heldSpear, scabbard, STEEL, straightSword, yumiProfile } from './m4Gear';
import { headband } from './m4Japan';
import { ball, box, cone, cyl, dirOf, disc, dome, sheet, strip, unit, type V3 } from './shapes';
import type { Parts, PartOptions, VisualDef } from './types';

const JP = NATIONS.japan;
const SKIN = 0xdcb089;
const HAIR = 0x17130f;
const GOLD = 0xd6aa45;

/** Sode: big lacquered shoulder plates with lacing rows. */
function sode(p: Parts, slot: 'cloth2' | 'metal', opts: PartOptions, lace: number, h = 0.24): void {
  for (const s of [1, -1]) {
    const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const x = 0.305 * s;
    const tilt = 10 * s;
    p.add(bone, slot, box(0.03, h, 0.21, [x, 1.28, 0], [0, 0, tilt]), opts);
    for (const y of [1.34, 1.26, 1.18]) {
      const bx = x - (y - 1.28) * Math.sin((tilt * Math.PI) / 180);
      p.add(bone, slot, box(0.036, 0.016, 0.216, [bx, y, 0], [0, 0, tilt]), { color: lace });
    }
  }
}

/** Kabuto bowl with a flared neck guard (shikoro) and turn-backs. */
function kabuto(p: Parts, bowl: PartOptions, trim: number): void {
  p.add(Bone.Head, 'metal', dome(0.15, [0, 1.655, 0], [1, 0.98, 1.05], 10, 3), bowl);
  p.add(Bone.Head, 'metal', sheet(0.152, 0.25, 0.14, 10, 50, 260, [0, 1.59, 0]), { ...bowl, double: true });
  p.add(Bone.Head, 'metal', sheet(0.154, 0.252, 0.016, 10, 50, 260, [0, 1.525, 0]), { color: trim, double: true });
  for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.07, 0.09, 0.016, [0.155 * s, 1.62, 0.1], [0, 40 * s, 0]), bowl);
}

/** Tachi slung edge down at the left hip. */
function tachiAtHip(p: Parts, sheath: number, hilt: number): void {
  scabbard(p, [0.2, 0.98, 0.16], [0.22, 0.86, -0.62], 0.024, ['cloth2', { color: sheath, shine: 0.5 }], ['accent', { color: hilt }], 0.22);
}

export const KOFUN_RIDER: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xd8ccb0, cloth2: 0x6a4a30, metal: 0x4a4e55, wood: 0x2a1c15, leather: 0x3a2a1e, accent: 0xc9a040 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth2', hand: 'leather', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Leather keiko lamellar laced in white, split for the saddle; wide hakama tied at the knee.
    const k: Hull = { w0: 0.34, d0: 0.24, w1: 0.41, d1: 0.26, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth2', hull(k), { shine: 0.35 });
    for (const y of [1.1, 1.18, 1.26, 1.34]) p.add(Bone.Torso, 'cloth1', band(k, y, 0.012, 0.005));
    ridingSkirt(p, 1.03, 0.76, 0.44, 0.31, 'cloth2', { shine: 0.35 });
    for (const s of [1, -1]) {
      const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      p.add(bone, 'cloth2', box(0.13, 0.16, 0.17, [0.25 * s, 1.33, 0], [0, 0, -16 * s]), { shine: 0.35 });
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth1', cyl(0.095, 0.078, 0.36, 7, [0.1 * s, 0.66, 0]));
      p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'player', cyl(0.068, 0.064, 0.04, 7, [0.1 * s, 0.44, 0]));
    }
    // Player colour: the hire scarf round the shoulders streaming behind, the knee ties and the waist cord.
    p.add(Bone.Torso, 'player', hull({ w0: 0.3, d0: 0.25, w1: 0.2, d1: 0.18, y0: 1.38, y1: 1.47 }, 0.012));
    p.add(Bone.Torso, 'player', strip([[0.06, 1.42, -0.12], [0.1, 1.3, -0.26], [0.16, 1.18, -0.38]], [0.08, 0.07, 0.05], 0.012, [1, 0, 0]), { double: true, color: 0xd8d8d8 });
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.045, 0.065));
    // Visored Kofun helmet with cheek guards and a tall pheasant plume.
    p.add(Bone.Head, 'metal', dome(0.138, [0, 1.655, 0], [1, 0.95, 1.05], 10, 3), { shine: 0.55 });
    p.add(Bone.Head, 'metal', disc(0.2, 0.012, 10, [0, 1.655, 0.07], [90, 0, 0], [0.85, 0.65, 1]), { shine: 0.5 });
    p.add(Bone.Head, 'metal', sheet(0.14, 0.19, 0.14, 10, 70, 220, [0, 1.6, 0]), { shine: 0.5, double: true });
    for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.02, 0.12, 0.08, [0.13 * s, 1.55, 0.04], [0, 0, -6 * s]), { shine: 0.5 });
    p.add(Bone.Head, 'metal', cyl(0.03, 0.02, 0.05, 6, [0, 1.8, 0]), { shine: 0.6 });
    p.add(Bone.Head, 'cloth2', strip([[0, 1.82, 0], [0, 2.0, -0.05], [0, 2.12, -0.16]], [0.04, 0.06, 0.015], 0.018, [1, 0, 0]), { color: 0x8a6a3a, double: true });
    // Ring-pommel tachi.
    straightSword(p, { blade: 0.8, width: 0.042, metal: STEEL, guard: 0.07, guardSlot: 'accent', pommel: 'ring', grip: 0x2a1c15 });
    tachiAtHip(p, 0x2a1c15, 0x2a1c15);
  },
};

export const BUSHI_HORSE_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2c3a5a, cloth2: JP.secondary, metal: 0x2e3034, wood: 0x1d1613, leather: 0x4f3a2a, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.4 }], hand: 'leather', thigh: 'cloth1', shin: ['metal', { shine: 0.4 }], foot: ['leather', { color: 0x2a2018 }] });
    const lacquer = { shine: 0.55 };
    const lace = 0x7a9ac8;
    // O-yoroi: a boxy black dou laced in pale blue (asagi odoshi), split kusazuri, big sode.
    p.add(Bone.Torso, 'cloth2', box(0.43, 0.39, 0.28, [0, 1.235, 0]), lacquer);
    for (const y of [1.11, 1.19, 1.27, 1.35]) p.add(Bone.Torso, 'cloth2', box(0.436, 0.016, 0.286, [0, y, 0]), { color: lace });
    ridingSkirt(p, 1.03, 0.8, 0.44, 0.3, 'cloth2', lacquer);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.034, 0.016, 0.25, [0.235 * s, 0.88, 0]), { color: lace });
    sode(p, 'cloth2', lacquer, lace);
    // Horo: the cloak on the back puffed out by the wind, in the player colour.
    p.add(Bone.Torso, 'player', ball(0.27, [0, 1.3, -0.33], [1.05, 1.15, 0.78], 9, 6));
    p.add(Bone.Torso, 'player', cyl(0.06, 0.06, 0.4, 6, [0, 1.3, -0.15], [90, 0, 0]), { color: 0xcfcfcf });
    // Hoshi kabuto with a small gold crest.
    kabuto(p, { shine: 0.6 }, lace);
    p.add(Bone.Head, 'accent', box(0.05, 0.05, 0.02, [0, 1.69, 0.16]), { shine: 0.9 });
    for (const s of [1, -1]) p.add(Bone.Head, 'accent', box(0.022, 0.16, 0.012, [0.05 * s, 1.77, 0.168], [0, 0, -20 * s]), { shine: 0.9 });
    // Yumi in the left fist, the ebira quiver at the right hip, a tachi at the left.
    const axis = unit(0, 1, 0.06);
    bow(p, Bone.ForearmL, p.gripL, axis, unit(0, -0.06, 1), yumiProfile(2.15, 0.13), [0, 10], 0.009, 0.016, { shine: 0.5 });
    const qb: V3 = [-0.24, 0.74, -0.02];
    const qm: V3 = [-0.22, 1.1, -0.14];
    p.add(Bone.Pelvis, 'cloth2', strip([qb, qm], [0.11, 0.11], 0.07, [1, 0, 0]), { shine: 0.4 });
    arrows(p, Bone.Pelvis, qm, dirOf(qb, qm), 5, 0.24);
    tachiAtHip(p, 0x1d1613, 0x8a1f18);
  },
};

export const KIBA_RAIDER: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x2a2e3a, cloth2: JP.secondary, metal: 0x33363b, wood: 0x241913, leather: 0x4f3a2a, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.35 }], hand: 'leather', thigh: 'cloth1', shin: ['metal', { shine: 0.35 }], foot: ['leather', { color: 0x2a2018 }] });
    // Light horse: a black okegawa dou with one red band, short split kusazuri, small sode.
    const dou: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.25, y0: 1.04, y1: 1.4 };
    p.add(Bone.Torso, 'cloth2', hull(dou), { shine: 0.55 });
    p.add(Bone.Torso, 'cloth2', band(dou, 1.2, 0.03), { color: JP.primary });
    ridingSkirt(p, 1.03, 0.82, 0.42, 0.29, 'cloth2', { shine: 0.5 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth2', box(0.03, 0.15, 0.14, [0.27 * s, 1.31, 0], [0, 0, 8 * s]), { shine: 0.5 });
    // Player colour: a sash across the chest under the dou cords and the small sashimono.
    p.add(Bone.Torso, 'player', box(0.07, 0.6, 0.262, [0, 1.22, 0], [0, 0, 34]));
    sashimono(p, 0.24, 0.5, -0.15, JP.accent);
    // Red lacquered jingasa with a gold mon, a hachimaki under it.
    p.add(Bone.Head, 'hair', ball(0.117, [0, 1.615, -0.02], [1, 0.92, 1.02], 7, 5));
    headband(p, 'cloth1', 0xe8dcc0, 1.645);
    p.add(Bone.Head, 'cloth2', cone(0.3, 0.13, 12, [0, 1.775, 0]), { color: JP.primary, shine: 0.55 });
    p.add(Bone.Head, 'cloth2', cyl(0.302, 0.302, 0.014, 12, [0, 1.71, 0]), { shine: 0.55 });
    p.add(Bone.Head, 'accent', disc(0.035, 0.012, 8, [0, 1.77, 0.155], [-62, 0, 0]), { shine: 0.8 });
    // Mounted yari, the butt short of the horse's flank.
    heldSpear(p, { len: 3.0, below: 0.55, r: 0.017, head: 0.3, width: 0.04, headColor: STEEL, butt: 0x33363b });
    tachiAtHip(p, 0x241913, 0x241913);
  },
};

export const AKAZONAE: VisualDef = {
  weapon: 'lance',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x7a1c16, cloth2: 0xb02a1e, metal: 0xb4bbc2, wood: 0x241913, leather: 0x4f2a1e, accent: GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['cloth2', { shine: 0.5 }], hand: 'leather', thigh: 'cloth1', shin: ['cloth2', { shine: 0.5 }], foot: ['leather', { color: 0x2a2018 }] });
    const red = { shine: 0.6 };
    const dark = { color: 0x4a100c };
    // Akazonae: every plate lacquered red, laced in dark red, the dou rimmed in gold.
    const dou: Hull = { w0: 0.34, d0: 0.24, w1: 0.405, d1: 0.26, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'cloth2', hull(dou), red);
    for (const y of [1.14, 1.24, 1.34]) p.add(Bone.Torso, 'cloth2', band(dou, y, 0.016), dark);
    p.add(Bone.Torso, 'accent', band(dou, 1.405, 0.02), { shine: 0.8 });
    ridingSkirt(p, 1.03, 0.78, 0.44, 0.3, 'cloth2', red);
    for (const s of [1, -1]) {
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.034, 0.016, 0.25, [0.235 * s, 0.86, 0]), dark);
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.15, 0.26, 0.03, [0.1 * s, 0.67, 0.085]), red);
    }
    sode(p, 'cloth2', red, 0x4a100c, 0.22);
    // Red kabuto and menpo with the tall gold horns.
    kabuto(p, { color: 0xb02a1e, shine: 0.6 }, 0x4a100c);
    p.add(Bone.Head, 'cloth2', box(0.15, 0.08, 0.06, [0, 1.535, 0.1]), red);
    for (const s of [1, -1]) {
      p.add(Bone.Head, 'accent', strip([[0.12 * s, 1.7, 0.09], [0.17 * s, 1.9, 0.08], [0.2 * s, 2.1, 0.04], [0.2 * s, 2.24, -0.03]], [0.05, 0.06, 0.045, 0.012], 0.014, [1, 0, 0]), { shine: 0.95 });
    }
    p.add(Bone.Head, 'accent', disc(0.032, 0.02, 8, [0, 1.71, 0.155]), { shine: 0.9 });
    // Sashimono in the player colour with a gold mon.
    sashimono(p, 0.34, 0.66, -0.155, GOLD, 'cloth2');
    tachiAtHip(p, 0xb02a1e, 0x241913);
    // Mounted yari as a lance: red and black lacquer bands, a long straight head.
    heldLance(p, { len: 3.3, back: 0.8, r: 0.019, bands: [0xb02a1e, 0x241913], head: 0.32, headWidth: 0.04 });
  },
};
