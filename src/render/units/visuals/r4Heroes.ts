// Round 4 heroes (docs/GDD.md section 3): one mounted hero per nation, drawn grander than a general but
// with no standard on his back, so the two never read alike. Japan: Minamoto no Yoshitsune in a Genpei
// o-yoroi laced scarlet with white rows and gold rims, very tall gold kuwagata with a gilded dragon
// flame crest between them, the horo puffed out behind him in the player colour. Egypt: Saladin in
// mail and lamellar under an Ayyubid yellow kaftan edged in gold, a gilded helmet wound in a great
// white turban, a long cape in the player colour. England: Richard the Lionheart in mail under a
// surcoat in the player colour with three gold lions, a flat-topped great helm with a gold crown and a
// gold lion crest, a long cape. Each holds his sword in the sword carry, the left hand on the reins;
// the horse comes from the mount code, and skirts that would cut into the saddle hang from the thighs.

import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, type Hull } from './body';
import { ridingSkirt } from './m2Cavalry';
import { curvedSword, scabbard, STEEL, straightSword } from './m4Gear';
import { horo } from './m5Gear';
import { along, ball, box, cone, cyl, dirOf, dome, ring, sheet, slab, strip, type V3 } from './shapes';
import type { PartOptions, Parts, Slot, VisualDef } from './types';

const T = Bone.Torso;
const H = Bone.Head;

/**
 * A long cape from the shoulders streaming back behind the saddle: a fold over the shoulders, the
 * cape itself (double sided) and a hem along its foot. Returns the cape's line (top, middle, foot).
 */
export function longCape(p: Parts, slot: Slot, opts: PartOptions, bottom: number, hem: readonly [Slot, PartOptions] | null): V3[] {
  const line: V3[] = [[0, 1.43, -0.15], [0, 1.17, -0.29], [0, bottom, -0.38]];
  p.add(T, slot, box(0.46, 0.07, 0.28, [0, 1.43, -0.02]), opts);
  p.add(T, slot, strip(line, [0.44, 0.5, 0.56], 0.025, [1, 0, 0]), { ...opts, double: true });
  if (hem) {
    const foot = line[2]!;
    p.add(T, hem[0], strip([along(foot, dirOf(foot, line[1]!), 0.05), foot], [0.575, 0.575], 0.034, [1, 0, 0]), hem[1]);
  }
  return line;
}

/** Front and back panels on the pelvis and a side panel on each thigh, in any slot (the player colour too). */
function splitPanels(p: Parts, slot: Slot, opts: PartOptions, top: number, bottom: number, w: number, d: number): void {
  const h = top - bottom;
  const y = (top + bottom) / 2;
  p.add(Bone.Pelvis, slot, box(w * 0.62, h, 0.03, [0, y, d / 2 + 0.012], [-8, 0, 0]), opts);
  p.add(Bone.Pelvis, slot, box(w * 0.62, h, 0.03, [0, y, -d / 2 - 0.012], [8, 0, 0]), opts);
  for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, slot, box(0.03, h, d * 0.8, [(w / 2 + 0.012) * s, y, 0], [0, 0, -8 * s]), opts);
}

/** Gold hem across the front and back panels of a riding skirt at height y. */
function skirtHem(p: Parts, y: number, d: number, opts: PartOptions): void {
  p.add(Bone.Pelvis, 'accent', box(0.276, 0.035, 0.034, [0, y, d / 2 + 0.016], [-8, 0, 0]), opts);
  p.add(Bone.Pelvis, 'accent', box(0.276, 0.035, 0.034, [0, y, -d / 2 - 0.016], [8, 0, 0]), opts);
}

// ---------------------------------------------------------------- Japan

const JP_SCARLET = 0xb3261e;
const JP_WHITE = 0xf2ece0;
const JP_GOLD = 0xe0b448;

/** Flame-like dragon crest (ryu-zu) between the horns, a unit outline (about 0.85 wide, 1 tall). */
const DRAGON: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.3, 0.1],
  [0.2, 0.35],
  [0.45, 0.55],
  [0.15, 0.7],
  [0.3, 1.0],
  [-0.05, 0.75],
  [-0.3, 0.9],
  [-0.15, 0.55],
  [-0.4, 0.35],
  [-0.15, 0.2],
  [-0.3, 0.05],
];

