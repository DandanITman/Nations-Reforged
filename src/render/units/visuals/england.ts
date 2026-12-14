// England, Medieval age: Billmen, Men-at-Arms and Longbowmen (docs/GDD.md sections 3 and 5.7).
// Nation look: red and navy.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, type Hull } from './body';
import { arrows, bow, shaft, SHOULDER_R, sword } from './gear';
import { along, ball, box, cyl, dirOf, disc, dome, offset, perp, ring, rod, sheet, slab, strip, unit, type V3 } from './shapes';
import type { VisualDef } from './types';

const EN = NATIONS.england;
const SKIN = 0xe7bd9d;
const MAIL = 0x878e96;
const STEEL = 0xa7aeb5;

const mail = { color: MAIL, shine: 0.45 };

export const BILLMAN: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: {
    skin: SKIN,
    hair: 0x5a3a22,
    cloth1: EN.secondary,
    cloth2: 0x6b5a46,
    metal: STEEL,
    wood: 0x7a5a38,
    leather: 0x4f3420,
    accent: EN.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: 'cloth1',
      thigh: 'cloth2',
      shin: 'cloth2',
      foot: 'leather',
    });
    // Padded jack: bulky and quilted, skirt to mid thigh, leather belt.
    const jack: Hull = { w0: 0.35, d0: 0.245, w1: 0.43, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(Bone.Torso, 'cloth1', hull(jack));
    for (const x of [-0.09, 0, 0.09]) p.add(Bone.Torso, 'cloth1', box(0.012, 0.38, 0.27, [x, 1.225, 0]), { color: 0x111a2e });
    const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.355, d1: 0.255, y0: 0.72, y1: 1.04 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'leather', band(skirt, 1.0, 0.035));
    // Player colour: broad sash across the chest and a band on the left arm.
    p.add(Bone.Torso, 'player', box(0.09, 0.62, 0.285, [0, 1.225, 0], [0, 0, -38]));
    p.add(Bone.UpperArmL, 'player', cyl(0.064, 0.064, 0.07, 7, [0.215, 1.25, 0]));
    // Kettle hat: round crown, wide sloped brim, player colour band.
    p.add(Bone.Head, 'metal', dome(0.128, [0, 1.655, 0], [1, 0.9, 1], 8, 3));
    p.add(Bone.Head, 'metal', cyl(0.13, 0.27, 0.05, 12, [0, 1.655, 0]));
    p.add(Bone.Head, 'player', ring(0.129, 0.016, [0, 1.69, 0], undefined, undefined, 4, 12));
    // Bill: about 2.5 m, shouldered; hooked blade, top spike and back lug.
    const g = p.gripR;
    const d = dirOf(g, SHOULDER_R);
    const n = perp(d, [0, 1, 0]);
    shaft(p, Bone.ForearmR, g, d, 0.6, 1.68, 0.017);
    p.hold(Bone.ForearmR, 'metal', rod(along(g, d, 1.6), along(g, d, 1.7), 0.024, 6));
    const at = (t: number, s: number): V3 => offset(along(g, d, t), n, s);
    p.hold(Bone.ForearmR, 'metal', strip([at(1.66, 0.035), at(1.9, 0.05), at(2.02, 0.02)], [0.07, 0.09, 0.02], 0.012, n), { shine: 1 });
    p.hold(Bone.ForearmR, 'metal', strip([at(1.95, 0), at(2.16, 0)], [0.032, 0], 0.014, n), { shine: 1 });
    p.hold(Bone.ForearmR, 'metal', strip([at(1.93, 0.085), at(1.84, 0.15)], [0.03, 0], 0.012, n), { shine: 1 });
    p.hold(Bone.ForearmR, 'metal', strip([at(1.8, -0.01), at(1.85, -0.12)], [0.03, 0], 0.012, n), { shine: 1 });
  },
};

