// Rome civil units (play-test round 8, docs/feedback8-notes.md "roman-sim contract"): Colonus (citizen),
// Explorator (scout), Impedimenta driver (supply), Mercator (merchant), Caravan driver, Scholar and
// Pontifex (priest). Wool tunics in undyed, brown and saffron tones, white togas; the player colour
// shows on belts, hat bands, cloaks, hoods, the clavi stripes of the merchant and the toga borders. The
// scout's cape, focale and gladius are the shared Roman gear (romeGear.ts).

import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO } from './body';
import { beard, brimHat, goad, gown, hair, horn, robeSleeves, shade, staff, toolSet } from './civilGear';
import { ridingSkirt } from './m2Cavalry';
import { armband, waistSash } from './m2Gear';
import { STEEL } from './m4Gear';
import { cape, focale, gladius } from './romeGear';
import { RO_BONE, RO_BRONZE, RO_HAIR, RO_SKIN } from './romeRiders';
import { ball, box, chain, cyl, dome, ring, rod, strip, type V3 } from './shapes';
import type { Parts, Slot, VisualDef } from './types';

const T = Bone.Torso;
const H = Bone.Head;
const P = Bone.Pelvis;
const STRAW = 0xc9a868;
const WOOL = 0xeee6d2;
const PARCHMENT = 0xe9dcb8;

/** Knee-length tunic skirt on the pelvis in a slot, its hem a shade darker. */
function tunicSkirt(p: Parts, slot: Slot, bottom: number, color?: number): void {
  const skirt = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: bottom, y1: 1.05 };
  p.add(P, slot, hull(skirt), { color });
  p.add(P, slot, band(skirt, bottom + 0.02, 0.03), { color: shade(color ?? 0xb0b0b0, 0.8) });
}

/**
 * Toga (or pallium) over a tunic: a broad fold from the left shoulder across the chest to the right
 * hip (the sinus), its edge in `edge` (the praetexta border), the long robe to the ankles, the hanging
 * fold down the left side.
 */
function toga(p: Parts, slot: Slot, color: number, edge: readonly [Slot, number]): void {
  p.add(T, slot, box(0.2, 0.68, 0.275, [0.01, 1.22, 0], [0, 0, -34]), { color });
  p.add(T, edge[0], box(0.055, 0.66, 0.282, [0.082, 1.165, 0], [0, 0, -34]), { color: edge[1] });
  gown(p, slot, 0.09, 0.12, { color });
  p.add(P, slot, box(0.12, 0.8, 0.05, [0.17, 0.56, 0.1], [-4, 0, 6]), { color });
  p.add(P, edge[0], box(0.045, 0.8, 0.055, [0.118, 0.56, 0.104], [-4, 0, 6]), { color: edge[1] });
}

/** Scroll held upright in the right fist: a parchment roll with wooden knobs at both ends. */
function scroll(p: Parts): void {
  const g = p.gripR;
  const c: V3 = [g[0] + 0.02, g[1] + 0.03, g[2] + 0.03];
  p.hold(Bone.ForearmR, 'cloth1', cyl(0.034, 0.034, 0.28, 7, c), { color: PARCHMENT });
  for (const s of [1, -1]) p.hold(Bone.ForearmR, 'wood', cyl(0.016, 0.016, 0.05, 5, [c[0], c[1] + 0.16 * s, c[2]]), { color: 0x5a3a22 });
  p.hold(Bone.ForearmR, 'player', cyl(0.036, 0.036, 0.03, 7, [c[0], c[1] + 0.02, c[2]]));
}

/** Lituus: an augur's staff whose head curls forward into a crook. */
function lituus(p: Parts): void {
  const top = staff(p, 1.5, 0.016, { color: 0x6a4a2a });
  const [x, y, z] = top;
  const curl: V3[] = [top, [x, y + 0.1, z], [x, y + 0.17, z + 0.03], [x, y + 0.19, z + 0.09], [x, y + 0.155, z + 0.135], [x, y + 0.1, z + 0.12], [x, y + 0.09, z + 0.075]];
  p.hold(Bone.ForearmR, 'accent', chain(curl, 0.017, 0.011, 5), { color: RO_BRONZE, shine: 0.85 });
}

// ---------------------------------------------------------------- Colonus

