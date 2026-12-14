// Japan, Medieval age: Yari Ashigaru, Sohei and Bushi Archers (docs/GDD.md sections 3 and 5.5).
// Nation look: red and black lacquer.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, TORSO, type Hull } from './body';
import { arrows, bow, shaft, SHOULDER_R, spearHead } from './gear';
import { along, ball, box, cone, cyl, dirOf, disc, dome, offset, perp, rod, sheet, strip, unit, type V3 } from './shapes';
import type { VisualDef } from './types';

const JP = NATIONS.japan;
const SKIN = 0xdcb089;
const HAIR = 0x17130f;
const STRAW = 0x9a8456;

export const YARI_ASHIGARU: VisualDef = {
  weapon: 'spear',
  shield: false,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: 0x2a3654,
    cloth2: JP.secondary,
    metal: 0x3b3e44,
    wood: 0x2a1c15,
    leather: STRAW,
    accent: JP.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: ['metal', { shine: 0.35 }],
      thigh: 'cloth1',
      shin: ['metal', { shine: 0.35 }],
      foot: 'leather',
    });
    // Okegawa dou: black lacquer with red lacing.
    const dou: Hull = { w0: 0.33, d0: 0.235, w1: 0.4, d1: 0.25, y0: 1.04, y1: 1.41 };
    p.add(Bone.Torso, 'cloth2', hull(dou), { shine: 0.55 });
    p.add(Bone.Torso, 'accent', band(dou, 1.14, 0.028));
    p.add(Bone.Torso, 'accent', band(dou, 1.27, 0.028));
    // Kusazuri skirt plates.
    const kusa: Hull = { w0: 0.41, d0: 0.29, w1: 0.34, d1: 0.235, y0: 0.76, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth2', hull(kusa), { shine: 0.5 });
    p.add(Bone.Pelvis, 'accent', band(kusa, 0.79, 0.03));
    // Jingasa: wide flat lacquered cone hat with a red rim.
    p.add(Bone.Head, 'cloth2', cone(0.31, 0.12, 10, [0, 1.765, 0]), { shine: 0.55 });
    p.add(Bone.Head, 'accent', cyl(0.315, 0.315, 0.014, 10, [0, 1.703, 0]));
    // Sashimono: back banner on a pole in the player colour, with a pale mon.
    p.add(Bone.Torso, 'cloth2', box(0.07, 0.1, 0.05, [0, 1.16, -0.15]));
    p.add(Bone.Torso, 'wood', rod([0, 1.1, -0.17], [0, 2.34, -0.2], 0.012));
    p.add(Bone.Torso, 'wood', rod([-0.18, 2.28, -0.2], [0.18, 2.28, -0.2], 0.009));
    p.add(Bone.Torso, 'player', box(0.34, 0.66, 0.014, [0, 1.94, -0.212]));
    p.add(Bone.Torso, 'cloth1', disc(0.075, 0.022, 10, [0, 2.02, -0.212]), { color: JP.accent });
    // Yari: about 4.5 m, upright at the right side, butt just off the ground.
    const g = p.gripR;
    const up = unit(-0.02, 1, 0);
    const back = (g[1] - 0.16) / up[1];
    shaft(p, Bone.ForearmR, g, up, back, 4.25 - back, 0.017);
    spearHead(p, Bone.ForearmR, along(g, up, 4.25 - back), up, 0.26, 0.036, [0, 0, 1]);
  },
};

export const SOHEI: VisualDef = {
  weapon: 'polearm',
  shield: false,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: 0xebe4d1,
    cloth2: 0x24232a,
    metal: 0xc2c8cf,
    wood: 0x3a1a16,
    leather: STRAW,
    accent: JP.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth2',
      pelvis: 'cloth2',
      sleeve: 'cloth2',
      cuff: 'cloth2',
      thigh: 'cloth2',
      shin: 'cloth1',
      foot: 'leather',
    });
    // Wide robe sleeves.
    for (const side of [1, -1]) {
      const upper = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const fore = side > 0 ? Bone.ForearmL : Bone.ForearmR;
      p.add(upper, 'cloth2', box(0.15, 0.27, 0.15, [0.228 * side, 1.27, 0]));
      p.add(fore, 'cloth2', box(0.16, 0.2, 0.17, [0.218 * side, 1.0, 0.004]));
      p.add(fore, 'cloth1', cyl(0.05, 0.05, 0.03, 6, [0.217 * side, 0.89, 0.004]));
    }
    // Robe body and long skirt to the shins.
    p.add(Bone.Torso, 'cloth2', hull(TORSO, 0.014));
    p.add(Bone.Pelvis, 'cloth2', hull({ w0: 0.44, d0: 0.34, w1: 0.33, d1: 0.23, y0: 0.5, y1: 1.04 }));
    // Kesa: player colour stole over the left shoulder, plus a sash at the waist.
    p.add(Bone.Torso, 'player', box(0.1, 0.56, 0.266, [0, 1.24, 0], [0, 0, -34]));
    p.add(Bone.Pelvis, 'player', hull({ w0: 0.345, d0: 0.245, w1: 0.34, d1: 0.24, y0: 0.98, y1: 1.06 }));
    // Hood (katsu): cream wrap over the crown, brow and lower face so only the eyes show,
    // with a flap down the back.
    p.add(Bone.Head, 'cloth1', ball(0.14, [0, 1.63, -0.06], [1, 1.05, 1], 8, 6));
    p.add(Bone.Head, 'cloth1', cyl(0.122, 0.118, 0.07, 8, [0, 1.69, 0.004]));
    p.add(Bone.Head, 'cloth1', cyl(0.106, 0.112, 0.11, 8, [0, 1.525, 0.022]));
    p.add(Bone.Head, 'cloth1', box(0.2, 0.24, 0.05, [0, 1.47, -0.15], [12, 0, 0]));
    // Naginata shouldered at a slant, curved blade high behind.
    const g = p.gripR;
    const d = dirOf(g, SHOULDER_R);
    const n = perp(d, [0, 1, 0]);
    shaft(p, Bone.ForearmR, g, d, 0.6, 1.42, 0.017, { shine: 0.4 });
    p.hold(Bone.ForearmR, 'metal', rod(along(g, d, -0.64), along(g, d, -0.6), 0.02, 5), { color: 0x2b2b2e });
    p.hold(Bone.ForearmR, 'accent', rod(along(g, d, 1.37), along(g, d, 1.42), 0.045, 8), { color: 0x2b2b2e, shine: 0.6 });
    const b0 = along(g, d, 1.42);
    p.hold(
      Bone.ForearmR,
      'metal',
      strip(
        [b0, offset(along(b0, d, 0.2), n, 0.008), offset(along(b0, d, 0.38), n, 0.035), offset(along(b0, d, 0.54), n, 0.1)],
        [0.044, 0.05, 0.044, 0],
        0.012,
        n,
      ),
      { shine: 1 },
    );
  },
};

