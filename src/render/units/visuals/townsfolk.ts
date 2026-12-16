// Townsfolk (play-test round 10, sim/economy/townsfolk.ts): the families of the Houses, in plain
// everyday clothes of their nation with nothing in their hands. A man in a tunic or kosode, a woman
// in a long dress with a head cloth, and their kids (drawn at TOWNSFOLK.kidScale, with a bigger head
// so they read as children, not small adults). The player colour shows only as a belt, so the eye goes
// to the soldiers first. They are not unit types: render/units/Townsfolk.ts draws them in batches of
// its own, keyed by nation and kind (FOLK_MAN, FOLK_WOMAN, FOLK_BOY, FOLK_GIRL).

import { fromKits } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, type Hull } from './body';
import { gown, hair, headWrap, shade } from './civilGear';
import { ball, box, cyl } from './shapes';
import type { Parts, VisualDef } from './types';

interface Look {
  skin: number;
  hair: number;
  /** The man's tunic and his legs, the woman's dress and head cloth, the kids' clothes. */
  tunic: number;
  legs: number;
  dress: number;
  scarf: number;
  boy: number;
  girl: number;
  shoe: number;
  /** Bare legs (a kilt or short tunic, no hose). */
  bareLegs: boolean;
}

const LOOKS: Record<NationId, Look> = fromKits<Look>({
  // Indigo and undyed cotton, a plum kimono, straw sandals.
  japan: { skin: 0xdcb089, hair: 0x17130f, tunic: 0x34466a, legs: 0xd9cfb6, dress: 0x7a4a5e, scarf: 0xd9cfb6, boy: 0x4a5e7a, girl: 0xa0605a, shoe: 0x9a8456, bareLegs: false },
  // White linen, a blue sheath dress border, reed sandals; bare legs under kilts.
  egypt: { skin: 0xb3825a, hair: 0x1d1712, tunic: 0xf4f1e8, legs: 0xd9c7a0, dress: 0xeee8d8, scarf: 0x2a4a7a, boy: 0xe8e0cc, girl: 0xd9c7a0, shoe: 0x7a5232, bareLegs: true },
  // Russet and green wool, a blue grey kirtle with a white coif.
  england: { skin: 0xe7bd9d, hair: 0x6b4628, tunic: 0x7a5a3a, legs: 0x4a5a3a, dress: 0x5a6a82, scarf: 0xece6d6, boy: 0x6a6a3a, girl: 0x8a5a4a, shoe: 0x4f3420, bareLegs: false },
  // Undyed tunics, a terracotta stola with a pale palla.
  rome: { skin: 0xd6a47e, hair: 0x2e2118, tunic: 0xd8ccb0, legs: 0xd8ccb0, dress: 0x9a5a46, scarf: 0xe9dcb8, boy: 0xc8b898, girl: 0xb8826a, shoe: 0x5a3a22, bareLegs: true },
});

/** Knee-length tunic over the hips. */
const TUNIC: Hull = { w0: 0.4, d0: 0.29, w1: 0.34, d1: 0.24, y0: 0.62, y1: 1.05 };

function palette(l: Look, cloth1: number, cloth2: number): VisualDef['palette'] {
  return { skin: l.skin, hair: l.hair, cloth1, cloth2, metal: 0x45464a, wood: 0x7a5a38, leather: l.shoe, accent: shade(cloth1, 0.8) };
}

/** A belt in the player colour at the waist. */
const belt = (p: Parts, h: Hull = PELVIS): void => p.add(Bone.Pelvis, 'player', band(h, 1.0, 0.05, 0.03));

/** A child's bigger head and hair over the body's own (kids are drawn at 0.6 scale). */
function kidHead(p: Parts, long: boolean): void {
  p.add(Bone.Head, 'skin', ball(0.15, [0, 1.62, 0.014], [0.96, 1.04, 1], 7, 5));
  p.add(Bone.Head, 'hair', ball(0.156, [0, 1.655, -0.016], [1, 0.95, 1.02], 7, 5));
  if (long) p.add(Bone.Head, 'hair', box(0.24, 0.24, 0.07, [0, 1.52, -0.11]));
}

function man(l: Look): VisualDef {
  const legs = l.bareLegs ? 'skin' : 'cloth2';
  return {
    weapon: 'staff',
    shield: false,
    palette: palette(l, l.tunic, l.legs),
    build(p) {
      addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: legs, shin: legs, foot: 'leather' });
      p.add(Bone.Pelvis, 'cloth1', hull(TUNIC));
      belt(p, TUNIC);
      // A lighter collar at the neck.
      p.add(Bone.Torso, 'cloth2', box(0.12, 0.08, 0.02, [0, 1.39, 0.112]), { color: shade(l.tunic, 1.25) });
      hair(p);
    },
  };
}

function woman(l: Look): VisualDef {
  return {
    weapon: 'staff',
    shield: false,
    palette: palette(l, l.dress, l.scarf),
    build(p) {
      addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth1', shin: 'cloth1', foot: 'leather' });
      // Long dress to the ankles, belted; an apron front in the second cloth.
      gown(p, 'cloth1', 0.1, 0.1);
      belt(p);
      p.add(Bone.Pelvis, 'cloth2', box(0.24, 0.6, 0.02, [0, 0.66, 0.15], [-5, 0, 0]), { color: shade(l.scarf, 0.95) });
      hair(p);
      headWrap(p, 'cloth2', {}, true);
      for (const s of [1, -1]) p.add(s > 0 ? Bone.ShinL : Bone.ShinR, 'cloth1', cyl(0.07, 0.075, 0.3, 6, [0.1 * s, 0.24, 0]));
    },
  };
}

function boy(l: Look): VisualDef {
  return {
    weapon: 'staff',
    shield: false,
    palette: palette(l, l.boy, l.legs),
    build(p) {
      addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth1', shin: 'skin', foot: 'leather' });
      p.add(Bone.Pelvis, 'cloth1', hull({ ...TUNIC, y0: 0.7 }));
      belt(p, TUNIC);
      kidHead(p, false);
    },
  };
}

function girl(l: Look): VisualDef {
  return {
    weapon: 'staff',
    shield: false,
    palette: palette(l, l.girl, l.scarf),
    build(p) {
      addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth1', shin: 'skin', foot: 'leather' });
      // A dress to mid shin.
      gown(p, 'cloth1', 0.3, 0.08);
      belt(p);
      kidHead(p, true);
    },
  };
}

const cache = new Map<string, VisualDef>();

/** The look of a townsperson of `kind` (FOLK_MAN 0, FOLK_WOMAN 1, FOLK_BOY 2, FOLK_GIRL 3) of `nation`. */
export function folkVisual(nation: NationId, kind: number): VisualDef {
  const key = `${nation}:${kind}`;
  let v = cache.get(key);
  if (v === undefined) {
    const l = LOOKS[nation] ?? LOOKS.england;
    v = kind === 0 ? man(l) : kind === 1 ? woman(l) : kind === 2 ? boy(l) : girl(l);
    cache.set(key, v);
  }
  return v;
}
