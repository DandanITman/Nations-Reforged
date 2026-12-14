// Rome, late Roman and Byzantine foot (play-test round 8, docs/feedback8-notes.md "roman-sim contract"):
// Palatini of the late field army in mail and ridge helmets behind big oval shields painted like the
// Notitia Dignitatum; Byzantine Skoutatoi in the klibanion with the kontarion; Menavlatoi in heavy
// lamellar with the menavlion and a kite shield; the Varangian Guard with the Dane axe, a round shield
// and the red cloak; Toxotai with the short composite bow; and the hand-gunners of the last age.
// Nation look: deep imperial red, gold and bone, with bronze fittings. Gear is in romeLateGear.ts.

import { Bone } from '../rig';
import { addBody, band, hull, TORSO, type Hull } from './body';
import { roundShield } from './gear';
import { shoulderCloak } from './m4England';
import { cingulum, HAIR, SKIN } from './romeGear';
import { chestSash, flask, heldGun, waistSash } from './m2Gear';
import { daneAxe, heldSpear, IRON, limbRings, quiver, shinRadius, STEEL, straightSword } from './m4Gear';
import {
  aventail,
  WOOL,
  compositeBow,
  conicalHelmet,
  curvedShield,
  GILT,
  kiteColumns,
  LAMELLAR,
  lamellar,
  MAIL,
  ovalColumns,
  RED_CLOTH,
  ridgeHelmet,
  RO_BRONZE,
  roundShieldRing,
  shieldBar,
  shieldBoss,
  shieldEdge,
  shieldRing,
  shortBeard,
  shoulderGuards,
  spangenhelm,
  touphion,
} from './romeLateGear';
import { ball, box, cyl, dome, ring, rod } from './shapes';
import type { Parts, VisualDef } from './types';

export type RomeLateId = 'ro_palatinus' | 'ro_skoutatos' | 'ro_menavlatos' | 'ro_varangian' | 'ro_toxotes' | 'ro_handgunner';

const mail = { color: MAIL, shine: 0.45 };
const gilt = { color: GILT, shine: 0.85 };

/** Boots to below the knee: a leather cuff on each shin over the leg. */
function bootTops(p: Parts, y: number): void {
  limbRings(p, Bone.ShinL, 0.1, [y], shinRadius, 'leather', {}, 0.035);
  limbRings(p, Bone.ShinR, -0.1, [y], shinRadius, 'leather', {}, 0.035);
}

/** Late Roman belt: leather with a gilt band of plates, no apron (romeGear cingulum). */
const belt = (p: Parts, h: Hull, y: number): void => cingulum(p, h, { y, strips: 0, metal: ['accent', gilt] });

// ---------------------------------------------------------------- shock line

export const PALATINUS: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: WOOL, cloth2: 0x5c4a3c, metal: STEEL, wood: 0x6a4a2c, leather: 0x3a2a1c, accent: GILT },
  build(p) {
    addBody(p, { torso: ['metal', mail], pelvis: ['metal', mail], sleeve: ['metal', mail], cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Field army soldier: a mail shirt to mid thigh over a bone tunic whose long sleeves and red
    // banded hem show, dark trousers and closed shoes, the cingulum with gilt fittings.
    const tunic: Hull = { w0: 0.43, d0: 0.32, w1: 0.38, d1: 0.28, y0: 0.62, y1: 0.72 };
    p.add(Bone.Pelvis, 'cloth1', hull(tunic));
    p.add(Bone.Pelvis, 'cloth2', band(tunic, 0.645, 0.03), { color: RED_CLOTH });
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.34, d1: 0.24, y0: 0.68, y1: 1.04 };
    p.add(Bone.Pelvis, 'metal', hull(skirt), mail);
    belt(p, skirt, 0.99);
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, 'cloth2', cyl(0.048, 0.044, 0.03, 6, [0.215 * s, 0.9, 0]), { color: RED_CLOTH });
    // Ridge helmet with a small crest in the player colour.
    p.add(Bone.Head, 'hair', ball(0.118, [0, 1.62, -0.02], [1, 1, 1.04], 7, 5));
    ridgeHelmet(p, ['player', {}]);
    // Big curved oval shield: the face in the player colour, a gilt outer ring and a bone inner ring
    // round the bronze boss, as the Notitia shows the palatine units; a bronze rim.
    const f = curvedShield(p, { cols: ovalColumns(0.66, 1.06, 13), drop: 0.2, bend: 0.09, board: ['metal', { color: RO_BRONZE, shine: 0.6 }], face: 0.93 });
    shieldRing(p, f, 0, 0.215, 0.255, 'accent', gilt);
    shieldRing(p, f, 0, 0.1, 0.13, 'cloth1', {});
    shieldBoss(p, f, 0, 0.075, 'metal', { color: RO_BRONZE, shine: 0.9 });
    // Spatha: a long straight blade, a small gilt guard and pommel.
    straightSword(p, { blade: 0.8, width: 0.048, metal: STEEL, guard: 0.1, guardSlot: 'accent', guardColor: GILT, pommel: 'ball', grip: 0x3a2a1c });
  },
};

