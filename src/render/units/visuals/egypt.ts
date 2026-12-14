// Egypt, Medieval age (Fatimid): Spear Guard, Guard and Archers (docs/GDD.md sections 3 and 5.6).
// Nation look: gold and lapis blue over white linen.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { arrows, bow, roundShield, shaft, spearHead, sword } from './gear';
import { along, ball, box, cone, dirOf, ring, rod, sheet, strip, unit, type V3 } from './shapes';
import type { Parts, VisualDef } from './types';

const EG = NATIONS.egypt;
const SKIN = 0xb3825a;
const HAIR = 0x1d1712;
const MAIL = 0x8c939b;
const LINEN = 0xf4f1e8;

const mail = { color: MAIL, shine: 0.45 };

/** Short dark beard. */
function beard(p: Parts): void {
  p.add(Bone.Head, 'hair', box(0.13, 0.07, 0.06, [0, 1.515, 0.078]));
}

/** Tunic over the torso from the waist to `top`, with a lapis trim band at its top edge. */
function tunic(p: Parts, top: number): void {
  const k = (top - TORSO.y0) / (TORSO.y1 - TORSO.y0);
  const t: Hull = { ...TORSO, y1: top, w1: TORSO.w0 + (TORSO.w1 - TORSO.w0) * k, d1: TORSO.d0 + (TORSO.d1 - TORSO.d0) * k };
  p.add(Bone.Torso, 'cloth1', hull(t, 0.012));
  p.add(Bone.Torso, 'cloth2', band(t, top - 0.015, 0.03, 0.018));
}

export const FATIMID_SPEAR: VisualDef = {
  weapon: 'spear',
  shield: true,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: EG.primary,
    cloth2: EG.secondary,
    metal: 0xaeb4bb,
    wood: 0x7a5634,
    leather: 0x6b4226,
    accent: EG.primary,
  },
  build(p) {
    addBody(p, {
      torso: ['metal', mail],
      pelvis: 'cloth1',
      sleeve: ['metal', mail],
      cuff: 'leather',
      thigh: ['cloth2', { color: EG.accent }],
      shin: ['cloth2', { color: EG.accent }],
      foot: 'leather',
    });
    // Gold tunic over grey mail, lapis trim and belt, skirt to the knee.
    tunic(p, 1.31);
    p.add(Bone.Pelvis, 'cloth2', band(PELVIS, 1.02, 0.04, 0.02));
    const skirt: Hull = { w0: 0.42, d0: 0.3, w1: 0.33, d1: 0.22, y0: 0.62, y1: 1.02 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'cloth2', band(skirt, 0.64, 0.04));
    // Pointed steel helmet wrapped in a white turban.
    p.add(Bone.Head, 'metal', cone(0.122, 0.28, 8, [0, 1.805, 0]));
    p.add(Bone.Head, 'cloth1', ring(0.118, 0.046, [0, 1.675, 0], undefined, undefined, 5, 10), { color: LINEN });
    beard(p);
    // Round shield: player face, gold boss.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.05, gl[2] + 0.05], 0.33, 12);
    // Spear about 2.8 m, upright at the right side.
    const g = p.gripR;
    const up = unit(-0.02, 1, 0);
    const back = (g[1] - 0.16) / up[1];
    shaft(p, Bone.ForearmR, g, up, back, 2.56 - back, 0.018);
    spearHead(p, Bone.ForearmR, along(g, up, 2.56 - back), up, 0.26, 0.07, [0, 0, 1]);
  },
};

