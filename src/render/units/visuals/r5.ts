// Play-test round 5: guard animals (war mastiffs, war lions, Matagi hounds) are drawn by
// render/units/beast, never as rigid-part soldiers. Every VisualId still needs a part list, so each
// beast id gets this small stand-in (one box on the pelvis, weapon 'bite', no shield) that the
// soldier renderer never draws.

import type { BeastVisual } from '../../../data/units';
import { Bone } from '../rig';
import { box } from './shapes';
import type { VisualDef } from './types';

const STAND_IN: VisualDef = {
  weapon: 'bite',
  shield: false,
  palette: { skin: 0xb08060, hair: 0x2a2018, cloth1: 0x8a6a48, cloth2: 0x5a4632, metal: 0x9a9a9a, wood: 0x7a5a3a, leather: 0x5a3e28, accent: 0xb09040 },
  build(p) {
    p.add(Bone.Pelvis, 'cloth1', box(0.3, 0.3, 0.6, [0, 0.6, 0]));
  },
};

export const ROUND5_VISUALS: Record<BeastVisual, VisualDef> = {
  en_mastiff: STAND_IN,
  eg_lion: STAND_IN,
  jp_hound: STAND_IN,
};
