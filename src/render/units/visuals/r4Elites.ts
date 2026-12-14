// Round 4 elite squads (docs/GDD.md section 3): Iga Shinobi, Kushite Archers and Knights Templar.
// Shinobi: light dark-indigo garb, a hood and face mask with only the eyes showing, leg wraps and tabi,
// a short straight blade in hand and its empty scabbard across the back; the owner reads from a
// headband and a sash in the player colour. Kushite Archers: bowmen of the Kushite pharaohs, dark
// skinned, in a padded linen corslet and a red ochre kilt with a leopard apron, gold armlets and
// collar, a tall feather in a player colour headband, a long self bow and a quiver on the back.
// Knights Templar: mail under a white surcoat and white mantle with the red cross, a flat-topped great
// helm with a cord in the player colour, a small white heater shield with a red cross on a player
// colour rim, and a lance striped black and white (the Beauseant) with a player colour pennon.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { broadCollar } from './civilGear';
import { bow } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { heldLance, waistSash } from './m2Gear';
import { armlets } from './m4Egypt';
import { limbRings, quiver, rect, selfBowProfile, shinRadius, straightSword } from './m4Gear';
import { ropeCoil } from './m5Gear';
import { longCape } from './r4Heroes';
import { along, ball, box, cyl, dirOf, perp, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const T = Bone.Torso;
const H = Bone.Head;

// ---------------------------------------------------------------- Iga Shinobi

const INDIGO = 0x23283a;
const CHARCOAL = 0x2a2a2e;

/** Four-pointed throwing star, a unit outline. */
const SHURIKEN: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.2, 0.2],
  [1, 0],
  [0.2, -0.2],
  [0, -1],
  [-0.2, -0.2],
  [-1, 0],
  [-0.2, 0.2],
];

export const JP_SHINOBI: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: { skin: 0xdcb089, hair: 0x17130f, cloth1: INDIGO, cloth2: CHARCOAL, metal: 0x9aa1a8, wood: 0x1b1715, leather: 0x2e2620, accent: 0x5a5c60 },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth2', hand: 'cloth2', thigh: 'cloth1', shin: 'cloth2', foot: ['cloth2', { color: 0x18181c }] });
    // A loose jacket with a crossed lapel, baggy trousers, leg wraps bound in darker bands.
    p.add(T, 'cloth1', hull(TORSO, 0.012));
    p.add(T, 'cloth2', box(0.05, 0.32, 0.02, [0.03, 1.29, 0.118], [0, 0, -25]));
    for (const s of [1, -1]) {
      p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth1', cyl(0.094, 0.074, 0.44, 7, [0.1 * s, 0.68, 0]));
      limbRings(p, s > 0 ? Bone.ShinL : Bone.ShinR, 0.1 * s, [0.38, 0.22], shinRadius, 'cloth1', { color: 0x15161c }, 0.03);
    }
    // Hood and mask over the whole head, an eye slit in the skin tone, a flap over the neck behind.
    p.add(H, 'cloth1', ball(0.126, [0, 1.62, 0], [1, 1.08, 1.1], 8, 6));
    p.add(H, 'skin', sheet(0.142, 0.142, 0.032, 8, -45, 90, [0, 1.625, 0]), { double: true });
    p.add(H, 'cloth1', box(0.11, 0.16, 0.03, [0, 1.5, -0.125], [12, 0, 0]));
    // Player colour: a headband tied over the hood, its ends hanging behind, and the waist sash.
    p.add(H, 'player', ring(0.12, 0.016, [0, 1.69, 0], [6, 0, 0], [1, 1, 1.08], 4, 10));
    p.add(H, 'player', box(0.026, 0.14, 0.014, [0.03, 1.62, -0.148], [14, 0, -18]));
    p.add(H, 'player', box(0.026, 0.12, 0.014, [-0.02, 1.63, -0.15], [14, 0, 14]));
    waistSash(p, 1.0, 0.34, 0.25, 0.07, 0.24);
    // A short straight blade with a square guard; its empty scabbard across the back, the mouth over
    // the right shoulder; a shuriken in the sash, a pouch and a grappling cord at the hips.
    straightSword(p, { blade: 0.6, width: 0.036, metal: 0x9aa1a8, guard: 0.075, guardSlot: 'accent', guardColor: 0x1a1a1c, pommel: 'ball', grip: 0x1a1a1c });
    p.add(T, 'wood', rod([0.13, 0.98, -0.15], [-0.15, 1.56, -0.17], 0.021, 5, 0.019), { color: 0x141416, shine: 0.4 });
    p.add(Bone.Pelvis, 'metal', slab(SHURIKEN, 0.006, [-0.07, 1.0, 0.13], [0, 0, 20], [0.045, 0.045, 1]), { color: 0x6c7077, shine: 0.8 });
    p.add(Bone.Pelvis, 'leather', box(0.1, 0.1, 0.06, [0.235, 0.9, 0.06], [0, 0, 6]));
    ropeCoil(p, 0x5a4a32);
  },
};