export const JP_HERO: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xdcb089, hair: 0x17130f, cloth1: 0xe8dcc0, cloth2: JP_SCARLET, metal: 0x232327, wood: 0x1d1613, leather: 0x5a3a24, accent: JP_GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.5 }], hand: 'leather', thigh: 'cloth1', shin: ['metal', { shine: 0.5 }], foot: 'leather' });
    const lace = { shine: 0.35 };
    const gold = { shine: 0.95 };
    // Aka-ito odoshi o-yoroi: the boxy dou all in scarlet lacing with white rows, gold rims top and
    // foot, a printed leather breast panel; an ivory brocade hitatare under it.
    p.add(T, 'cloth2', box(0.44, 0.4, 0.29, [0, 1.235, 0]), lace);
    for (const y of [1.12, 1.2]) p.add(T, 'cloth2', box(0.446, 0.018, 0.296, [0, y, 0]), { color: JP_WHITE });
    p.add(T, 'accent', box(0.452, 0.032, 0.302, [0, 1.43, 0]), gold);
    p.add(T, 'accent', box(0.452, 0.026, 0.302, [0, 1.045, 0]), gold);
    p.add(T, 'accent', box(0.3, 0.14, 0.02, [0, 1.345, 0.152]), { color: 0xc89a3a, shine: 0.8 });
    // Kusazuri split for the saddle, each panel with a white row.
    ridingSkirt(p, 1.03, 0.76, 0.45, 0.31, 'cloth2', lace);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', box(0.036, 0.02, 0.256, [0.24 * s, 0.84, 0]), { color: JP_WHITE });
    // Great sode, scarlet with a white row and a gold kanmuri plate along the top.
    for (const s of [1, -1]) {
      const bone = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const x = 0.315 * s;
      const tilt = 10 * s;
      const at = (y: number): V3 => [x - (y - 1.27) * Math.sin((tilt * Math.PI) / 180), y, 0];
      p.add(bone, 'cloth2', box(0.034, 0.28, 0.23, [x, 1.27, 0], [0, 0, tilt]), lace);
      p.add(bone, 'cloth2', box(0.04, 0.02, 0.236, at(1.2), [0, 0, tilt]), { color: JP_WHITE });
      p.add(bone, 'accent', box(0.044, 0.032, 0.24, at(1.4), [0, 0, tilt]), gold);
    }
    // Hoshi kabuto: a black bowl, the wide scarlet shikoro with a gold edge, scarlet turn-backs, and
    // kuwagata far taller than any general's, a gilded dragon flame rising between them.
    p.add(H, 'metal', dome(0.152, [0, 1.655, 0], [1, 0.98, 1.05], 10, 3), { shine: 0.7 });
    p.add(H, 'cloth2', sheet(0.154, 0.27, 0.16, 10, 50, 260, [0, 1.58, 0]), { ...lace, double: true });
    p.add(H, 'accent', sheet(0.156, 0.272, 0.02, 10, 50, 260, [0, 1.505, 0]), { ...gold, double: true });
    for (const s of [1, -1]) p.add(H, 'cloth2', box(0.085, 0.11, 0.02, [0.165 * s, 1.625, 0.1], [0, 40 * s, 0]), lace);
    p.add(H, 'accent', box(0.12, 0.05, 0.02, [0, 1.715, 0.158], [-12, 0, 0]), gold);
    for (const s of [1, -1]) {
      p.add(H, 'accent', strip([[0.05 * s, 1.72, 0.165], [0.1 * s, 1.88, 0.18], [0.15 * s, 2.05, 0.17], [0.19 * s, 2.2, 0.13], [0.2 * s, 2.33, 0.07]], [0.05, 0.062, 0.055, 0.038, 0.01], 0.015, [1, 0, 0]), gold);
    }
    p.add(H, 'accent', slab(DRAGON, 0.02, [0, 1.73, 0.172], [-12, 0, 0], [0.2, 0.24, 1]), gold);
    // The horo, larger than a general's, in the player colour; no banner over it.
    horo(p, 1.26, -0.37, 0.32);
    // Tachi in hand with a gold tsuba, its gilded scabbard slung at the left hip.
    curvedSword(p, 0.76, 0.08, ['accent', gold], 0x1b1715, true);
    scabbard(p, [0.2, 0.98, 0.15], [0.23, 0.82, -0.6], 0.024, ['accent', { color: 0xc89a3a, shine: 0.85 }], ['leather', { color: 0x1b1715 }], 0.2);
  },
};

// ---------------------------------------------------------------- Egypt

