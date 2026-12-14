// Japan, Ancient to Gunpowder foot (docs/GDD.md sections 3 and 5.5): Hoko Spearmen and Bronze Swordsmen
// (Yayoi hemp, mizura hair, bronze), Yumi Hunters, the Sakimori Guard in tanko plate, Tachi Warriors in
// Kofun keiko lamellar, Yumi Archers, Nagae Pikemen and Samurai of the Sengoku age, and the engine crew.
// Nation look: red and black lacquer; the early ages in undyed hemp, madder and bronze.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { arrows, bow } from './gear';
import { armband, chestSash, sashimono } from './m2Gear';
import { BRONZE, curvedSword, heldShield, heldSpear, IRON, patch, quiver, rect, scabbard, selfBowProfile, STEEL, straightSword, yumiProfile } from './m4Gear';
import { ball, box, cone, cyl, dirOf, disc, dome, ring, rod, sheet, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const JP = NATIONS.japan;
const SKIN = 0xdcb089;
const HAIR = 0x17130f;
const HEMP = 0xc9b48a;
const STRAW = 0x9a8456;
const JADE = 0x4f9a6a;
const LACE = 0x8a2018;

/** Yayoi and Kofun hair: parted in the middle and tied in a loop over each ear (mizura). */
export function mizura(p: Parts): void {
  p.add(Bone.Head, 'hair', ball(0.117, [0, 1.625, -0.016], [1, 1, 1.02], 7, 5));
  for (const s of [1, -1]) {
    p.add(Bone.Head, 'hair', ring(0.034, 0.014, [0.122 * s, 1.56, 0.005], [-90, 90, 0], undefined, 3, 8));
    p.add(Bone.Head, 'hair', box(0.026, 0.07, 0.026, [0.122 * s, 1.5, 0.005]));
  }
}

/** Headband round the brow with its tied ends hanging behind. */
export function headband(p: Parts, slot: 'player' | 'cloth1' | 'cloth2' | 'accent', color?: number, y = 1.66): void {
  p.add(Bone.Head, slot, ring(0.118, 0.017, [0, y, 0], [6, 0, 0], undefined, 4, 10), { color });
  p.add(Bone.Head, slot, box(0.028, 0.13, 0.016, [0.03, y - 0.07, -0.122], [12, 0, -18]), { color });
  p.add(Bone.Head, slot, box(0.028, 0.11, 0.016, [-0.02, y - 0.06, -0.124], [12, 0, 14]), { color });
}

/** A string of beads with a jade magatama at the throat. */
function magatama(p: Parts): void {
  p.add(Bone.Torso, 'accent', ring(0.085, 0.009, [0, 1.43, 0.012], [-14, 0, 0], [1, 1, 0.8], 3, 10), { color: JADE, shine: 0.5 });
  p.add(Bone.Torso, 'accent', box(0.03, 0.04, 0.02, [0, 1.36, 0.115], [0, 0, 20]), { color: JADE, shine: 0.6 });
}

/** Hair tied in a topknot (chonmage). */
function topknot(p: Parts): void {
  p.add(Bone.Head, 'hair', ball(0.117, [0, 1.615, -0.02], [1, 0.92, 1.02], 7, 5));
  p.add(Bone.Head, 'hair', rod([0, 1.725, -0.06], [0, 1.735, 0.04], 0.018, 5));
}

/** Kantoui: a hemp cloth with a hole for the head, belted, hanging to the knee. */
function kantoui(p: Parts, hem: number, bottom = 0.64): void {
  p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.012));
  const skirt: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: bottom, y1: 1.05 };
  p.add(Bone.Pelvis, 'cloth1', hull(skirt));
  p.add(Bone.Pelvis, 'cloth1', band(skirt, bottom + 0.02, 0.03), { color: hem });
}

/** Knee ties (ashi-yui) gathering wide trousers under the knee. */
function kneeTies(p: Parts, slot: 'player' | 'cloth1' | 'cloth2', color?: number): void {
  for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, slot, cyl(0.07, 0.066, 0.04, 7, [0.1 * s, 0.44, 0]), { color });
}

/** Wide trousers (hakama) as baggy thighs gathered at the knee. */
function hakama(p: Parts, slot: 'cloth1' | 'cloth2', color?: number): void {
  for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, slot, cyl(0.1, 0.08, 0.44, 7, [0.1 * s, 0.68, 0]), { color });
}