// ---------------------------------------------------------------- Kushite Archers

const KUSH_SKIN = 0x4a2e20;
const OCHRE = 0xa8442a;
const KUSH_GOLD = 0xe0b448;

export const EG_KUSHITE_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: KUSH_SKIN, hair: 0x0e0a08, cloth1: OCHRE, cloth2: 0xd8c8a0, metal: 0xb4874a, wood: 0x5a3a20, leather: 0x6a4a2a, accent: KUSH_GOLD },
  build(p) {
    addBody(p, { torso: 'cloth2', pelvis: 'cloth1', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: ['leather', { color: 0xa07a4a }] });
    // Padded linen corslet, quilted in darker rows, with a gold and lapis broad collar over it.
    const c: Hull = { w0: 0.32, d0: 0.215, w1: 0.4, d1: 0.245, y0: 1.02, y1: 1.43 };
    p.add(T, 'cloth2', hull(c));
    for (const y of [1.12, 1.24]) p.add(T, 'cloth2', band(c, y, 0.014, 0.004), { color: 0x9a8a62 });
    broadCollar(p, KUSH_GOLD, NATIONS.egypt.secondary);
    // Red ochre kilt with a gold hem and a leopard skin apron, a player colour belt and sash end.
    const k: Hull = { w0: 0.4, d0: 0.29, w1: 0.33, d1: 0.225, y0: 0.68, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(k));
    p.add(Bone.Pelvis, 'accent', band(k, 0.7, 0.03), { shine: 0.7 });
    p.add(Bone.Pelvis, 'leather', strip([[0, 0.99, 0.13], [0, 0.7, 0.17]], [0.17, 0.13], 0.024, [1, 0, 0]), { color: 0xc8913c });
    for (const [x, y] of [[0.03, 0.9], [-0.03, 0.78]] as const) p.add(Bone.Pelvis, 'hair', box(0.035, 0.035, 0.012, [x, y, 0.144 + (0.99 - y) * 0.138], [0, 0, 20]), { color: 0x2a1c12 });
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.06, 0.04));
    p.add(Bone.Pelvis, 'player', box(0.07, 0.3, 0.02, [-0.13, 0.84, 0.16], [-8, 0, -6]), { color: 0xd0d0d0 });
    // Gold armlets and bracelets, gold earrings.
    armlets(p, 'accent', { shine: 0.85 });
    for (const s of [1, -1]) p.add(H, 'accent', ball(0.016, [0.105 * s, 1.56, 0.0], [1, 1, 1], 5, 4), { shine: 0.9 });
    // Close-cropped hair, a player colour headband with a tall ostrich feather and a shorter ochre one.
    p.add(H, 'hair', ball(0.119, [0, 1.63, -0.012], [1, 0.95, 1.04], 7, 5));
    p.add(H, 'player', ring(0.121, 0.017, [0, 1.655, 0], [6, 0, 0], undefined, 4, 10));
    p.add(H, 'cloth2', strip([[0.02, 1.68, -0.1], [0.03, 1.86, -0.12], [0.05, 2.04, -0.16]], [0.035, 0.06, 0.018], 0.012, [1, 0, 0]), { color: 0xf2eee4, double: true });
    p.add(H, 'cloth1', strip([[-0.03, 1.68, -0.1], [-0.05, 1.8, -0.13], [-0.08, 1.9, -0.18]], [0.03, 0.045, 0.012], 0.012, [1, 0, 0]), { color: 0xc0582e, double: true });
    // Quiver on the back on a strap from the right shoulder, gold banded; a long self bow in the left fist.
    p.add(T, 'leather', box(0.04, 0.64, 0.27, [0, 1.23, 0], [0, 0, 36]));
    quiver(p, T, [0.1, 0.98, -0.17], [-0.06, 1.46, -0.2], 0.05, 'leather', { color: 0x8a5a32 }, 5, ['accent', { shine: 0.8 }]);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), selfBowProfile(1.5, 0.1), [0, 8], 0.009, 0.018, { color: 0x4a2e18 });
  },
};

// ---------------------------------------------------------------- Knights Templar

const WHITE = 0xf2efe6;
const CROSS = 0xb3201a;
const MAIL = 0x8a9198;
const HELM = 0xbfc6cd;

/** Small heater shield, a unit outline (about 1 wide, 1.3 tall). */
const HEATER: readonly (readonly [number, number])[] = [
  [-0.5, 0.62],
  [0.5, 0.62],
  [0.5, 0.12],
  [0.4, -0.28],
  [0.2, -0.55],
  [0, -0.7],
  [-0.2, -0.55],
  [-0.4, -0.28],
  [-0.5, 0.12],
];