export const BUSHI_ARCHER: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: {
    skin: SKIN,
    hair: HAIR,
    cloth1: 0x332c40,
    cloth2: JP.secondary,
    metal: 0x34373d,
    wood: 0x1d1613,
    leather: 0x5a4330,
    accent: 0xd6aa45,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth1',
      sleeve: 'cloth1',
      cuff: ['metal', { shine: 0.35 }],
      thigh: 'cloth1',
      shin: ['metal', { shine: 0.35 }],
      foot: 'leather',
    });
    const red = { color: JP.primary, shine: 0.5 };
    // Boxy o-yoroi dou: red lacquer with black lacing rows.
    p.add(Bone.Torso, 'cloth2', box(0.42, 0.38, 0.27, [0, 1.235, 0]), red);
    for (const y of [1.12, 1.22, 1.32]) p.add(Bone.Torso, 'cloth2', box(0.426, 0.016, 0.276, [0, y, 0]));
    const kusa: Hull = { w0: 0.46, d0: 0.32, w1: 0.38, d1: 0.27, y0: 0.76, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth2', hull(kusa), red);
    p.add(Bone.Pelvis, 'cloth2', band(kusa, 0.86, 0.016));
    p.add(Bone.Pelvis, 'cloth2', band(kusa, 0.95, 0.016));
    // Sode: big shoulder plates laced in the player colour.
    for (const side of [1, -1]) {
      const bone = side > 0 ? Bone.UpperArmL : Bone.UpperArmR;
      const x = 0.305 * side;
      const tilt = 10 * side;
      p.add(bone, 'player', box(0.03, 0.23, 0.2, [x, 1.29, 0], [0, 0, tilt]));
      for (const y of [1.34, 1.25]) {
        const bx = x - (y - 1.29) * Math.sin((tilt * Math.PI) / 180);
        p.add(bone, 'cloth2', box(0.036, 0.016, 0.205, [bx, y, 0], [0, 0, tilt]));
      }
    }
    // Kabuto: lacquered bowl, flared neck guard, turn-backs and a gold kuwagata crest.
    p.add(Bone.Head, 'metal', dome(0.15, [0, 1.655, 0], [1, 0.95, 1.05], 10, 3), { shine: 0.6 });
    p.add(Bone.Head, 'metal', sheet(0.152, 0.23, 0.13, 10, 50, 260, [0, 1.595, 0]), { shine: 0.5, double: true });
    for (const side of [1, -1]) {
      p.add(Bone.Head, 'metal', box(0.06, 0.08, 0.016, [0.15 * side, 1.62, 0.1], [0, 40 * side, 0]), { shine: 0.5 });
    }
    p.add(Bone.Head, 'accent', box(0.05, 0.05, 0.02, [0, 1.69, 0.16]), { shine: 0.9 });
    p.add(Bone.Head, 'accent', box(0.024, 0.26, 0.012, [0.065, 1.82, 0.168], [0, 0, -22]), { shine: 0.9 });
    p.add(Bone.Head, 'accent', box(0.024, 0.26, 0.012, [-0.065, 1.82, 0.168], [0, 0, 22]), { shine: 0.9 });
    // Yumi: 2.2 m, grip a third of the way up, held low in the left hand.
    const len = 2.2;
    const below = 0.75;
    const prof: [number, number][] = [];
    const bulge = (u: number): number => 0.13 * Math.sin(Math.PI * u) - 0.13 * Math.sin((Math.PI * below) / len);
    for (const u of [0, 0.09, 0.18, 0.27, below / len, 0.45, 0.57, 0.69, 0.8, 0.9, 1]) prof.push([u * len - below, bulge(u)]);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.1), unit(0, -0.1, 1), prof, [0, prof.length - 1], 0.009, 0.016, { shine: 0.5 });
    // Yebira quiver on the right hip.
    const qb: V3 = [-0.215, 0.64, -0.03];
    const qm: V3 = [-0.185, 1.04, -0.14];
    p.add(Bone.Pelvis, 'cloth2', strip([qb, qm], [0.11, 0.11], 0.07, [1, 0, 0]), { shine: 0.4 });
    arrows(p, Bone.Pelvis, qm, dirOf(qb, qm), 5, 0.24);
  },
};