export const VARANGIAN: VisualDef = {
  weapon: 'polearm',
  shield: true,
  palette: { skin: 0xe7bd9d, hair: 0xb08a4a, cloth1: 0x3a4a6a, cloth2: 0x6a5a46, metal: 0x9aa1a8, wood: 0x7a5a38, leather: 0x4f3420, accent: GILT },
  build(p) {
    addBody(p, { torso: ['metal', mail], pelvis: ['metal', mail], sleeve: ['metal', mail], cuff: 'cloth1', thigh: 'cloth2', shin: 'cloth2', foot: 'leather' });
    // Norse guardsman of the emperor: a long mail byrnie to the knee over a blue tunic, leg wraps, a
    // gilt belt, the red cloak pinned at the shoulder.
    p.add(Bone.Pelvis, 'cloth1', hull({ w0: 0.44, d0: 0.33, w1: 0.38, d1: 0.28, y0: 0.53, y1: 0.62 }));
    const skirt: Hull = { w0: 0.44, d0: 0.32, w1: 0.34, d1: 0.24, y0: 0.58, y1: 1.04 };
    p.add(Bone.Pelvis, 'metal', hull(skirt), mail);
    belt(p, skirt, 1.0);
    limbRings(p, Bone.ShinL, 0.1, [0.4, 0.31, 0.22], shinRadius, 'cloth2', { color: 0xd8ccb0 }, 0.03);
    limbRings(p, Bone.ShinR, -0.1, [0.4, 0.31, 0.22], shinRadius, 'cloth2', { color: 0xd8ccb0 }, 0.03);
    shoulderCloak(p, 'cloth2', { color: RED_CLOTH }, 0.74);
    // Conical nasal helmet over a mail coif, a long fair beard.
    aventail(p, 1.67, 0.2, 0.035, 80);
    conicalHelmet(p, 0.24, true);
    p.add(Bone.Head, 'hair', box(0.13, 0.13, 0.07, [0, 1.49, 0.07], [12, 0, 0]));
    // Big round shield on the left arm: the face in the player colour, a gilt ring, iron boss.
    const gl = p.gripL;
    const at = [gl[0] + 0.03, gl[1] - 0.1, gl[2] + 0.05] as const;
    roundShield(p, Bone.ForearmL, at, 0.43, 12, [1, 1, 1], 'metal');
    roundShieldRing(p, at, 12, 0.27, 0.31, 'accent', gilt);
    // The Dane axe, held one handed over the shoulder while the shield is up.
    daneAxe(p, 0x7a5a38);
  },
};

// ---------------------------------------------------------------- spear line

export const SKOUTATOS: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: RED_CLOTH, cloth2: 0xcdbf9e, metal: STEEL, wood: 0x7a5a38, leather: 0x4a3020, accent: GILT },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Byzantine spearman: a lamellar klibanion with gilt edges and shoulder guards over a padded red
    // kavadion to the knee, pale trousers and tall boots.
    const coat: Hull = { w0: 0.44, d0: 0.33, w1: 0.35, d1: 0.25, y0: 0.58, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    p.add(Bone.Pelvis, 'accent', band(coat, 0.605, 0.03), { color: WOOL });
    for (const y of [0.74, 0.88]) p.add(Bone.Pelvis, 'cloth1', band(coat, y, 0.012, 0.003), { color: 0x7a221c });
    const klib: Hull = { w0: 0.35, d0: 0.25, w1: 0.41, d1: 0.265, y0: 1.0, y1: 1.42 };
    lamellar(p, Bone.Torso, klib, [1.1, 1.17, 1.24, 1.31], {}, ['accent', gilt]);
    shoulderGuards(p, LAMELLAR, ['accent', gilt]);
    belt(p, coat, 1.02);
    bootTops(p, 0.44);
    // Spangenhelm with a mail aventail and the touphion in the player colour, a short beard.
    shortBeard(p);
    aventail(p, 1.67, 0.19, 0.04, 90);
    spangenhelm(p, 1.66, 1.15);
    touphion(p, 1.66 + 0.134 * 1.15);
    // The skouta: a big curved oval in the player colour with a gilt cross and rim, a bronze boss.
    const f = curvedShield(p, { cols: ovalColumns(0.62, 1.0, 13), drop: 0.2, bend: 0.075, board: ['wood', { color: 0x5a3a20 }], face: 0.92 });
    shieldEdge(p, f, 0.92, 0.07, 'accent', gilt);
    shieldBar(p, f, 0, 0.02, 0.05, 0.78, 'accent', gilt);
    shieldBar(p, f, 0, 0.14, 0.48, 0.05, 'accent', gilt);
    shieldBoss(p, f, 0.02, 0.065, 'metal', { color: RO_BRONZE, shine: 0.9 });
    // Kontarion about 2.7 m.
    heldSpear(p, { len: 2.7, r: 0.02, head: 0.28, width: 0.055, headColor: STEEL, butt: IRON });
  },
};