export const EN_TEMPLAR: VisualDef = {
  weapon: 'lance',
  shield: true,
  palette: { skin: 0xe7bd9d, hair: 0x4a3020, cloth1: WHITE, cloth2: CROSS, metal: MAIL, wood: 0xd8c8a2, leather: 0x3a2618, accent: 0x55575c },
  build(p) {
    const mail = ['metal', { shine: 0.5 }] as const;
    addBody(p, { torso: mail, pelvis: mail, sleeve: mail, cuff: mail, hand: mail, thigh: mail, shin: mail, foot: mail });
    // White surcoat over the hauberk, the red cross on the breast, a leather belt, split for the saddle.
    const tab: Hull = { w0: 0.34, d0: 0.24, w1: 0.4, d1: 0.25, y0: 1.03, y1: 1.4 };
    p.add(T, 'cloth1', hull(tab));
    p.add(T, 'cloth2', box(0.06, 0.3, 0.012, [0, 1.22, 0.129]));
    p.add(T, 'cloth2', box(0.24, 0.06, 0.012, [0, 1.27, 0.129]));
    p.add(T, 'leather', band(tab, 1.06, 0.035));
    ridingSkirt(p, 1.03, 0.72, 0.42, 0.3, 'cloth1');
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'accent', box(0.014, 0.014, 0.1, [0.1 * s, 0.06, -0.12]), { shine: 0.6 });
    // The white mantle with the red cross on its back.
    const line = longCape(p, 'cloth1', {}, 0.86, null);
    const d = dirOf(line[0]!, line[1]!);
    const out = perp(d, [0, 0.46, -0.89]);
    const mid = along(along(line[0]!, d, 0.15), out, 0.016);
    p.add(T, 'cloth2', strip([along(mid, d, -0.11), along(mid, d, 0.13)], [0.065, 0.065], 0.012, [1, 0, 0]));
    p.add(T, 'cloth2', strip([[-0.12, mid[1], mid[2]], [0.12, mid[1], mid[2]]], [0.065, 0.065], 0.012, d));
    // Flat-topped great helm: a dark eye slit, an iron brow band and nose bar forming a cross, a cord
    // in the player colour round the crown.
    const helm = { color: HELM, shine: 0.9 };
    p.add(H, 'metal', cyl(0.132, 0.138, 0.3, 10, [0, 1.63, 0.005]), helm);
    p.add(H, 'metal', cyl(0.132, 0.132, 0.02, 10, [0, 1.788, 0.005]), helm);
    p.add(H, 'metal', sheet(0.142, 0.142, 0.022, 10, -55, 110, [0, 1.66, 0.005]), { color: 0x0d0d0f, shine: 0, double: true });
    p.add(H, 'accent', sheet(0.141, 0.141, 0.03, 10, -70, 140, [0, 1.69, 0.005]), { shine: 0.6, double: true });
    p.add(H, 'accent', box(0.024, 0.16, 0.012, [0, 1.565, 0.143]), { shine: 0.6 });
    p.add(H, 'player', ring(0.136, 0.016, [0, 1.75, 0.005], undefined, undefined, 4, 12));
    // Small heater shield on the left arm: a player colour rim, a white face, the red cross on it.
    const gl = p.gripL;
    const c: V3 = [gl[0] + 0.03, gl[1] - 0.05, gl[2] + 0.05];
    const yaw = 12;
    const fs = Math.sin((yaw * Math.PI) / 180);
    const fc = Math.cos((yaw * Math.PI) / 180);
    const at = (x: number, y: number, dz: number): V3 => [c[0] + x * fc + dz * fs, c[1] + y, c[2] - x * fs + dz * fc];
    p.hold(Bone.ForearmL, 'player', slab(HEATER, 0.03, c, [0, yaw, 0], [0.32, 0.32, 1]));
    p.hold(Bone.ForearmL, 'cloth1', slab(HEATER, 0.012, at(0, 0.004, 0.02), [0, yaw, 0], [0.28, 0.28, 1]));
    p.hold(Bone.ForearmL, 'cloth2', slab(rect(0.04, 0.3), 0.008, at(0, -0.01, 0.028), [0, yaw, 0]));
    p.hold(Bone.ForearmL, 'cloth2', slab(rect(0.22, 0.04), 0.008, at(0, 0.07, 0.028), [0, yaw, 0]));
    // Sword in its scabbard at the left hip.
    p.add(Bone.Pelvis, 'leather', rod([0.21, 0.95, 0.12], [0.24, 0.5, -0.45], 0.024, 5, 0.02));
    p.add(Bone.Pelvis, 'accent', box(0.16, 0.02, 0.03, [0.21, 0.97, 0.13]), { shine: 0.6 });
    // Lance striped black and white like the Beauseant, a steel vamplate, a player colour pennon.
    heldLance(p, { len: 3.8, back: 0.95, r: 0.024, bands: [0x1a1a1a, WHITE], vamplate: true, head: 0.24, headWidth: 0.05, pennon: true });
  },
};