const EG_YELLOW = 0xd9a521;
const EG_GOLD = 0xe2bc52;
const EG_MAIL = 0x939aa2;

export const EG_HERO: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xb3825a, hair: 0x1d1712, cloth1: EG_YELLOW, cloth2: 0xf6f1e4, metal: 0xb7bec5, wood: 0x4a2a16, leather: 0x5a3a22, accent: EG_GOLD },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { color: EG_MAIL, shine: 0.5 }], hand: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    const gold = { color: EG_GOLD, shine: 0.85 };
    // Ayyubid kaftan in yellow, open at the front over a lamellar breast of steel plates, gold edges
    // down the opening, a gold collar band, gold tiraz round the upper sleeves, mail at the forearms.
    const k: Hull = { w0: 0.34, d0: 0.245, w1: 0.41, d1: 0.255, y0: 1.02, y1: 1.43 };
    p.add(T, 'cloth1', hull(k));
    p.add(T, 'metal', box(0.16, 0.36, 0.02, [0, 1.22, 0.128]), { shine: 0.75 });
    for (const y of [1.14, 1.26]) p.add(T, 'metal', box(0.162, 0.012, 0.024, [0, y, 0.128]), { color: 0x5a5c60, shine: 0.3 });
    for (const s of [1, -1]) p.add(T, 'accent', box(0.026, 0.41, 0.03, [0.092 * s, 1.225, 0.127]), gold);
    p.add(T, 'accent', band(k, 1.41, 0.04, 0.012), gold);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'accent', cyl(0.061, 0.058, 0.07, 7, [0.215 * s, 1.27, 0]), gold);
    // Skirt split for the saddle, a gold hem and a gold belt.
    ridingSkirt(p, 1.03, 0.66, 0.43, 0.31, 'cloth1');
    skirtHem(p, 0.69, 0.31, gold);
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.05, 0.06), gold);
    // Gilded helmet wound in a great white turban, a jewel at its front, the tail hanging behind,
    // a mail aventail and a dark beard.
    p.add(H, 'accent', dome(0.136, [0, 1.665, 0], [1, 1.25, 1], 10, 4), gold);
    p.add(H, 'accent', cone(0.026, 0.15, 6, [0, 1.9, 0]), gold);
    p.add(H, 'cloth2', ring(0.135, 0.066, [0, 1.67, -0.005], undefined, undefined, 5, 12));
    p.add(H, 'cloth2', ring(0.122, 0.056, [0, 1.735, -0.01], [6, 0, 0], undefined, 5, 12));
    p.add(H, 'cloth2', ring(0.098, 0.04, [0, 1.79, -0.015], [10, 0, 0], undefined, 5, 10));
    p.add(H, 'accent', ball(0.026, [0, 1.7, 0.2], [1, 1.2, 0.7], 6, 4), { color: 0x2a7a5a, shine: 0.9 });
    p.add(H, 'cloth2', box(0.08, 0.24, 0.03, [0.07, 1.55, -0.17], [14, 0, -6]));
    p.add(H, 'metal', sheet(0.13, 0.172, 0.19, 10, 40, 280, [0, 1.55, -0.005]), { color: EG_MAIL, shine: 0.45, double: true });
    p.add(H, 'hair', box(0.13, 0.085, 0.06, [0, 1.51, 0.078]));
    // A long cape in the player colour with a gold hem, clasped at the throat.
    longCape(p, 'player', {}, 0.86, ['accent', gold]);
    p.add(T, 'accent', ball(0.03, [0, 1.42, 0.13], [1, 1, 0.6], 6, 4), gold);
    // A gold-hilted scimitar in hand, its scabbard at the left hip.
    curvedSword(p, 0.78, 0.12, ['accent', gold], 0x3a2214);
    scabbard(p, [0.2, 0.98, 0.14], [0.25, 0.66, -0.55], 0.024, ['leather', { color: 0x2a1a12 }], ['accent', gold], 0.04);
  },
};

// ---------------------------------------------------------------- England

const EN_GOLD = 0xd4ae4a;
const HELM = 0xc8cfd6;

/** A lion passant (side view, head to +x), a unit outline about 1 long and 0.7 tall. */
const LION: readonly (readonly [number, number])[] = [
  [-0.5, 0],
  [-0.42, 0],
  [-0.38, 0.18],
  [0.22, 0.18],
  [0.28, 0],
  [0.36, 0],
  [0.34, 0.28],
  [0.5, 0.36],
  [0.46, 0.52],
  [0.3, 0.58],
  [0.18, 0.44],
  [-0.36, 0.44],
  [-0.46, 0.5],
  [-0.5, 0.7],
  [-0.56, 0.66],
  [-0.52, 0.4],
  [-0.48, 0.2],
];