export const MENAVLATOS: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: { skin: SKIN, hair: HAIR, cloth1: WOOL, cloth2: 0x6a5240, metal: 0x8e959c, wood: 0x6a4a2c, leather: 0x3a2618, accent: GILT },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: ['metal', { shine: 0.6 }], thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Heavy pikeman: a full klibanion with long shoulder guards and a lamellar skirt to the knee over a
    // bone padded coat, iron vambraces, tall boots.
    const coat: Hull = { w0: 0.44, d0: 0.33, w1: 0.35, d1: 0.25, y0: 0.54, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    p.add(Bone.Pelvis, 'cloth1', band(coat, 0.565, 0.03), { color: RED_CLOTH });
    const skirt: Hull = { w0: 0.45, d0: 0.34, w1: 0.36, d1: 0.26, y0: 0.64, y1: 1.02 };
    lamellar(p, Bone.Pelvis, skirt, [0.73, 0.82, 0.91], { color: 0x8e959c }, ['accent', gilt]);
    const klib: Hull = { w0: 0.36, d0: 0.26, w1: 0.42, d1: 0.27, y0: 1.0, y1: 1.43 };
    lamellar(p, Bone.Torso, klib, [1.08, 1.15, 1.22, 1.29, 1.36], { color: 0x8e959c }, ['accent', gilt]);
    shoulderGuards(p, 0x8e959c, ['accent', gilt], true);
    p.add(Bone.Pelvis, 'leather', band(skirt, 0.99, 0.04));
    bootTops(p, 0.44);
    // Tall conical helmet over a long aventail, the touphion in the player colour, a beard.
    shortBeard(p, 0.09);
    aventail(p, 1.68, 0.25, 0.06, 70);
    const top = conicalHelmet(p, 0.3, true);
    touphion(p, top - 0.03, 0.15);
    // Kite shield in the player colour, a gilt rim and two gilt rings.
    const f = curvedShield(p, { cols: kiteColumns(0.6, 1.08, 0.42, 11), drop: 0.1, bend: 0.06, board: ['wood', { color: 0x5a3a20 }], face: 0.9 });
    shieldEdge(p, f, 0.9, 0.08, 'accent', gilt);
    shieldRing(p, f, 0.14, 0.11, 0.145, 'accent', gilt);
    shieldRing(p, f, -0.2, 0.05, 0.075, 'accent', gilt);
    // The menavlion: a heavy shaft about 3 m and a long broad blade.
    heldSpear(p, { len: 3.0, r: 0.026, head: 0.46, width: 0.075, headColor: STEEL, butt: IRON, wood: 0x5a3a20 });
  },
};

// ---------------------------------------------------------------- archers

