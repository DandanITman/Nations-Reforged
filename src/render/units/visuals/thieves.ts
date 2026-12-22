// The thieves of the camps on the hills (play-test round 17): ragged men in dark hoods and patched, dirty
// cloth, a scarf over the mouth, no shield and no nation's gear, so they never pass for a soldier. The
// player colour is only a thin belt: they may come to fight for you. Club men, bowmen and riders.

import type { VisualId } from '../../../data/units';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { shade } from './civilGear';
import { bow } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { curvedSword, quiver, selfBowProfile, SWORD_AXIS } from './m4Gear';
import { along, ball, box, cone, rod, strip, unit } from './shapes';
import type { Palette, Parts, VisualDef } from './types';

const SKIN = 0xd2a67e;
const RAG = 0x4a4034;

/** A hood with a point falling back, a collar over the shoulders and a scarf up to the eyes. */
function hood(p: Parts, color: number, scarf: number): void {
  p.add(Bone.Head, 'cloth2', ball(0.142, [0, 1.63, -0.025], [1, 1.02, 1.02], 8, 6), { color });
  p.add(Bone.Head, 'cloth2', cone(0.085, 0.2, 6, [0, 1.7, -0.15], [-118, 0, 0]), { color: shade(color, 0.9) });
  p.add(Bone.Head, 'skin', box(0.15, 0.07, 0.03, [0, 1.625, 0.108]));
  p.add(Bone.Head, 'cloth1', box(0.17, 0.09, 0.05, [0, 1.545, 0.1]), { color: scarf });
  p.add(Bone.Torso, 'cloth2', hull({ w0: 0.45, d0: 0.31, w1: 0.2, d1: 0.19, y0: 1.29, y1: 1.49 }), { color });
}

/** Patches sewn on the tunic, front and back. */
function patches(p: Parts): void {
  p.add(Bone.Torso, 'cloth2', box(0.1, 0.09, 0.014, [-0.08, 1.17, 0.112], [0, 0, 9]), { color: 0x8a7a58 });
  p.add(Bone.Torso, 'cloth2', box(0.09, 0.11, 0.014, [0.07, 1.2, -0.112], [0, 0, -12]), { color: 0x6a4a3a });
}

/** A torn tunic hem: long and short tails round the hips, and the belt in the owner's colour. */
function tornHem(p: Parts, color: number): void {
  const hem: Hull = { w0: 0.36, d0: 0.25, w1: 0.32, d1: 0.215, y0: 0.84, y1: 1.05 };
  p.add(Bone.Pelvis, 'cloth1', hull(hem), { color });
  [-0.13, -0.04, 0.05, 0.13].forEach((x, i) => {
    for (const z of [0.12, -0.12]) p.add(Bone.Pelvis, 'cloth1', box(0.075, 0.09 + 0.05 * ((i + (z > 0 ? 0 : 1)) % 2), 0.02, [x, 0.81, z]), { color: shade(color, 0.9) });
  });
  p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.045, 0.03));
}

const palette = (cloth1: number, cloth2: number): Palette => ({ skin: SKIN, hair: 0x3a2a1e, cloth1, cloth2, metal: 0x8a8c8c, wood: 0x6a4a2c, leather: 0x33271d, accent: 0x7a6a4a });

const CLUB: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: palette(0x6a5638, RAG),
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'cloth2', shin: 'skin', foot: 'leather' });
    tornHem(p, 0x6a5638);
    patches(p);
    hood(p, 0x3c3a30, 0x7a3a2c);
    // A rough club, thick at the end, with three iron nails.
    const g = p.gripR;
    const d = SWORD_AXIS;
    p.hold(Bone.ForearmR, 'wood', rod(along(g, d, -0.1), along(g, d, 0.62), 0.02, 6, 0.055));
    p.hold(Bone.ForearmR, 'wood', ball(0.06, along(g, d, 0.63), [1, 1, 1], 6, 4), { color: 0x573b22 });
    for (const t of [0.44, 0.52, 0.6]) {
      const c = along(g, d, t);
      p.hold(Bone.ForearmR, 'metal', rod([c[0] - 0.09, c[1], c[2]], [c[0] + 0.09, c[1], c[2]], 0.009, 4), { shine: 0.6 });
    }
  },
};

const BOW: VisualDef = {
  weapon: 'bow',
  shield: false,
  palette: palette(0x4c5636, 0x4a3a2a),
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'skin', cuff: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    tornHem(p, 0x4c5636);
    patches(p);
    hood(p, 0x2f3a26, 0x4a3a2a);
    quiver(p, Bone.Pelvis, [-0.22, 0.66, -0.02], [-0.2, 1.04, -0.14], 0.05, 'leather', {}, 4);
    bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), selfBowProfile(1.3, 0.14), [0, 8], 0.01, 0.018);
  },
};

const RIDER: VisualDef = {
  weapon: 'sword',
  shield: false,
  palette: palette(0x5a3a30, 0x3a332c),
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'leather', hand: 'leather', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // A sheepskin over a wine-red shirt, and a ragged cloak streaming behind.
    p.add(Bone.Torso, 'accent', hull(TORSO, 0.02), { color: 0x9a8a68 });
    p.add(Bone.Torso, 'cloth1', box(0.09, 0.4, 0.27, [0, 1.23, 0.008]));
    ridingSkirt(p, 1.03, 0.78, 0.42, 0.3, 'cloth1');
    p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.045, 0.04));
    p.add(Bone.Torso, 'cloth2', strip([[0, 1.43, -0.15], [0.03, 1.22, -0.28], [0, 1.0, -0.38]], [0.36, 0.42, 0.3], 0.025, [1, 0, 0]), { double: true });
    hood(p, 0x2c2824, 0x8a3428);
    curvedSword(p, 0.7, 0.1, ['leather', {}], 0x2a1c12);
  },
};

export const THIEF_VISUALS: Record<Extract<VisualId, `thief_${string}`>, VisualDef> = { thief_club: CLUB, thief_bow: BOW, thief_rider: RIDER };