/** Keiko: a lamellar cuirass of small iron plates in laced rows, flaring into a lamellar skirt. */
function keiko(p: Parts, plate: number, lace: number, skirtBottom: number, riding: boolean): void {
  const k: Hull = { w0: 0.34, d0: 0.24, w1: 0.41, d1: 0.26, y0: 1.02, y1: 1.43 };
  p.add(Bone.Torso, 'metal', hull(k), { color: plate, shine: 0.55 });
  for (const y of [1.1, 1.18, 1.26, 1.34]) p.add(Bone.Torso, 'leather', band(k, y, 0.014, 0.005), { color: lace });
  // Lamellar shoulder guards.
  for (const s of [1, -1]) {
    const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    p.add(bone, 'metal', box(0.13, 0.16, 0.17, [0.25 * s, 1.33, 0], [0, 0, -16 * s]), { color: plate, shine: 0.55 });
    p.add(bone, 'leather', box(0.134, 0.014, 0.174, [0.254 * s, 1.3, 0], [0, 0, -16 * s]), { color: lace });
  }
  if (riding) return;
  const skirt: Hull = { w0: 0.46, d0: 0.34, w1: 0.36, d1: 0.26, y0: skirtBottom, y1: 1.04 };
  p.add(Bone.Pelvis, 'metal', hull(skirt), { color: plate, shine: 0.55 });
  for (const y of [skirtBottom + 0.07, skirtBottom + 0.17]) p.add(Bone.Pelvis, 'leather', band(skirt, y, 0.014, 0.005), { color: lace });
}

/** Kofun visored helmet (mabizashi-tsuki kabuto): an iron bowl, a flat brim at the brow, a neck guard and a plume cup. */
function visorHelmet(p: Parts, plume: 'player' | 'cloth1', plumeColor?: number): void {
  p.add(Bone.Head, 'metal', dome(0.138, [0, 1.655, 0], [1, 0.95, 1.05], 10, 3), { shine: 0.55 });
  p.add(Bone.Head, 'metal', disc(0.2, 0.012, 10, [0, 1.655, 0.07], [90, 0, 0], [0.85, 0.65, 1]), { shine: 0.5 });
  p.add(Bone.Head, 'metal', sheet(0.14, 0.19, 0.14, 10, 70, 220, [0, 1.6, 0]), { shine: 0.5, double: true });
  for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.02, 0.12, 0.08, [0.13 * s, 1.55, 0.04], [0, 0, -6 * s]), { shine: 0.5 });
  p.add(Bone.Head, 'metal', cyl(0.03, 0.02, 0.05, 6, [0, 1.8, 0]), { shine: 0.6 });
  p.add(Bone.Head, plume, strip([[0, 1.82, 0], [0, 1.98, -0.04], [0, 2.08, -0.13]], [0.05, 0.07, 0.02], 0.02, [1, 0, 0]), { color: plumeColor, double: true });
}

// ---------------------------------------------------------------- spear line

export const HOKO_SPEAR: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: HEMP, cloth2: 0x7a6a4a, metal: BRONZE, wood: 0x6a4a2c, leather: 0x6b4a2a, accent: JADE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Yayoi levy: undyed hemp kantoui to the knee, bare arms and legs, barefoot.
    kantoui(p, 0x8a7a58);
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.03));
    // Player colour: a sash across the chest and the headband.
    chestSash(p, 1, 0.075, 0.255);
    mizura(p);
    headband(p, 'player');
    magatama(p);
    // Hoko: a socketed bronze spear head, broad leaf, on a 2.6 m shaft.
    heldSpear(p, { len: 2.6, r: 0.019, head: 0.32, width: 0.08, headColor: BRONZE });
  },
};