export const MAN_AT_ARMS: VisualDef = {
  weapon: 'sword',
  shield: true,
  palette: {
    skin: SKIN,
    hair: 0x4a3020,
    cloth1: EN.primary,
    cloth2: EN.secondary,
    metal: STEEL,
    wood: 0x6b4a2b,
    leather: 0x4a3020,
    accent: 0xc9a54a,
  },
  build(p) {
    addBody(p, {
      torso: ['metal', mail],
      pelvis: ['metal', mail],
      sleeve: ['metal', mail],
      cuff: 'metal',
      hand: 'metal',
      thigh: ['metal', mail],
      shin: 'metal',
      foot: 'metal',
    });
    // Nation tabard over mail: red, navy collar and hem, leather belt.
    const tab: Hull = { w0: 0.33, d0: 0.235, w1: 0.39, d1: 0.245, y0: 1.03, y1: 1.4 };
    p.add(Bone.Torso, 'cloth1', hull(tab));
    p.add(Bone.Torso, 'cloth2', band(tab, 1.385, 0.03));
    p.add(Bone.Torso, 'cloth2', box(0.06, 0.3, 0.255, [0, 1.22, 0]));
    const skirt: Hull = { w0: 0.42, d0: 0.3, w1: 0.34, d1: 0.24, y0: 0.68, y1: 1.03 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'cloth2', band(skirt, 0.7, 0.035));
    p.add(Bone.Pelvis, 'leather', band(skirt, 1.0, 0.035));
    // Plate: domed pauldrons and knee cops.
    for (const side of [1, -1]) {
      const upper = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const shin = side > 0 ? Bone.ShinL : Bone.ShinR;
      p.add(upper, 'metal', ball(0.088, [0.232 * side, 1.39, 0], [1, 0.85, 1.05], 7, 4));
      p.add(shin, 'metal', ball(0.066, [0.1 * side, 0.49, 0.025], [1, 1, 1], 6, 4));
    }
    // Great helm: flat-topped barrel, dark eye slit, brass cross.
    p.add(Bone.Head, 'metal', cyl(0.135, 0.135, 0.28, 10, [0, 1.62, 0.005]));
    p.add(Bone.Head, 'metal', dome(0.135, [0, 1.76, 0.005], [1, 0.35, 1], 10, 2));
    p.add(Bone.Head, 'metal', sheet(0.139, 0.139, 0.024, 10, -55, 110, [0, 1.645, 0.005]), {
      color: 0x0d0d0f,
      shine: 0,
      double: true,
    });
    p.add(Bone.Head, 'accent', box(0.024, 0.12, 0.012, [0, 1.565, 0.142]), { shine: 0.8 });
    p.add(Bone.Head, 'accent', box(0.13, 0.022, 0.012, [0, 1.6, 0.142]), { shine: 0.8 });
    // Heater shield on the left arm: wooden back, player face.
    const gl = p.gripL;
    const c: V3 = [gl[0] + 0.03, gl[1] - 0.07, gl[2] + 0.05];
    const heater: [number, number][] = [
      [-0.24, 0.3],
      [0.24, 0.3],
      [0.24, 0.06],
      [0.19, -0.13],
      [0.1, -0.26],
      [0, -0.34],
      [-0.1, -0.26],
      [-0.19, -0.13],
      [-0.24, 0.06],
    ];
    const yaw = 12;
    const fs = Math.sin((yaw * Math.PI) / 180);
    const fc = Math.cos((yaw * Math.PI) / 180);
    p.hold(Bone.ForearmL, 'wood', slab(heater, 0.03, c, [0, yaw, 0]));
    p.hold(Bone.ForearmL, 'player', slab(heater, 0.012, [c[0] + fs * 0.02, c[1], c[2] + fc * 0.02], [0, yaw, 0], [0.9, 0.9, 1]));
    // Raised brass chevron and a diamond above it, in relief against the player's colour.
    const face: V3 = [c[0] + fs * 0.03, c[1], c[2] + fc * 0.03];
    p.hold(Bone.ForearmL, 'accent', slab([[-0.18, -0.09], [0, 0.035], [0.18, -0.09], [0.16, -0.14], [0, -0.03], [-0.16, -0.14]], 0.012, face, [0, yaw, 0]), { shine: 0.86 });
    p.hold(Bone.ForearmL, 'accent', slab([[0, 0.2], [0.055, 0.13], [0, 0.06], [-0.055, 0.13]], 0.012, face, [0, yaw, 0]), { shine: 0.86 });
    // Arming sword.
    sword(p, Bone.ForearmR, p.gripR, unit(-0.05, 0.85, 0.52), 0.78, 'metal');
  },
};

export const LONGBOWMAN: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: {
    skin: SKIN,
    hair: 0x6b4628,
    cloth1: 0x3d5a2c,
    cloth2: 0x5b4632,
    metal: STEEL,
    wood: 0xb08a52,
    leather: 0x5a3d24,
    accent: EN.accent,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: 'cloth1',
      thigh: 'cloth2',
      shin: 'cloth2',
      foot: 'leather',
    });
    // Green tunic to mid thigh, belt, leather bracer on the bow arm.
    const skirt: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.235, y0: 0.7, y1: 1.03 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'leather', band(skirt, 1.0, 0.035));
    p.add(Bone.ForearmL, 'leather', cyl(0.052, 0.046, 0.13, 6, [0.215, 0.95, 0]));
    // Hood capelet over the shoulders and a soft cap, in the player colour, with a pale feather.
    p.add(Bone.Head, 'hair', ball(0.115, [0, 1.62, -0.025], [1, 1, 1], 7, 5));
    p.add(Bone.Torso, 'player', hull({ w0: 0.47, d0: 0.31, w1: 0.2, d1: 0.18, y0: 1.3, y1: 1.47 }));
    p.add(Bone.Head, 'player', ball(0.128, [0, 1.69, -0.015], [1.06, 0.62, 1.12], 8, 5), { color: 0xa8a8a8 });
    p.add(Bone.Head, 'player', ring(0.118, 0.026, [0, 1.665, -0.005], undefined, undefined, 4, 10), { color: 0x8a8a8a });
    p.add(Bone.Head, 'cloth1', box(0.012, 0.2, 0.04, [0.09, 1.78, -0.07], [-30, 0, -18]), { color: 0xf0ebe0 });
    // Self longbow about 1.9 m, grip at the centre, tilted forward.
    const prof: [number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      prof.push([(u - 0.5) * 1.9, 0.15 * Math.sin(Math.PI * u) - 0.15]);
    }
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), prof, [0, 8], 0.009, 0.019);
    // Linen arrow bag on the right hip, arrows out of the top.
    const qb: V3 = [-0.22, 0.7, 0.02];
    const qm: V3 = [-0.2, 1.0, -0.07];
    p.add(Bone.Pelvis, 'cloth1', rod(qb, qm, 0.07, 6, 0.05), { color: 0xd9ceb4 });
    arrows(p, Bone.Pelvis, qm, dirOf(qb, qm), 6, 0.3);
    // Small buckler hung at the left back hip.
    const bc: V3 = [0.2, 0.86, -0.1];
    p.add(Bone.Pelvis, 'metal', disc(0.13, 0.02, 10, bc, [0, 110, 0]));
    p.add(Bone.Pelvis, 'metal', rod(bc, [bc[0] + 0.05, bc[1], bc[2] - 0.018], 0.04, 6, 0.012), { shine: 1 });
  },
};
