// Rome's support crews (play-test round 8, docs/feedback8-notes.md "roman-sim contract"): the Fabri
// (legion engineers, weapon family 'tool', with a shovel, an axe, a dolabra and a mallet as swappable
// items like every engineer, the big scutum slung on the back), the legionaries who work the scorpio,
// the onager and the ram (empty hands, tunics in the player colour, Imperial Gallic helmets) and the
// Byzantine gun crews of the bombard and the culverin (padded coats, felt caps, the rammer). Tunics,
// belts, caligae, scarves and helmets are the shared Roman gear (romeGear.ts).

import { Bone } from '../rig';
import { addBody, band, hull, type Hull } from './body';
import { axe, hair, mallet, PICK_LEN, TOOL_AXIS } from './civilGear';
import { armband, heldRammer, waistSash } from './m2Gear';
import { backShield, rect } from './m4Gear';
import { spade } from './m5Gear';
import { caligae, cingulum, focale, imperialGallic, montefortino, tunic } from './romeGear';
import { RO_BONE, RO_BRONZE, RO_HAIR, RO_SKIN } from './romeRiders';
import { along, box, chain, dome, offset, perp, ring, rod, strip, unit, type V3 } from './shapes';
import { ToolGroup, type Parts, type VisualDef } from './types';

const H = Bone.Head;
const T = Bone.Torso;
const IRON = 0x55585e;
const IRON_EDGE = 0x8d9298;

/** Cross product. */
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// ---------------------------------------------------------------- Fabri

/**
 * Dolabra in the Pick group: the legion's pick-axe, a straight haft and an iron head across its top,
 * an axe blade on one side and a pick point curving down on the other. The head runs along the same
 * line as the citizens' mattock (half way between forward and sideways), so the pick clip swings it.
 */
function dolabra(p: Parts, wood: number): void {
  const d = TOOL_AXIS;
  const f = perp(d, [0, 0, 1]);
  const s = unit(...cross(d, f));
  const g = p.gripR;
  const group = ToolGroup.Pick;
  const F = Bone.ForearmR;
  p.hold(F, 'wood', rod(along(g, d, -0.07), along(g, d, PICK_LEN + 0.06), 0.018, 5, 0.015), { color: wood, group });
  const h = along(g, d, PICK_LEN);
  const a = unit(f[0] + s[0], f[1] + s[1], f[2] + s[2]);
  const iron = { color: IRON, shine: 0.55, group };
  p.hold(F, 'metal', rod(along(h, d, -0.06), along(h, d, 0.05), 0.032, 6), iron);
  p.hold(F, 'metal', strip([offset(h, a, 0.02), offset(h, a, 0.11), offset(offset(h, a, 0.19), d, -0.02)], [0.06, 0.09, 0.15], 0.016, d), iron);
  p.hold(F, 'metal', strip([offset(offset(h, a, 0.185), d, -0.02), offset(offset(h, a, 0.205), d, -0.025)], [0.15, 0.155], 0.012, d), { color: IRON_EDGE, shine: 0.9, group });
  const pts: V3[] = [h, offset(offset(h, a, -0.12), d, -0.015), offset(offset(h, a, -0.22), d, -0.05), offset(offset(h, a, -0.29), d, -0.1)];
  p.hold(F, 'metal', chain(pts, 0.03, 0.006, 5), { color: IRON, shine: 0.6, group });
}

export const RO_ENGINEER: VisualDef = {
  weapon: 'tool',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: 0xc9b48e, cloth2: 0x8a6a48, metal: IRON, wood: 0x8a6a44, leather: 0x5a3420, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Legion engineer at work: an undyed wool tunic to the knee, the cingulum with its apron, caligae,
    // a plain Montefortino without cheek guards, a leather tool bag at the right hip.
    const skirt = tunic(p, { cloth: ['cloth1', {}], hem: 0.6, trim: ['cloth1', { color: 0xa8946c }] });
    cingulum(p, skirt, { strips: 3 });
    caligae(p);
    p.add(Bone.Pelvis, 'leather', box(0.07, 0.12, 0.13, [-0.225, 0.9, 0.03], [0, 0, -6]));
    hair(p);
    montefortino(p, { cheeks: false });
    // Player colour: the focale at the throat and the face of the big scutum slung on his back on a
    // strap over the left shoulder.
    focale(p, 'player');
    p.add(T, 'leather', box(0.04, 0.62, 0.25, [0, 1.23, 0], [0, 0, -34]));
    backShield(p, rect(0.56, 0.9, 0.06), [0, 1.13, -0.165], ['wood', { color: 0x6a4a2c }]);
    p.add(T, 'accent', rod([0, 1.13, -0.19], [0, 1.13, -0.24], 0.07, 8, 0.03), { color: RO_BRONZE, shine: 0.9 });
    p.add(T, 'accent', box(0.5, 0.03, 0.012, [0, 1.13, -0.188]), { color: RO_BRONZE, shine: 0.8 });
    // Tools: a shovel (Hoe group), an axe, the dolabra (Pick group) and a mallet.
    spade(p, 'shovel', 0x8a6a44);
    axe(p, 0x8a6a44);
    dolabra(p, 0x8a6a44);
    mallet(p, 0x8a6a44, 0x9a7448);
  },
};