export const SAKIMORI_GUARD: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xd8ccb0, cloth2: 0x5e5244, metal: 0x4a4e55, wood: 0x5a3a24, leather: 0x3a2a1e, accent: 0xb8923e },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    hakama(p, 'cloth2');
    kneeTies(p, 'cloth1', 0xd8ccb0);
    // Tanko: a cuirass of riveted horizontal iron bands, a shoulder cape and a bell skirt.
    const tanko: Hull = { w0: 0.33, d0: 0.235, w1: 0.41, d1: 0.26, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'metal', hull(tanko), { shine: 0.6 });
    for (const y of [1.11, 1.19, 1.27, 1.35]) p.add(Bone.Torso, 'metal', band(tanko, y, 0.014, 0.004), { color: 0x2a2c30, shine: 0.3 });
    p.add(Bone.Torso, 'metal', hull({ w0: 0.48, d0: 0.31, w1: 0.24, d1: 0.2, y0: 1.3, y1: 1.47 }), { shine: 0.55 });
    const skirt: Hull = { w0: 0.48, d0: 0.36, w1: 0.36, d1: 0.26, y0: 0.7, y1: 1.04 };
    p.add(Bone.Pelvis, 'metal', hull(skirt), { shine: 0.55 });
    p.add(Bone.Pelvis, 'metal', band(skirt, 0.84, 0.014), { color: 0x2a2c30, shine: 0.3 });
    p.add(Bone.Pelvis, 'player', band(skirt, 1.01, 0.05, 0.012));
    // Shokaku-tsuki kabuto: a bowl with a prow like a bird's beak and a flared neck guard.
    p.add(Bone.Head, 'metal', dome(0.138, [0, 1.655, 0], [1, 1, 1.08], 10, 3), { shine: 0.6 });
    p.add(Bone.Head, 'metal', strip([[0, 1.69, 0.1], [0, 1.77, 0.15], [0, 1.83, 0.23]], [0.11, 0.05, 0], 0.03, [0, 1, 0]), { shine: 0.6 });
    p.add(Bone.Head, 'metal', sheet(0.14, 0.21, 0.13, 10, 65, 230, [0, 1.6, 0]), { shine: 0.5, double: true });
    p.add(Bone.Head, 'accent', ring(0.139, 0.008, [0, 1.66, 0], undefined, [1, 1, 1.08], 3, 12), { shine: 0.8 });
    // Small wooden hand shield painted in the player colour with black bands.
    const f = heldShield(p, { outline: rect(0.36, 0.5, 0.03), drop: 0.08, board: ['wood', {}] });
    for (const y of [-0.15, 0.15]) patch(p, f, rect(0.32, 0.04), 0, y, 0.025, 'cloth2', { color: 0x1d1d1f });
    // Iron-headed spear about 2.9 m.
    heldSpear(p, { len: 2.9, r: 0.018, head: 0.26, width: 0.05, headColor: STEEL });
  },
};

export const NAGAE_PIKE: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x26304a, cloth2: 0x2a201a, metal: 0x33363b, wood: 0x8a2a1c, leather: STRAW, accent: 0xc9a040 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.35 }], thigh: 'cloth1', shin: ['metal', { shine: 0.35 }], foot: 'leather' });
    // Okashi gusoku (loaned armour): a brown lacquered okegawa dou with the lord's mon on the chest
    // in the player colour, short kusazuri, kote and suneate.
    const dou: Hull = { w0: 0.33, d0: 0.235, w1: 0.395, d1: 0.25, y0: 1.04, y1: 1.41 };
    p.add(Bone.Torso, 'cloth2', hull(dou), { shine: 0.55 });
    p.add(Bone.Torso, 'accent', band(dou, 1.395, 0.022), { shine: 0.7 });
    p.add(Bone.Torso, 'player', disc(0.07, 0.02, 10, [0, 1.27, 0.122], [-5, 0, 0]));
    p.add(Bone.Torso, 'player', disc(0.07, 0.02, 10, [0, 1.27, -0.122], [5, 0, 0]));
    const kusa: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.8, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth2', hull(kusa), { shine: 0.5 });
    p.add(Bone.Pelvis, 'accent', band(kusa, 0.83, 0.018), { color: LACE });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth2', box(0.03, 0.15, 0.14, [0.27 * s, 1.31, 0], [0, 0, 8 * s]), { shine: 0.5 });
    // Jingasa of lacquered iron: wide and flat with a gold mon at the front.
    p.add(Bone.Head, 'cloth2', cone(0.33, 0.1, 12, [0, 1.76, 0]), { shine: 0.55 });
    p.add(Bone.Head, 'accent', cyl(0.335, 0.335, 0.014, 12, [0, 1.71, 0]), { shine: 0.7 });
    p.add(Bone.Head, 'accent', disc(0.035, 0.012, 8, [0, 1.76, 0.17], [-62, 0, 0]), { shine: 0.8 });
    p.add(Bone.Head, 'cloth1', box(0.012, 0.11, 0.012, [0.1, 1.62, 0.03], [0, 0, 8]), { color: 0xd8ccb0 });
    // Nobori-style sashimono: tall, narrow, in the player colour with a black head band.
    sashimono(p, 0.22, 0.86, -0.15, 0xffffff);
    p.add(Bone.Torso, 'cloth2', box(0.224, 0.08, 0.018, [0, 1.62 + 0.86 - 0.04, -0.212]), { double: true });
    // Nagae yari: about 5.4 m, the shaft lacquered vermilion, a slim straight head and an iron butt.
    heldSpear(p, { len: 5.4, r: 0.018, head: 0.26, width: 0.036, headColor: STEEL, butt: IRON });
  },
};