export const TOXOTES: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xd8ccb0, cloth2: 0x6a5240, metal: IRON, wood: 0x8a5a32, leather: 0x5a3d24, accent: GILT },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Byzantine archer: a quilted bone kavadion to the knee with a red hem and quilting rows, the
    // player colour sash across the chest and round the waist, trousers and boots, a bracer.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.014));
    for (const y of [1.14, 1.26]) p.add(Bone.Torso, 'cloth1', band(TORSO, y, 0.01, 0.02), { color: 0xb8ab8e });
    const coat: Hull = { w0: 0.44, d0: 0.33, w1: 0.34, d1: 0.24, y0: 0.56, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    p.add(Bone.Pelvis, 'cloth1', band(coat, 0.585, 0.035), { color: RED_CLOTH });
    for (const y of [0.72, 0.86]) p.add(Bone.Pelvis, 'cloth1', band(coat, y, 0.01, 0.003), { color: 0xb8ab8e });
    chestSash(p, 1, 0.085, 0.27);
    waistSash(p, 1.0, 0.36, 0.265, 0.08, 0.3);
    bootTops(p, 0.44);
    p.add(Bone.ForearmL, 'leather', cyl(0.052, 0.046, 0.13, 6, [0.215, 0.95, 0]));
    // Felt cap with a rolled brim, a short beard.
    p.add(Bone.Head, 'hair', ball(0.118, [0, 1.62, -0.02], [1, 1, 1.04], 7, 5));
    shortBeard(p);
    p.add(Bone.Head, 'cloth2', dome(0.13, [0, 1.66, -0.01], [1, 1.15, 1.06], 8, 4), { color: 0x7a5a3a });
    p.add(Bone.Head, 'cloth2', ring(0.13, 0.022, [0, 1.67, -0.01], undefined, [1, 1, 1.06], 4, 10), { color: 0x6a4a2e });
    // Quiver at the right hip, a short composite bow about 1.15 m.
    quiver(p, Bone.Pelvis, [-0.22, 0.64, -0.02], [-0.21, 1.02, -0.14], 0.05, 'leather', {}, 5, ['accent', gilt]);
    compositeBow(p, 1.15);
  },
};

// ---------------------------------------------------------------- gunpowder

export const HANDGUNNER: VisualDef = {
  weapon: 'gun',
  shield: false,
  palette: { skin: SKIN, hair: HAIR, cloth1: 0xb8a27a, cloth2: RED_CLOTH, metal: 0x5a5c60, wood: 0x6a4424, leather: 0x4a3020, accent: GILT },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Hand-gunner of the last Byzantine age: a buff padded coat to the knee with quilting rows, red
    // trousers and boots, the player colour sash, a powder bag and a flask at the hips.
    p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.016));
    for (const y of [1.12, 1.22, 1.32]) p.add(Bone.Torso, 'cloth1', band(TORSO, y, 0.01, 0.022), { color: 0x9a865e });
    const coat: Hull = { w0: 0.45, d0: 0.34, w1: 0.35, d1: 0.25, y0: 0.56, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(coat));
    for (const y of [0.7, 0.84]) p.add(Bone.Pelvis, 'cloth1', band(coat, y, 0.01, 0.003), { color: 0x9a865e });
    p.add(Bone.Pelvis, 'accent', band(coat, 0.585, 0.03), { color: WOOL });
    chestSash(p, -1, 0.09, 0.28);
    waistSash(p, 1.0, 0.37, 0.27, 0.08, 0.28);
    bootTops(p, 0.44);
    p.add(Bone.Pelvis, 'leather', box(0.1, 0.12, 0.06, [-0.22, 0.86, 0.05]));
    p.add(Bone.Pelvis, 'leather', box(0.104, 0.03, 0.064, [-0.22, 0.915, 0.05]), { color: 0x2a1c12 });
    flask(p, [0.2, 0.86, 0.1], 0x8a6a42, RO_BRONZE);
    // Skiadion: a domed felt hat with a broad brim and a player colour band, a beard.
    p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
    p.add(Bone.Head, 'cloth2', dome(0.122, [0, 1.69, -0.005], [1, 1.1, 1.05], 8, 3), { color: 0x3a2e26 });
    p.add(Bone.Head, 'cloth2', cyl(0.24, 0.24, 0.016, 12, [0, 1.695, 0], [-5, 0, 0]), { color: 0x3a2e26 });
    p.add(Bone.Head, 'player', cyl(0.126, 0.128, 0.035, 8, [0, 1.715, -0.005]));
    // Early matchlock arquebus: a short heavy barrel on a plain stock, bronze bands.
    heldGun(p, { len: 1.3, butt: 0.3, bore: 0.019, stock: 0.8, buttDepth: 0.08, fittings: RO_BRONZE });
    p.hold(Bone.ForearmR, 'metal', rod([p.gripR[0], p.gripR[1] + 0.9, p.gripR[2] - 0.03], [p.gripR[0], p.gripR[1] + 0.97, p.gripR[2] - 0.03], 0.026, 6), { color: RO_BRONZE, shine: 0.8 });
  },
};

export const ROME_LATE: Record<RomeLateId, VisualDef> = {
  ro_palatinus: PALATINUS,
  ro_skoutatos: SKOUTATOS,
  ro_menavlatos: MENAVLATOS,
  ro_varangian: VARANGIAN,
  ro_toxotes: TOXOTES,
  ro_handgunner: HANDGUNNER,
};