export const RO_CITIZEN: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0x9a7a52, cloth2: 0x6a5238, metal: 0x45464a, wood: 0x7a5a38, leather: 0x5a3a22, accent: RO_BONE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'leather' });
    // Farmer: an undyed wool tunic to the knee, belted with a cord in the player colour, a straw
    // petasos with a player colour band, leather wraps on the lower legs.
    p.add(T, 'cloth1', hull(TORSO, 0.01));
    tunicSkirt(p, 'cloth1', 0.7, 0x9a7a52);
    waistSash(p, 1.0, 0.36, 0.27, 0.06, 0.22);
    armband(p, 1, 1.28, 0.062);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'cloth2', cyl(0.062, 0.054, 0.22, 6, [0.1 * s, 0.2, 0.005]));
    hair(p);
    brimHat(p, 'leather', 0.11, 0.25, 0.08, 1.7, { color: STRAW });
    p.add(H, 'player', cyl(0.112, 0.114, 0.03, 10, [0, 1.73, 0]));
    toolSet(p, 0x7a5a38, 0x9a7a52);
  },
};

// ---------------------------------------------------------------- Explorator

export const RO_SCOUT: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0xa48a62, cloth2: 0x5a4030, metal: STEEL, wood: 0x6b4a2b, leather: 0x4a2c1a, accent: RO_BONE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Scout of the frontier: a dun tunic split for the saddle, breeches and boots, a pale focale, the
    // sagum in the player colour and a round felt pileus cap, a horn at the hip.
    p.add(T, 'cloth1', hull(TORSO, 0.012));
    ridingSkirt(p, 1.03, 0.76, 0.41, 0.29, 'cloth1');
    p.add(P, 'leather', band(PELVIS, 1.0, 0.04, 0.035));
    focale(p, ['accent', {}]);
    cape(p, { bottom: 0.98, brooch: ['metal', { color: RO_BRONZE, shine: 0.9 }] });
    hair(p);
    p.add(H, 'cloth2', cyl(0.122, 0.126, 0.1, 9, [0, 1.71, -0.01]), { color: 0x6a5a44 });
    p.add(H, 'cloth2', dome(0.122, [0, 1.76, -0.01], [1, 0.3, 1], 9, 2), { color: 0x6a5a44 });
    p.add(H, 'player', cyl(0.127, 0.127, 0.025, 9, [0, 1.68, -0.01]));
    horn(p, 0xd8c8a0);
    gladius(p, { blade: 0.56, metal: STEEL, hilt: ['wood', {}] });
  },
};

// ---------------------------------------------------------------- Impedimenta driver

export const RO_SUPPLY: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0x6a5038, cloth2: 0x8a2a20, metal: 0x45464a, wood: 0x7a5a38, leather: 0x4a2c1a, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth2', cuff: 'skin', thigh: 'skin', shin: 'leather', foot: 'leather' });
    // Muleteer of the baggage train: a red tunic under a brown paenula (the closed hooded travelling
    // cloak) with its seam down the front, the hood in the player colour down on the shoulders.
    p.add(T, 'cloth1', hull(TORSO, 0.022));
    p.add(P, 'cloth1', hull({ w0: 0.44, d0: 0.33, w1: 0.36, d1: 0.26, y0: 0.82, y1: 1.05 }));
    tunicSkirt(p, 'cloth2', 0.72, 0x8a2a20);
    p.add(T, 'cloth1', box(0.02, 0.4, 0.02, [0, 1.22, 0.136]), { color: 0x4a3828 });
    for (const y of [1.3, 1.18, 1.06]) p.add(T, 'accent', box(0.03, 0.03, 0.02, [0, y, 0.145]), { shine: 0.8 });
    p.add(T, 'player', hull({ w0: 0.48, d0: 0.33, w1: 0.2, d1: 0.18, y0: 1.28, y1: 1.47 }));
    p.add(T, 'player', strip([[0, 1.44, -0.12], [0, 1.36, -0.2], [0, 1.24, -0.2]], [0.22, 0.2, 0.06], 0.04, [1, 0, 0]), { color: 0xc0c0c0 });
    hair(p);
    beard(p, 0.12, 0.05);
    goad(p, 0.9, 0x7a5a38);
  },
};

// ---------------------------------------------------------------- Mercator