// ---------------------------------------------------------------- shock line

export const BRONZE_SWORD: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x8c4a34, cloth2: HEMP, metal: BRONZE, wood: 0x4a3020, leather: 0x6b4a2a, accent: JADE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Yayoi warrior: a madder-dyed kantoui with a hemp hem, bare limbs, a leather belt in the player colour.
    kantoui(p, HEMP, 0.66);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.035));
    p.add(Bone.Pelvis, 'player', box(0.06, 0.24, 0.02, [0.12, 0.86, 0.15], [8, 0, 6]), { color: 0xd0d0d0 });
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, 'leather', cyl(0.05, 0.046, 0.12, 6, [0.215 * s, 0.95, 0]));
    mizura(p);
    headband(p, 'cloth2', 0xe8dcc0);
    magatama(p);
    // Tall wooden shield with the player colour face, black lacquered bands and a sawtooth row.
    const f = heldShield(p, { outline: rect(0.36, 0.6, 0.02), drop: 0.12, board: ['wood', {}] });
    for (const y of [-0.22, 0.22]) patch(p, f, rect(0.3, 0.04), 0, y, 0.025, 'cloth2', { color: 0x1d1d1f });
    for (let i = 0; i < 4; i++) patch(p, f, [[-0.04, 0], [0.04, 0], [0, 0.07]], -0.12 + i * 0.08, -0.02, 0.025, 'cloth2', { color: 0x1d1d1f });
    // Bronze leaf sword.
    straightSword(p, { blade: 0.52, width: 0.055, leaf: true, metal: BRONZE, guard: 0.09, guardSlot: 'metal', guardColor: BRONZE, pommel: 'ball', grip: 0x3a2a1a });
  },
};

export const TACHI_WARRIOR: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xd8ccb0, cloth2: 0x6a5a48, metal: 0x4a4e55, wood: 0x2a1c15, leather: 0x3a2a1e, accent: 0xc9a040 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.4 }], thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    hakama(p, 'cloth1');
    kneeTies(p, 'player');
    // Keiko lamellar to mid thigh, laced in red, and the waist sash in the player colour.
    keiko(p, 0x4a4e55, LACE, 0.74, false);
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.05, 0.065));
    visorHelmet(p, 'player');
    // Ring-pommel tachi in hand, the scabbard hung at the left hip.
    straightSword(p, { blade: 0.78, width: 0.042, metal: STEEL, guard: 0.07, guardSlot: 'accent', pommel: 'ring', grip: 0x2a1c15 });
    scabbard(p, [0.21, 0.96, 0.13], [0.24, 0.62, -0.58], 0.022, ['wood', { color: 0x2a1c15, shine: 0.4 }], ['accent', { shine: 0.8 }], 0.04);
  },
};

