// Gun crews (docs/GDD.md sections 3 and 5.5 to 5.7): light clothes in the nation colours, a rammer
// and sponge staff on the shoulder and a player colour armband, plus one more player colour mark
// each: Japanese tasuki cords crossed on the back, an Egyptian turban band, an English cap band.

import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, type Hull } from './body';
import { armband, heldRammer } from './m2Gear';
import { ball, box, cyl, dome, ring } from './shapes';
import type { VisualDef } from './types';

const JP = NATIONS.japan;
const EG = NATIONS.egypt;
const EN = NATIONS.england;

export const JP_GUN_CREW: VisualDef = {
  weapon: 'rammer',
  shield: false,
  palette: {
    skin: 0xdcb089,
    hair: 0x17130f,
    cloth1: JP.primary,
    cloth2: JP.secondary,
    metal: 0x3b3e44,
    wood: 0x6a4a2a,
    leather: 0x9a8456,
    accent: 0xece6d6,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth2',
      sleeve: 'cloth1',
      cuff: 'skin',
      thigh: 'cloth2',
      shin: 'skin',
      foot: 'leather',
    });
    // Short red kimono tied with a black obi; black hakama to the knee; straw sandals.
    const kimono: Hull = { w0: 0.37, d0: 0.27, w1: 0.33, d1: 0.23, y0: 0.84, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(kimono));
    p.add(Bone.Pelvis, 'cloth2', band(PELVIS, 1.0, 0.06, 0.03));
    p.add(Bone.Torso, 'accent', box(0.08, 0.2, 0.02, [0, 1.36, 0.115], [0, 0, 0]));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', cyl(0.085, 0.075, 0.26, 6, [0.1 * s, 0.6, 0]));
    // Tasuki: player colour cords crossed on the back, tying the sleeves up.
    p.add(Bone.Torso, 'player', box(0.05, 0.5, 0.02, [0, 1.24, -0.122], [0, 0, 32]));
    p.add(Bone.Torso, 'player', box(0.05, 0.5, 0.02, [0, 1.24, -0.122], [0, 0, -32]));
    armband(p, 1);
    // Hachimaki: white headband with its tied ends at the back.
    p.add(Bone.Head, 'hair', ball(0.115, [0, 1.625, -0.02], [1, 1, 1], 7, 5));
    p.add(Bone.Head, 'accent', ring(0.117, 0.02, [0, 1.66, 0], [6, 0, 0], undefined, 4, 10));
    p.add(Bone.Head, 'accent', box(0.03, 0.12, 0.02, [0.03, 1.6, -0.125], [10, 0, -20]));
    heldRammer(p, 0x6a4a2a);
  },
};

export const EG_GUN_CREW: VisualDef = {
  weapon: 'rammer',
  shield: false,
  palette: {
    skin: 0xb3825a,
    hair: 0x1d1712,
    cloth1: EG.secondary,
    cloth2: 0xf2ead3,
    metal: 0x8a8c90,
    wood: 0x6a4a2a,
    leather: 0xc9a032,
    accent: EG.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth2',
      pelvis: 'cloth2',
      sleeve: 'cloth2',
      cuff: 'cloth2',
      thigh: 'cloth2',
      shin: 'cloth2',
      foot: 'leather',
    });
    // Short open lapis vest over a white shirt, white sirwal, gold sash and slippers.
    const vest: Hull = { w0: 0.33, d0: 0.235, w1: 0.395, d1: 0.25, y0: 1.04, y1: 1.42 };
    p.add(Bone.Torso, 'cloth1', hull(vest));
    p.add(Bone.Torso, 'cloth2', box(0.1, 0.36, 0.02, [0, 1.23, 0.122]));
    p.add(Bone.Torso, 'accent', band(vest, 1.06, 0.02), { shine: 0.6 });
    p.add(Bone.Pelvis, 'accent', band(PELVIS, 1.0, 0.07, 0.025));
    for (const s of [1, -1]) p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'cloth2', cyl(0.1, 0.085, 0.42, 6, [0.1 * s, 0.68, 0]));
    armband(p, 1);
    // Small white turban wound round a red cap, with a player colour band.
    p.add(Bone.Head, 'cloth1', dome(0.11, [0, 1.68, -0.01], [1, 0.9, 1], 8, 3), { color: 0x9a2a22 });
    p.add(Bone.Head, 'cloth2', ring(0.115, 0.042, [0, 1.675, -0.005], undefined, undefined, 5, 10));
    p.add(Bone.Head, 'player', ring(0.118, 0.018, [0, 1.71, -0.005], undefined, undefined, 4, 10));
    p.add(Bone.Head, 'hair', box(0.12, 0.06, 0.05, [0, 1.52, 0.08]));
    heldRammer(p, 0x6a4a2a);
  },
};

export const EN_GUN_CREW: VisualDef = {
  weapon: 'rammer',
  shield: false,
  palette: {
    skin: 0xe7bd9d,
    hair: 0x6b4628,
    cloth1: 0xe6dcc6,
    cloth2: EN.secondary,
    metal: 0x8a8c90,
    wood: 0x7a5a38,
    leather: 0x5a3d24,
    accent: EN.primary,
  },
  build(p) {
    addBody(p, {
      torso: 'cloth1',
      pelvis: 'cloth2',
      sleeve: 'cloth1',
      cuff: 'cloth1',
      thigh: 'cloth2',
      shin: ['cloth1', { color: 0x9a948a }],
      foot: ['leather', { color: 0x2a2220 }],
    });
    // Linen shirt under a leather jerkin, red waistcoat edge, navy breeches.
    const jerkin: Hull = { w0: 0.335, d0: 0.24, w1: 0.4, d1: 0.255, y0: 1.03, y1: 1.4 };
    p.add(Bone.Torso, 'leather', hull(jerkin));
    p.add(Bone.Torso, 'accent', box(0.06, 0.34, 0.02, [0, 1.21, 0.126]));
    p.add(Bone.Pelvis, 'leather', hull({ w0: 0.39, d0: 0.28, w1: 0.34, d1: 0.245, y0: 0.86, y1: 1.04 }));
    p.add(Bone.Pelvis, 'leather', band(PELVIS, 1.0, 0.04, 0.025), { color: 0x2e1e12 });
    armband(p, 1);
    // Knitted Monmouth cap in navy with a player colour band.
    p.add(Bone.Head, 'cloth2', dome(0.122, [0, 1.66, -0.01], [1, 1.15, 1.05], 8, 4));
    p.add(Bone.Head, 'cloth2', ball(0.04, [0, 1.8, -0.06], [1, 1, 1], 5, 4));
    p.add(Bone.Head, 'player', ring(0.122, 0.022, [0, 1.67, -0.01], undefined, undefined, 4, 10));
    heldRammer(p, 0x7a5a38);
  },
};