// ---------------------------------------------------------------- engine crew

export const RO_ENGINE_CREW: VisualDef = {
  weapon: 'crew',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: RO_BONE, cloth2: 0x8a6a48, metal: IRON, wood: 0x7a5a38, leather: 0x4a2c1a, accent: RO_BRONZE },
  build(p) {
    addBody(p, { torso: ['player', { color: 0xd8d8d8 }], pelvis: 'player', sleeve: 'skin', cuff: 'skin', thigh: 'skin', shin: 'skin', foot: 'skin' });
    // Legionaries at the engines, armour off: the tunic in the player colour to the knee, a pale
    // focale, the cingulum with its studded apron, a dagger at the left hip, caligae and the Imperial
    // Gallic helmet.
    const skirt = tunic(p, { cloth: ['player', { color: 0xd8d8d8 }], hem: 0.6 });
    focale(p);
    cingulum(p, skirt, { strips: 4 });
    p.add(Bone.Pelvis, 'leather', rod([0.215, 0.98, 0.1], [0.235, 0.8, 0.12], 0.02, 5, 0.014));
    p.add(Bone.Pelvis, 'accent', box(0.06, 0.016, 0.03, [0.214, 0.99, 0.1]), { shine: 0.85 });
    caligae(p);
    hair(p);
    imperialGallic(p);
  },
};

// ---------------------------------------------------------------- gun crew

const QUILT = 0x9a7c50;

export const RO_GUN_CREW: VisualDef = {
  weapon: 'rammer',
  shield: false,
  palette: { skin: RO_SKIN, hair: RO_HAIR, cloth1: QUILT, cloth2: 0x4a3a30, metal: 0x8a8c90, wood: 0x7a5a38, leather: 0x3a2a1e, accent: 0x6a4a2e },
  build(p) {
    addBody(p, { torso: 'cloth1', pelvis: 'cloth1', sleeve: 'cloth1', cuff: 'cloth1', thigh: 'cloth2', shin: 'leather', foot: 'leather' });
    // Byzantine gunner: a quilted kavadion to the knee with stitched rows, dark trousers, boots, a
    // felt cap with a rolled brim.
    const coat: Hull = { w0: 0.35, d0: 0.25, w1: 0.415, d1: 0.265, y0: 1.02, y1: 1.43 };
    p.add(T, 'cloth1', hull(coat));
    for (const x of [-0.09, 0, 0.09]) p.add(T, 'cloth1', box(0.012, 0.38, 0.272, [x, 1.225, 0]), { color: 0x6e5634 });
    const skirt: Hull = { w0: 0.43, d0: 0.31, w1: 0.36, d1: 0.26, y0: 0.6, y1: 1.05 };
    p.add(Bone.Pelvis, 'cloth1', hull(skirt));
    p.add(Bone.Pelvis, 'cloth1', band(skirt, 0.62, 0.035), { color: 0x6e5634 });
    p.add(T, 'cloth1', box(0.05, 0.4, 0.02, [0.03, 1.23, 0.137], [0, 0, -4]), { color: 0x6e5634 });
    // Player colour: the sash, an armband and the cap's brim.
    waistSash(p, 1.0, 0.39, 0.29, 0.08, 0.26);
    armband(p, 1, 1.25, 0.07);
    p.add(H, 'cloth2', dome(0.124, [0, 1.665, -0.01], [1, 1.25, 1.05], 8, 4), { color: 0x6a2a24 });
    p.add(H, 'player', ring(0.126, 0.026, [0, 1.67, -0.01], undefined, [1, 1, 1.05], 4, 12));
    p.add(Bone.Pelvis, 'leather', box(0.08, 0.1, 0.1, [0.225, 0.92, 0.06], [0, 0, 6]), { color: 0x2a1e16 });
    heldRammer(p, 0x7a5a38);
  },
};