export const SAMURAI: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x3a2a3e, cloth2: JP.secondary, metal: 0x2e3034, wood: 0x1b1715, leather: 0x4f3a2a, accent: 0xd6aa45 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.45 }], hand: 'leather', thigh: 'cloth1', shin: ['metal', { shine: 0.45 }], foot: ['leather', { color: 0x2a2018 }] });
    const lacquer = { shine: 0.6 };
    const red = { color: JP.primary };
    // Tosei gusoku: a smooth black nimai dou laced red at the top, kusazuri, sode, haidate.
    const dou: Hull = { w0: 0.34, d0: 0.24, w1: 0.405, d1: 0.26, y0: 1.03, y1: 1.42 };
    p.add(Bone.Torso, 'cloth2', hull(dou), lacquer);
    p.add(Bone.Torso, 'cloth2', band(dou, 1.36, 0.03), red);
    p.add(Bone.Torso, 'cloth2', band(dou, 1.3, 0.016), red);
    p.add(Bone.Torso, 'accent', band(dou, 1.405, 0.02), { shine: 0.8 });
    const kusa: Hull = { w0: 0.44, d0: 0.32, w1: 0.36, d1: 0.26, y0: 0.76, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth2', hull(kusa), lacquer);
    for (const y of [0.8, 0.9]) p.add(Bone.Pelvis, 'cloth2', band(kusa, y, 0.018), red);
    for (const s of [1, -1]) {
      const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      p.add(bone, 'cloth2', box(0.03, 0.2, 0.17, [0.29 * s, 1.3, 0], [0, 0, 9 * s]), lacquer);
      for (const y of [1.34, 1.26]) p.add(bone, 'cloth2', box(0.036, 0.016, 0.176, [0.29 * s - (y - 1.3) * 0.16 * s, y, 0], [0, 0, 9 * s]), red);
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.15, 0.24, 0.03, [0.1 * s, 0.66, 0.085]), lacquer);
    }
    // Kabuto: black bowl, flared shikoro, turn-backs, a red menpo and a great gold crescent.
    p.add(Bone.Head, 'metal', dome(0.15, [0, 1.655, 0], [1, 0.98, 1.05], 10, 3), { shine: 0.6 });
    p.add(Bone.Head, 'metal', sheet(0.152, 0.25, 0.13, 10, 50, 260, [0, 1.6, 0]), { shine: 0.5, double: true });
    p.add(Bone.Head, 'cloth2', sheet(0.154, 0.252, 0.016, 10, 50, 260, [0, 1.538, 0]), { ...red, double: true });
    for (const s of [1, -1]) p.add(Bone.Head, 'metal', box(0.07, 0.08, 0.016, [0.155 * s, 1.62, 0.1], [0, 40 * s, 0]), { shine: 0.5 });
    p.add(Bone.Head, 'cloth1', box(0.15, 0.08, 0.06, [0, 1.535, 0.1]), { color: 0x8c1f18, shine: 0.4 });
    const moon: V3[] = [];
    const widths: number[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = ((i - 4) / 4) * 1.3;
      moon.push([0.27 * Math.sin(a), 1.72 + 0.2 * (1 - Math.cos(a)), 0.165]);
      widths.push(0.05 * Math.cos((a / 1.3) * 1.5));
    }
    p.add(Bone.Head, 'accent', strip(moon, widths, 0.012, [0, 1, 0]), { shine: 0.95 });
    p.add(Bone.Head, 'accent', disc(0.03, 0.02, 8, [0, 1.71, 0.155]), { shine: 0.9 });
    // Sashimono in the player colour with a pale mon.
    sashimono(p, 0.32, 0.7, -0.155, JP.accent);
    // Daisho at the left hip, the katana drawn.
    scabbard(p, [0.2, 0.98, 0.15], [0.23, 0.82, -0.55], 0.021, ['cloth2', { shine: 0.5 }], ['accent', { color: 0x1b1715 }], 0.04);
    scabbard(p, [0.21, 0.94, 0.12], [0.24, 0.84, -0.32], 0.02, ['cloth2', { shine: 0.5 }], ['accent', { color: 0x1b1715 }], 0.14);
    curvedSword(p, 0.8, 0.062, ['accent', { color: 0xb08935, shine: 0.8 }], 0x1b1715, true);
  },
};

// ---------------------------------------------------------------- archers

export const YUMI_HUNTER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: HEMP, cloth2: 0x8a6a46, metal: BRONZE, wood: 0x6a4a2a, leather: 0x7a5a3a, accent: JADE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'cloth2', foot: 'leather' });
    // Hunter: hemp kantoui under a deer-hide vest, hide leggings, the player colour quiver strap and headband.
    kantoui(p, 0x8a7a58, 0.7);
    const vest: Hull = { w0: 0.33, d0: 0.235, w1: 0.4, d1: 0.255, y0: 1.06, y1: 1.43 };
    p.add(Bone.Torso, 'cloth2', hull(vest));
    for (const at of [[0.08, 1.3, 0.128], [-0.06, 1.18, 0.128], [0.1, 1.12, -0.128], [-0.05, 1.32, -0.128]] as V3[]) p.add(Bone.Torso, 'cloth1', box(0.04, 0.03, 0.01, at), { color: 0xe8dcc0 });
    p.add(Bone.Torso, 'player', box(0.06, 0.66, 0.268, [0, 1.23, 0], [0, 0, 36]));
    mizura(p);
    headband(p, 'player');
    // Yugi: a tall box quiver on the back, arrows over the right shoulder.
    quiver(p, Bone.Torso, [0.08, 0.98, -0.17], [-0.08, 1.46, -0.2], 0.055, 'leather', {}, 5);
    // Short self bow about 1.35 m.
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), selfBowProfile(1.35, 0.13), [0, 8], 0.009, 0.017);
  },
};

