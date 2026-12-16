// Forge smiths (play-test round 10b, docs/IDEAS_round10.md section 6): the two free figures of each
// Forge (render/forgeWork.ts), drawn by units/ForgeSmiths.ts. Not unit types. Both are tool users (the
// work clips: the smith hammers, his helper pumps the bellows with the hoe's two-handed stroke, empty
// handed) in a leather apron over their nation's work clothes. Japan: the smith in white with a black
// eboshi cap (sword smiths still dress so), his helper in indigo with a headband. Egypt: kilts, bare
// chests. England: wool tunics and a coif. Rome: a one-shoulder exomis and Vulcan's felt cap on the
// smith. The player colour shows only as a belt, as on the townsfolk.

import { fromKits, nationKit } from '../../../data/nations';
import type { NationId } from '../../../data/nations';
import { Bone } from '../rig';
import { addBody, band, hull, PELVIS, TORSO, type Hull } from './body';
import { hair, headWrap, TOOL_AXIS } from './civilGear';
import { along, ball, box, cone, offset, perp, rod } from './shapes';
import type { Parts, Slot, VisualDef } from './types';

interface Look {
  skin: number;
  hair: number;
  /** The smith's clothes and the helper's, and their legs (hose or skin). */
  smith: number;
  helper: number;
  legs: number;
  bareLegs: boolean;
  /** Bare chest under the apron. */
  bareChest: boolean;
}

const LOOKS: Record<NationId, Look> = fromKits<Look>({
  japan: { skin: 0xdcb089, hair: 0x17130f, smith: 0xece8dc, helper: 0x34466a, legs: 0xd9cfb6, bareLegs: false, bareChest: false },
  egypt: { skin: 0xb3825a, hair: 0x1d1712, smith: 0xf4f1e8, helper: 0xe8e0cc, legs: 0xd9c7a0, bareLegs: true, bareChest: true },
  england: { skin: 0xe7bd9d, hair: 0x6b4628, smith: 0x6a4a30, helper: 0x5b5848, legs: 0x4a4a3a, bareLegs: false, bareChest: false },
  rome: { skin: 0xd6a47e, hair: 0x2e2118, smith: 0xc8b898, helper: 0xd8ccb0, legs: 0xd8ccb0, bareLegs: true, bareChest: false },
});

const APRON = 0x5a3a24;
const IRON = 0x3c3d40;
const HAFT = 0x6b4a2b;

/** Short work tunic over the hips. */
const TUNIC: Hull = { w0: 0.39, d0: 0.28, w1: 0.33, d1: 0.24, y0: 0.66, y1: 1.05 };

/** The leather apron from the chest to the knees, a strap round the neck. */
function apron(p: Parts): void {
  p.add(Bone.Torso, 'leather', box(0.3, 0.36, 0.02, [0, 1.2, 0.112]));
  p.add(Bone.Pelvis, 'leather', box(0.32, 0.5, 0.02, [0, 0.78, 0.15], [-6, 0, 0]));
  p.add(Bone.Torso, 'leather', box(0.24, 0.025, 0.2, [0, 1.42, 0]));
}

/** The smith's hammer in the right fist along the tool axis: a short haft and an iron cross-peen head. */
function hammer(p: Parts): void {
  const g = p.gripR;
  const d = TOOL_AXIS;
  const f = perp(d, [0, 0, 1]);
  p.hold(Bone.ForearmR, 'wood', rod(along(g, d, -0.06), along(g, d, 0.44), 0.016, 5, 0.014), { color: HAFT });
  const h = along(g, d, 0.44);
  p.hold(Bone.ForearmR, 'metal', rod(offset(h, f, -0.08), offset(h, f, 0.09), 0.036, 6), { color: IRON, shine: 0.6 });
}

function smithDef(faction: NationId, helper: boolean): VisualDef {
  const l = LOOKS[faction];
  const nation = nationKit(faction);
  const cloth = helper ? l.helper : l.smith;
  const legs: Slot = l.bareLegs ? 'skin' : 'cloth2';
  const chest: Slot = l.bareChest ? 'skin' : 'cloth1';
  return {
    weapon: 'tool',
    shield: false,
    palette: { skin: l.skin, hair: l.hair, cloth1: cloth, cloth2: l.legs, metal: IRON, wood: HAFT, leather: APRON, accent: 0xeeeae0 },
    build(p) {
      addBody(p, { torso: chest, pelvis: 'cloth1', sleeve: l.bareChest ? 'skin' : 'cloth1', cuff: 'skin', thigh: legs, shin: legs, foot: 'leather' });
      if (nation === 'rome') {
        // The exomis: tied over the left shoulder, the right one bare for the hammer arm.
        p.add(Bone.Torso, 'cloth1', hull(TORSO, 0.008));
        p.add(Bone.UpperArmR, 'skin', ball(0.07, [-0.215, 1.39, 0], [1, 1, 1], 6, 4));
      }
      p.add(Bone.Pelvis, 'cloth1', hull(TUNIC));
      p.add(Bone.Pelvis, 'player', band(PELVIS, 1.0, 0.05, 0.03));
      apron(p);
      hair(p);
      if (nation === 'japan') {
        if (helper) p.add(Bone.Head, 'accent', box(0.25, 0.04, 0.25, [0, 1.64, -0.004]));
        else p.add(Bone.Head, 'hair', cone(0.1, 0.24, 6, [0, 1.79, -0.02], [-12, 0, 0]), { color: 0x1d1d1f });
      } else if (nation === 'england') {
        headWrap(p, 'accent', {}, false);
      } else if (nation === 'rome' && !helper) {
        // The pileus, Vulcan's felt cap.
        p.add(Bone.Head, 'cloth2', cone(0.12, 0.2, 7, [0, 1.76, -0.01]), { color: 0x8a6a48 });
      }
      if (!helper) hammer(p);
    },
  };
}

/** The visual of a Forge's smith (with his hammer) or his helper (empty handed) for a nation. */
export function smithVisual(nation: NationId, helper: boolean): VisualDef {
  return smithDef(nation, helper);
}