export const FATIMID_GUARD: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: EG.secondary,
    cloth2: EG.accent,
    metal: 0xaeb4bb,
    wood: 0x6e4b2e,
    leather: 0x5e3a20,
    accent: EG.primary,
  },
  build(p) {
    addBody(p, {
      torso: ['metal', mail],
      pelvis: 'cloth1',
      sleeve: ['metal', mail],
      cuff: ['metal', { shine: 0.6 }],
      thigh: 'cloth2',
      shin: 'leather',
      foot: 'leather',
    });
    // Lamellar cuirass: rows of plates with gold trim at the neck and waist.
    const lam: Hull = { w0: 0.34, d0: 0.235, w1: 0.41, d1: 0.255, y0: 1.03, y1: 1.43 };
    p.add(Bone.Torso, 'metal', hull(lam), { color: 0x9a968c, shine: 0.6 });
    for (const y of [1.11, 1.18, 1.25, 1.32]) p.add(Bone.Torso, 'metal', band(lam, y, 0.012, 0.004), { color: 0x56524b, shine: 0.3 });
    p.add(Bone.Torso, 'accent', band(lam, 1.04, 0.03), { shine: 0.8 });
    p.add(Bone.Torso, 'accent', band(lam, 1.415, 0.025), { shine: 0.8 });
    // Lamellar shoulder guards.
    for (const side of [1, -1]) {
      const bone = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      p.add(bone, 'metal', box(0.15, 0.13, 0.16, [0.24 * side, 1.36, 0], [0, 0, -14 * side]), { color: 0x9a968c, shine: 0.6 });
    }
    // Lapis skirt, then the cloak: a mantle over the shoulders and a long back panel.
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.33, d1: 0.22, y0: 0.6, y1: 1.02 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'accent', band(skirt, 0.62, 0.035));
    p.add(Bone.Torso, 'cloth1', box(0.47, 0.07, 0.29, [0, 1.425, -0.015]));
    p.add(Bone.Torso, 'cloth1', strip([[0, 1.43, -0.15], [0, 0.56, -0.22]], [0.46, 0.58], 0.04, [1, 0, 0]));
    // Pointed helmet, mail neck guard, nasal and a gold brow band.
    p.add(Bone.Head, 'metal', cone(0.122, 0.26, 8, [0, 1.795, 0]));
    p.add(Bone.Head, 'metal', sheet(0.125, 0.168, 0.2, 10, 55, 250, [0, 1.58, -0.005]), { ...mail, double: true });
    p.add(Bone.Head, 'metal', box(0.022, 0.09, 0.02, [0, 1.625, 0.125]));
    p.add(Bone.Head, 'accent', ring(0.124, 0.014, [0, 1.668, 0]), { shine: 0.8 });
    beard(p);
    // Large shield, taller than wide, player face and gold boss.
    const gl = p.gripL;
    roundShield(p, Bone.ForearmL, [gl[0] + 0.03, gl[1] - 0.09, gl[2] + 0.05], 0.32, 12, [1, 1.45, 1]);
    // Straight sword.
    sword(p, Bone.ForearmR, p.gripR, unit(-0.05, 0.85, 0.52), 0.8, 'accent');
  },
};

export const FATIMID_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: EG.accent,
    cloth2: EG.secondary,
    metal: 0xaeb4bb,
    wood: 0x5a3a22,
    leather: 0x7a4a26,
    accent: EG.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: 'skin',
      thigh: 'cloth2',
      shin: 'cloth1',
      foot: 'leather',
    });
    // Light linen tunic with a lapis hem.
    const skirt: Hull = { w0: 0.4, d0: 0.28, w1: 0.33, d1: 0.22, y0: 0.7, y1: 1.02 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'cloth2', band(skirt, 0.72, 0.035));
    // Player colour sash: across the chest, around the waist, a tail at the left hip.
    p.add(Bone.Torso, 'player', box(0.075, 0.58, 0.244, [0, 1.24, 0], [0, 0, -34]));
    p.add(Bone.Pelvis, 'player', hull({ w0: 0.345, d0: 0.245, w1: 0.34, d1: 0.24, y0: 0.97, y1: 1.07 }));
    p.add(Bone.Pelvis, 'player', box(0.08, 0.28, 0.025, [0.155, 0.86, 0.09], [0, 20, 6]), { color: 0xcfcfcf });
    // Big white turban.
    p.add(Bone.Head, 'cloth1', ball(0.142, [0, 1.69, -0.01], [1.06, 0.72, 1.1], 8, 5), { color: LINEN });
    p.add(Bone.Head, 'cloth1', ring(0.12, 0.048, [0, 1.655, -0.005], undefined, undefined, 5, 10), { color: LINEN });
    beard(p);
    // Short recurve composite bow held low in the left hand.
    const prof: [number, number][] = [
      [-0.53, 0.0],
      [-0.44, -0.1],
      [-0.3, -0.08],
      [-0.15, -0.03],
      [0, 0],
      [0.15, -0.03],
      [0.3, -0.08],
      [0.44, -0.1],
      [0.53, 0.0],
    ];
    bow(p, Bone.ForearmL, p.gripL, unit(0.05, 1, 0.35), unit(0, -0.35, 1), prof, [1, 7], 0.009, 0.018, { shine: 0.4 });
    p.hold(Bone.ForearmL, 'accent', rod(along(p.gripL, unit(0.05, 1, 0.35), 0.07), along(p.gripL, unit(0.05, 1, 0.35), 0.1), 0.021, 5), {
      shine: 0.8,
    });
    // Leather quiver on the right hip with gold bands.
    const qb: V3 = [-0.22, 0.66, -0.04];
    const qm: V3 = [-0.2, 1.05, -0.15];
    const qd = dirOf(qb, qm);
    p.add(Bone.Pelvis, 'leather', rod(qb, qm, 0.05, 6, 0.056));
    p.add(Bone.Pelvis, 'accent', rod(along(qb, qd, 0.3), along(qb, qd, 0.33), 0.06, 6), { shine: 0.8 });
    p.add(Bone.Pelvis, 'accent', rod(along(qb, qd, 0.06), along(qb, qd, 0.09), 0.055, 6), { shine: 0.8 });
    arrows(p, Bone.Pelvis, qm, qd, 5, 0.2);
  },
};