export const RO_MERCHANT: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0xc8963a, cloth2: 0x3a4a6a, metal: RO_BRONZE, wood: 0x5a3e26, leather: 0x6b3a22, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth1', shin: 'skin', foot: 'leather' });
    // Trader: a saffron tunic to the shin with two clavi stripes in the player colour, a blue pallium
    // over the left shoulder and wound round the hips, a fat purse on the belt, a staff with a bronze knob.
    p.add(T, 'cloth1', hull(TORSO, 0.012));
    tunicSkirt(p, 'cloth1', 0.42, 0xc8963a);
    for (const s of [1, -1]) {
      for (const z of [1, -1]) p.add(T, 'player', box(0.035, 0.4, 0.012, [0.07 * s, 1.23, 0.112 * z]));
      p.add(P, 'player', box(0.035, 0.6, 0.012, [0.08 * s, 0.74, 0.143], [-6, 0, 0]));
    }
    p.add(T, 'cloth2', box(0.17, 0.66, 0.27, [0.0, 1.23, 0], [0, 0, -34]));
    p.add(P, 'cloth2', hull({ w0: 0.41, d0: 0.3, w1: 0.37, d1: 0.27, y0: 0.82, y1: 0.98 }));
    p.add(T, 'cloth2', box(0.12, 0.5, 0.05, [0.18, 1.18, -0.08], [0, 0, 4]));
    p.add(P, 'leather', band(PELVIS, 1.0, 0.035, 0.05));
    p.add(P, 'leather', ball(0.06, [-0.2, 0.9, 0.09], [1, 1.2, 0.8], 6, 4));
    p.add(P, 'leather', cyl(0.025, 0.035, 0.04, 5, [-0.2, 0.98, 0.09]), { color: 0x3a2014 });
    hair(p);
    beard(p, 0.12, 0.05);
    const top = staff(p, 1.6, 0.017);
    p.hold(Bone.ForearmR, 'accent', ball(0.032, top, [1, 1, 1], 6, 4), { shine: 0.8 });
  },
};

// ---------------------------------------------------------------- Caravan driver

export const RO_CARAVAN: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0xd8ccb0, cloth2: 0x6a5238, metal: 0x45464a, wood: 0x7a5a38, leather: 0x5a3a22, accent: 0x7a6040 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'skin', shin: 'cloth2', foot: 'leather' });
    // Carter on the trade roads: a pale tunic with a leather belt, a broad felt petasos with a player
    // colour band against the sun, a player colour armband, leg wraps.
    p.add(T, 'cloth1', hull(TORSO, 0.01));
    tunicSkirt(p, 'cloth1', 0.72, 0xd8ccb0);
    p.add(P, 'leather', band(PELVIS, 1.0, 0.04, 0.035));
    armband(p, 1);
    hair(p);
    brimHat(p, 'accent', 0.11, 0.27, 0.07, 1.7);
    p.add(H, 'player', cyl(0.112, 0.114, 0.03, 10, [0, 1.725, 0]));
    goad(p, 0.9, 0x7a5a38);
  },
};

// ---------------------------------------------------------------- Scholar

export const RO_SCHOLAR: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: RO_SKIN, hair: 0x5a5048, cloth1: WOOL, cloth2: 0x6a7a88, metal: RO_BRONZE, wood: 0x5a3a22, leather: 0x4a2c1a, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Teacher in the Greek manner: a white tunic to the ankles under a blue-grey pallium wrapped over
    // the left shoulder, its border in the player colour; a long beard, a scroll in hand.
    p.add(T, 'cloth1', hull(TORSO, 0.014));
    toga(p, 'cloth2', 0x6a7a88, ['player', 0xffffff]);
    robeSleeves(p, 'cloth1', {}, 0.15);
    hair(p);
    beard(p, 0.14, 0.12);
    scroll(p);
  },
};

// ---------------------------------------------------------------- Pontifex

export const RO_PRIEST: VisualDef = {
  weapon: 'staff',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: WOOL, cloth2: WOOL, metal: RO_BRONZE, wood: 0x6a4a2a, leather: 0x4a2c1a, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
    // Pontifex at the sacrifice: the white toga praetexta with its border in the player colour, a
    // fold drawn over the head (capite velato) edged in it too, the lituus in hand.
    p.add(T, 'cloth1', hull(TORSO, 0.014));
    toga(p, 'cloth1', WOOL, ['player', 0xffffff]);
    robeSleeves(p, 'cloth1', {}, 0.15);
    hair(p);
    p.add(H, 'cloth1', ball(0.142, [0, 1.635, -0.04], [1, 1.04, 1.04], 8, 6));
    p.add(H, 'skin', box(0.14, 0.13, 0.03, [0, 1.595, 0.112]));
    p.add(H, 'player', ring(0.125, 0.022, [0, 1.625, 0.072], [-90, 0, 0], [0.95, 1.12, 1], 3, 12));
    p.add(T, 'cloth1', strip([[0, 1.6, -0.15], [0, 1.45, -0.2], [0, 1.25, -0.2]], [0.24, 0.3, 0.32], 0.03, [1, 0, 0]));
    lituus(p);
  },
};

export type RomeCivilId = 'ro_citizen' | 'ro_scout' | 'ro_supply' | 'ro_merchant' | 'ro_caravan' | 'ro_scholar' | 'ro_priest';

export const ROME_CIVIL: Record<RomeCivilId, VisualDef> = {
  ro_citizen: RO_CITIZEN,
  ro_scout: RO_SCOUT,
  ro_supply: RO_SUPPLY,
  ro_merchant: RO_MERCHANT,
  ro_caravan: RO_CARAVAN,
  ro_scholar: RO_SCHOLAR,
  ro_priest: RO_PRIEST,
};