export const YUMI_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xe2d8c0, cloth2: 0x5a5048, metal: 0x4a4e55, wood: 0x2a1c15, leather: 0x5a4330, accent: 0xc9a040 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth2', foot: ['leather', { color: STRAW }] });
    // Ritsuryo archer: pale hemp robe and hakama, a light lamellar vest laced in the player colour.
    hakama(p, 'cloth1');
    kneeTies(p, 'cloth2');
    const vest: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.25, y0: 1.04, y1: 1.4 };
    p.add(Bone.Torso, 'metal', hull(vest), { shine: 0.5 });
    for (const y of [1.12, 1.22, 1.32]) p.add(Bone.Torso, 'player', band(vest, y, 0.02, 0.005));
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.35, d1: 0.25, y0: 0.82, y1: 1.04 };
    p.add(Bone.Pelvis, 'metal', hull(skirt), { shine: 0.5 });
    p.add(Bone.Pelvis, 'player', band(skirt, 0.86, 0.02, 0.005));
    p.add(Bone.ForearmL, 'leather', cyl(0.052, 0.046, 0.13, 6, [0.215, 0.95, 0]));
    topknot(p);
    headband(p, 'player', undefined, 1.67);
    // Long asymmetric yumi, gripped a third of the way up.
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.1), unit(0, -0.1, 1), yumiProfile(2.1, 0.12), [0, 10], 0.009, 0.016, { shine: 0.5 });
    // Yebira at the right hip.
    const qb: V3 = [-0.215, 0.64, -0.03];
    const qm: V3 = [-0.185, 1.04, -0.14];
    p.add(Bone.Pelvis, 'cloth2', strip([qb, qm], [0.11, 0.11], 0.07, [1, 0, 0]), { shine: 0.3 });
    arrows(p, Bone.Pelvis, qm, dirOf(qb, qm), 5, 0.24);
  },
};

// ---------------------------------------------------------------- siege engine crew

export const JP_ENGINE_CREW: VisualDef = {
  weapon: 'crew',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0x3a4a6a, cloth2: 0x2a2620, metal: 0x45464a, wood: 0x8a6a44, leather: STRAW, accent: 0xe8dcc0 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'accent', foot: 'leather' });
    // Laborer: indigo hanten to the hips over dark momohiki, white leg wraps, straw sandals.
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.37, d0: 0.27, w1: 0.34, d1: 0.24, y0: 0.84, y1: 1.05 }));
    p.add(Bone.Torso, 'accent', box(0.05, 0.3, 0.02, [0.03, 1.3, 0.118], [0, 0, -30]));
    p.add(Bone.Torso, 'accent', box(0.05, 0.22, 0.02, [-0.04, 1.33, 0.114], [0, 0, 30]));
    // Player colour: hachimaki, obi and an armband.
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.07, 0.035));
    armband(p, 1);
    topknot(p);
    headband(p, 'player', undefined, 1.665);
    // A coil of straw rope over the left shoulder and a wooden mallet in the obi at the back.
    p.add(Bone.Torso, 'leather', box(0.07, 0.62, 0.272, [0, 1.24, 0], [0, 0, -34]), { color: 0xb09a6a });
    for (const t of [-0.2, 0, 0.2]) p.add(Bone.Torso, 'leather', box(0.08, 0.02, 0.28, [0.56 * t, 1.24 + 0.83 * t, 0], [0, 0, -34]), { color: 0x8a7650 });
    const m0: V3 = [-0.1, 0.98, -0.13];
    const m1: V3 = [-0.17, 0.66, -0.16];
    p.add(Bone.Pelvis, 'wood', rod(m0, m1, 0.015, 5));
    p.add(Bone.Pelvis, 'wood', rod([m0[0] - 0.08, m0[1] + 0.04, m0[2]], [m0[0] + 0.08, m0[1] + 0.04, m0[2]], 0.045, 7), { color: 0x6a4a2a });
  },
};