export const EN_HERO: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xe7bd9d, hair: 0x8a5a2a, cloth1: 0x7a1414, cloth2: 0x8f969e, metal: 0x8f969e, wood: 0x5a3a22, leather: 0x3a2618, accent: EN_GOLD },
  build(p) {
    const mail = ['metal', { shine: 0.5 }] as const;
    addBody(p, { torso: mail, pelvis: mail, sleeve: mail, cuff: mail, hand: mail, thigh: mail, shin: mail, foot: mail });
    const gold = { shine: 0.9 };
    // Surcoat in the player colour over the hauberk: three gold lions on the breast, a gold border
    // at the neck, a gilded belt, the skirts split for the saddle with a gold hem.
    const coat: Hull = { w0: 0.345, d0: 0.245, w1: 0.405, d1: 0.255, y0: 1.03, y1: 1.4 };
    p.add(T, 'player', hull(coat));
    p.add(T, 'accent', band(coat, 1.385, 0.03), gold);
    for (const y of [1.27, 1.18, 1.09]) p.add(T, 'accent', slab(LION, 0.01, [0, y, 0.133], undefined, [0.13, 0.13, 1]), gold);
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.04, 0.045), gold);
    splitPanels(p, 'player', {}, 1.03, 0.72, 0.43, 0.3);
    skirtHem(p, 0.745, 0.3, gold);
    // Knee cops and gilded spurs.
    for (const s of [1, -1]) {
      const shin = s > 0 ? Bone.ShinL : Bone.ShinR;
      p.add(shin, 'metal', ball(0.066, [0.1 * s, 0.49, 0.03], [1, 1, 1], 6, 4), { color: HELM, shine: 0.95 });
      p.add(shin, 'accent', box(0.014, 0.014, 0.1, [0.1 * s, 0.06, -0.12]), gold);
    }
    // Flat-topped great helm in bright steel: a dark eye slit, a gilded brow band and nose bar, a gold
    // crown with four points round the top and a gold lion crest standing on it.
    const helm = { color: HELM, shine: 0.95 };
    p.add(H, 'metal', cyl(0.132, 0.138, 0.3, 10, [0, 1.63, 0.005]), helm);
    p.add(H, 'metal', cyl(0.132, 0.132, 0.02, 10, [0, 1.788, 0.005]), helm);
    p.add(H, 'metal', sheet(0.142, 0.142, 0.022, 10, -55, 110, [0, 1.66, 0.005]), { color: 0x0d0d0f, shine: 0, double: true });
    p.add(H, 'accent', sheet(0.142, 0.142, 0.026, 10, -70, 140, [0, 1.69, 0.005]), { ...gold, double: true });
    p.add(H, 'accent', box(0.024, 0.15, 0.012, [0, 1.565, 0.143]), gold);
    p.add(H, 'accent', ring(0.136, 0.018, [0, 1.79, 0.005], undefined, undefined, 4, 12), gold);
    for (const a of [0, 90, 180, 270]) {
      const r = (a * Math.PI) / 180;
      p.add(H, 'accent', cone(0.024, 0.07, 4, [Math.sin(r) * 0.136, 1.835, 0.005 + Math.cos(r) * 0.136]), gold);
    }
    p.add(H, 'accent', slab(LION, 0.035, [0, 1.8, 0.0], [0, -90, 0], [0.3, 0.3, 1]), gold);
    // A long cape in the player colour, a shade darker than the surcoat, hemmed in gold.
    longCape(p, 'player', { color: 0xb8b8b8 }, 0.86, ['accent', gold]);
    p.add(T, 'accent', ball(0.03, [-0.15, 1.41, 0.11], [1, 1, 0.6], 6, 4), gold);
    // An arming sword with a gilded guard, its scabbard at the left hip.
    straightSword(p, { blade: 0.82, width: 0.05, metal: STEEL, guard: 0.17, guardSlot: 'accent', guardColor: EN_GOLD, pommel: 'ball', grip: 0x2a1a12 });
    scabbard(p, [0.2, 0.96, 0.13], [0.24, 0.56, -0.6], 0.023, ['leather', {}], ['accent', gold], 0.03);
  },
};
