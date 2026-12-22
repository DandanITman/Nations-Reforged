// The horizon portraits translated to the common infantry and rider skeletons.
// Clothing above the sash moves with the torso. Split skirts follow the rider's
// thighs, leaving the horse or elephant and its seating height to UnitRenderer.
import type { UnitTypeDef } from '../../../data/units';
import { Bone } from '../rig';
import { addBody, band, hull, type Hull } from './body';
import { bow, roundShield, shaft } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { heldLance } from './m2Gear';
import { ANGULAR_BOW, curvedSword, ellipse, heldShield, patch, quiver, rect, shoulderFrame, STEEL, straightSword } from './m4Gear';
import { longCape } from './r4Heroes';
import { along, ball, box, cone, cyl, disc, dome, ring, rod, sheet, strip, taper, unit, type V3 } from './shapes';
import type { Palette, Parts, VisualDef } from './types';

const H = Bone.Head;
const T = Bone.Torso;
const P = Bone.Pelvis;
const gold = { shine: .82 };
const jade = { color: 0x18b89e, shine: .75 };
const fur = { color: 0xefdbb1 };
const jacket: Hull = { w0: .35, d0: .24, w1: .424, d1: .27, y0: 1.02, y1: 1.435 };

const steppe: Palette = {
  skin: 0xd6a072, hair: 0x241915, cloth1: 0x233b62, cloth2: 0xb73228,
  metal: 0x475365, wood: 0xa3482b, leather: 0x593629, accent: 0xf2b853,
};
const court: Palette = {
  skin: 0xebba89, hair: 0x20161a, cloth1: 0xa81e22, cloth2: 0x541120,
  metal: 0x713c2b, wood: 0xa65b2d, leather: 0x44271c, accent: 0xffcb57,
};
const angkor: Palette = {
  skin: 0xaf6641, hair: 0x271512, cloth1: 0xbe2822, cloth2: 0x7f1720,
  metal: 0xd69839, wood: 0x55251a, leather: 0x5d2b1e, accent: 0xffcf5a,
};

/** Small faceted stones are still visible as a single glint at the middle zoom. */
function jewel(p: Parts, bone: Bone, at: V3, r: number): void {
  p.add(bone, 'accent', disc(r, .017, 8, at), gold);
  p.add(bone, 'accent', ball(r * .72, [at[0], at[1], at[2] + .013], [1, 1.16, .65], 5, 3), jade);
}

function ridingDress(p: Parts, royal: boolean, bare = false): void {
  addBody(p, {
    torso: bare ? 'skin' : 'cloth1', pelvis: 'cloth2', sleeve: bare ? 'skin' : 'cloth1',
    cuff: bare ? 'skin' : 'leather', thigh: 'cloth2', shin: bare ? 'skin' : 'leather', foot: 'leather',
  });
  ridingSkirt(p, 1.03, royal ? .675 : .755, .437, .3, 'cloth1');
  const hem = royal ? .7 : .78;
  for (const s of [-1, 1]) {
    p.add(s > 0 ? Bone.ThighL : Bone.ThighR, 'accent',
      box(.04, .038, .246, [.25 * s, hem, 0], [0, 0, -8 * s]), gold);
    p.add(s > 0 ? Bone.ForearmL : Bone.ForearmR, 'accent', cyl(.05, .047, .055, 6, [s * .215, .91, 0]), gold);
  }
  p.add(P, 'accent', box(.277, .034, .037, [0, hem, .181], [-8, 0, 0]), gold);
  p.add(T, 'player', band(jacket, 1.055, .095, .018));
  p.add(T, 'accent', box(.118, .072, .029, [0, 1.055, .152]), gold);
  if (royal) longCape(p, 'player', {}, .825, ['accent', gold]);
}

/** White fleece across the shoulders and around the back of the neck. */
function mantle(p: Parts): void {
  p.add(T, 'cloth1', ball(.155, [0, 1.436, -.077], [1.58, .62, .95], 8, 4), fur);
  for (const s of [-1, 1]) {
    p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1',
      ball(.134, [.213 * s, 1.391, 0], [1, .79, 1.18], 7, 4), fur);
    p.add(T, 'cloth1', strip([[.165 * s, 1.45, .035], [.138 * s, 1.4, .132], [.09 * s, 1.306, .146]],
      [.143, .119, .045], .045, [1, 0, 0]), fur);
  }
}

/** Börte's tall flared boqta and a pair of long plaits with gold end pieces. */
function borte(p: Parts): void {
  ridingDress(p, true);
  p.add(T, 'cloth1', hull(jacket));
  p.add(T, 'cloth2', box(.109, .396, .023, [.028, 1.272, .137], [4, 0, -31]));
  p.add(T, 'accent', box(.024, .383, .028, [.074, 1.258, .135], [4, 0, -31]), gold);
  mantle(p);
  jewel(p, T, [0, 1.329, .163], .056);
  p.add(H, 'hair', ball(.123, [0, 1.622, -.033], [1, 1.08, .94], 8, 5));
  for (const s of [-1, 1]) {
    p.add(H, 'hair', strip([[.09 * s, 1.655, -.032], [.12 * s, 1.502, -.012],
      [.155 * s, 1.37, .161], [.145 * s, 1.2, .181]], [.068, .059, .055, .035], .04, [1, 0, 0]));
    p.add(H, 'accent', cyl(.023, .03, .046, 6, [.145 * s, 1.215, .181]), gold);
    p.add(H, 'accent', rod([.116 * s, 1.624, .044], [.134 * s, 1.484, .062], .012, 5, .019), gold);
    p.add(H, 'cloth1', ball(.021, [.134 * s, 1.477, .062], [1, 1.3, 1], 5, 3), fur);
  }
  p.add(H, 'cloth2', cyl(.136, .159, .11, 10, [0, 1.703, 0]));
  p.add(H, 'accent', cyl(.162, .157, .029, 10, [0, 1.656, 0]), gold);
  p.add(H, 'cloth2', cyl(.175, .103, .355, 9, [0, 1.905, -.053], [-16, 0, 0]));
  p.add(H, 'accent', cyl(.188, .182, .034, 9, [0, 2.077, -.103], [-16, 0, 0]), gold);
  p.add(H, 'player', cyl(.155, .165, .032, 9, [0, 2.102, -.111], [-16, 0, 0]));
  for (const s of [-1, 1]) p.add(H, 'accent', rod([s * .045, 1.717, .115], [s * .105, 2.101, .035], .013, 5), gold);
  jewel(p, H, [0, 1.71, .15], .055);
  curvedSword(p, .756, .118, ['accent', gold], 0x532a1e);
}

function keshig(p: Parts): void {
  ridingDress(p, false);
  p.add(T, 'metal', hull(jacket), { shine: .47 });
  for (const y of [1.135, 1.217, 1.299]) p.add(T, 'leather', band(jacket, y, .018));
  for (const s of [-1, 1]) {
    p.add(T, 'accent', box(.023, .274, .018, [.104 * s, 1.226, .133], [3, 0, -5 * s]), gold);
    p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'player', cyl(.074, .071, .124, 7, [s * .215, 1.267, 0]));
  }
  mantle(p);
  // Shallow pointed steel cap with fur brim, side flaps and streaming red tassel.
  p.add(H, 'metal', cyl(.035, .158, .175, 10, [0, 1.754, -.017], [-9, 0, 0]));
  p.add(H, 'cloth1', ring(.137, .041, [0, 1.677, 0], [5, 0, 0], undefined, 4, 10), fur);
  p.add(H, 'leather', sheet(.143, .183, .19, 9, 54, 252, [0, 1.573, -.008]), { double: true });
  p.add(H, 'accent', cyl(.026, .046, .059, 6, [0, 1.853, -.032]), gold);
  p.add(H, 'cloth2', strip([[0, 1.885, -.03], [.004, 1.872, -.105], [.01, 1.78, -.18], [.018, 1.625, -.205]],
    [.026, .06, .078, .02], .039, [1, 0, 0]));
  quiver(p, T, [.108, .973, -.196], [-.14, 1.477, -.239], .068, 'leather', {}, 5, ['accent', gold]);
  bow(p, Bone.ForearmL, p.gripL, unit(0, 1, .082), unit(0, -.082, 1), ANGULAR_BOW, [1, 5], .021, .01, { color: 0xad3e22 });
}

function courtHair(p: Parts): void {
  p.add(H, 'hair', ball(.128, [0, 1.638, -.046], [1, .98, 1.03], 8, 5));
  p.add(H, 'hair', dome(.119, [0, 1.645, -.004], [1.02, 1.02, 1.05], 8, 3));
}

/** Wu Zetian's folded silk sleeves and spreading phoenix crown with hanging beads. */
function empress(p: Parts): void {
  ridingDress(p, true);
  p.add(T, 'cloth1', hull(jacket));
  p.add(T, 'cloth2', box(.154, .34, .022, [.01, 1.273, .134], [3, 0, -29]));
  p.add(T, 'accent', box(.043, .365, .02, [.067, 1.241, .146], [3, 0, -29]), gold);
  p.add(T, 'accent', box(.041, .177, .019, [-.059, 1.374, .148], [3, 0, 36]), gold);
  jewel(p, T, [0, 1.348, .168], .046);
  courtHair(p);
  p.add(H, 'hair', ball(.138, [0, 1.747, -.091], [1.21, 1.12, .91], 8, 5));
  p.add(H, 'accent', cyl(.167, .133, .088, 10, [0, 1.723, -.006]), gold);
  for (const s of [-1, 1]) {
    const shoulder = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    p.add(shoulder, 'cloth1', ball(.109, [.225 * s, 1.374, 0], [1.17, .84, 1.22], 7, 4));
    p.add(shoulder, 'accent', cyl(.091, .108, .045, 7, [.215 * s, 1.303, 0]), gold);
    const fore = s > 0 ? Bone.ForearmL : Bone.ForearmR;
    p.add(fore, 'cloth1', cyl(.072, .12, .21, 6, [.215 * s, .999, 0]));
    p.add(fore, 'accent', cyl(.119, .124, .036, 6, [.215 * s, .906, 0]), gold);
    for (let i = 0; i < 3; i++) {
      p.add(H, 'accent', strip([[.033 * s, 1.719, .144], [.166 * s, 1.77 + i * .029, .05],
        [(.296 - i * .041) * s, 1.828 + i * .077, -.083]], [.037, .064, .008], .027, [0, 1, 0]), gold);
    }
    p.add(H, 'accent', rod([.153 * s, 1.74, .029], [.178 * s, 1.509, .045], .009), gold);
    for (const y of [1.546, 1.65]) p.add(H, 'accent', ball(.024, [.171 * s, y, .042], [1, 1.38, 1], 4, 2), jade);
  }
  p.add(H, 'accent', cone(.063, .166, 5, [0, 1.827, .119], [9, 0, 0]), gold);
  jewel(p, H, [0, 1.752, .165], .061);
  straightSword(p, { blade: .764, width: .052, guard: .155, guardSlot: 'accent', pommel: 'ring', grip: 0x94182c });
}

/** The transverse silhouette stays with the bow clip's supporting fist. */
function repeater(p: Parts): void {
  addBody(p, { torso: 'cloth1', pelvis: 'cloth2', sleeve: 'cloth1', cuff: 'leather',
    thigh: 'cloth2', shin: 'leather', foot: 'leather' });
  p.add(T, 'metal', hull(jacket), { shine: .42 });
  for (const y of [1.14, 1.225, 1.31, 1.395]) p.add(T, 'leather', band(jacket, y, .015));
  p.add(T, 'player', band(jacket, 1.067, .089, .014));
  const skirt: Hull = { w0: .551, d0: .372, w1: .343, d1: .24, y0: .681, y1: 1.032 };
  p.add(P, 'cloth1', hull(skirt));
  p.add(P, 'accent', band(skirt, .705, .029), gold);
  p.add(P, 'metal', taper(.207, .024, .139, .02, .234, [0, .891, .161], [-11, 0, 0]), { shine: .44 });
  for (const s of [-1, 1]) {
    const upper = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    p.add(upper, 'player', cyl(.076, .104, .149, 7, [.231 * s, 1.363, 0]));
    p.add(upper, 'accent', cyl(.105, .11, .034, 7, [.231 * s, 1.298, 0]), gold);
    p.add(T, 'accent', box(.027, .299, .026, [.121 * s, 1.253, .136], [3, 0, -9 * s]), gold);
  }
  courtHair(p);
  p.add(H, 'hair', cyl(.071, .054, .097, 8, [0, 1.786, -.068], [-14, 0, 0]));
  p.add(H, 'accent', cyl(.066, .062, .026, 8, [0, 1.762, -.063], [-14, 0, 0]), gold);
  p.add(H, 'wood', rod([-.127, 1.798, -.073], [.127, 1.798, -.073], .011, 5));
  p.add(H, 'cloth1', strip([[0, 1.681, -.11], [.045, 1.512, -.272], [.205, 1.49, -.381]], [.067, .055, .018], .022, [1, 0, 0]));
  quiver(p, T, [.09, 1.016, -.192], [-.12, 1.461, -.217], .062, 'leather', {}, 4, ['accent', gold]);
  const hand = Bone.ForearmL;
  const [x, y, z] = p.gripL;
  const at = (dx: number, dy: number, dz: number): V3 => [x + dx, y + dy, z + dz];
  p.hold(hand, 'wood', box(.067, .08, .719, at(0, .018, .087)));
  p.hold(hand, 'wood', box(.105, .107, .341, at(0, .104, .076)), { color: 0x633521 });
  p.hold(hand, 'accent', box(.112, .018, .351, at(0, .161, .076)), gold);
  for (const s of [-1, 1]) {
    p.hold(hand, 'accent', box(.114, .12, .029, at(0, .102, .072 + s * .134)), gold);
    p.hold(hand, 'wood', strip([at(0, .03, .36), at(s * .226, .03, .29), at(s * .407, .03, .178)],
      [.056, .046, .018], .031, [0, 1, 0]), { color: 0x633626 });
    p.hold(hand, 'cloth2', rod(at(s * .407, .03, .178), at(0, .03, -.134), .005, 3), { color: 0xe9d9bd });
  }
}

function angkorRider(p: Parts, king: boolean): void {
  ridingDress(p, king, true);
  if (!king) {
    p.add(T, 'metal', hull(jacket), { shine: .45 });
    for (const y of [1.149, 1.226, 1.303]) p.add(T, 'cloth2', band(jacket, y, .016));
  }
  // Shoulder cloth draped across the chest and an embossed pectoral.
  p.add(T, 'cloth1', box(.137, .468, .017, [.006, 1.244, .146], [3, 0, -39]));
  p.add(T, 'accent', box(.029, .432, .025, [.049, 1.221, .149], [3, 0, -39]), gold);
  p.add(T, 'accent', cyl(.1, .212, .108, 10, [0, 1.431, 0], [7, 0, 0], [1, 1, .84]), gold);
  p.add(T, 'accent', cyl(.135, .148, .029, 10, [0, 1.458, 0], [7, 0, 0], [1, 1, .89]), { color: 0xffe794, shine: .8 });
  jewel(p, T, [0, 1.339, .16], .059);
  p.add(P, 'player', box(.116, .332, .033, [-.075, .857, .191], [-9, 0, -11]));
  // Receding tiers echo the palace roofs. The king wears a broader double crown.
  p.add(H, 'hair', sheet(.113, .137, .223, 8, 66, 228, [0, 1.576, -.008]), { double: true });
  const tiers = king ? 4 : 3;
  for (let i = 0; i < tiers; i++) {
    const r = (king ? .167 : .144) - .028 * i;
    const y = 1.691 + .061 * i;
    p.add(H, 'accent', cyl(r - .028, r, .073, 8, [0, y, -.019]), gold);
    p.add(H, 'metal', cyl(r + .005, r + .005, .019, 8, [0, y - .026, -.019]), { shine: .59 });
  }
  p.add(H, 'accent', cone(.063, king ? .164 : .105, 7, [0, 1.718 + .061 * tiers, -.019]), gold);
  jewel(p, H, [0, 1.704, king ? .152 : .129], .037);
  for (const s of [-1, 1]) {
    const upper = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    p.add(upper, 'accent', cyl(.075, .067, .063, 7, [.215 * s, 1.268, 0]), gold);
    p.add(upper, 'player', taper(.181, .219, .128, .176, .099, [.226 * s, 1.385, 0], [0, 0, 11 * s]));
    p.add(upper, 'accent', box(.19, .024, .228, [.237 * s, 1.342, 0], [0, 0, 11 * s]), gold);
    if (king) {
      p.add(H, 'accent', ring(.043, .013, [.119 * s, 1.543, .005], [-90, s * 27, 0], undefined, 4, 7), gold);
      p.add(H, 'accent', strip([[.117 * s, 1.616, .023], [.182 * s, 1.721, .002],
        [.21 * s, 1.831, -.04]], [.033, .053, .009], .03, [0, 0, 1]), gold);
    }
  }
  if (king) curvedSword(p, .761, .105, ['accent', gold], 0x84221d);
  else {
    const [x, y, z] = p.gripL;
    roundShield(p, Bone.ForearmL, [x + .046, y - .048, z + .043], .238, 47);
    heldLance(p, { len: 2.47, back: .733, r: .025, head: .357, headWidth: .102, pennon: true });
  }
}

/** The camp guards carry their own arms: a Mongol glaive with a round hide shield, a Chinese halberd with a tall board. */
export function guardArms(p: Parts, mongol: boolean): void {
  const { g, d, n, at } = shoulderFrame(p);
  const F = Bone.ForearmR;
  const steel = { color: STEEL, shine: .9 };
  shaft(p, F, g, d, .5, 1.45, .018, { color: mongol ? 0x6a3a22 : 0x8a241c });
  p.hold(F, 'accent', rod(along(g, d, 1.4), along(g, d, 1.48), .026, 6), gold);
  if (mongol) {
    p.hold(F, 'metal', strip([at(1.47, 0), at(1.66, .005), at(1.82, .02), at(1.94, .035)], [.05, .088, .07, 0], .014, n), steel);
    p.hold(F, 'cloth2', rod(along(g, d, 1.27), along(g, d, 1.4), .05, 6, .022), { color: 0x241915 });
    const [x, y, z] = p.gripL;
    roundShield(p, Bone.ForearmL, [x + .03, y - .06, z + .05], .36, 12);
    return;
  }
  p.hold(F, 'metal', strip([at(1.47, 0), at(1.6, 0), at(1.86, 0)], [.045, .07, 0], .014, n), steel);
  // The side blade: a crescent on two short bars.
  p.hold(F, 'metal', strip([at(1.6, .15), at(1.49, .115), at(1.38, .15)], [.012, .055, .012], .012, n), steel);
  for (const t of [1.44, 1.54]) p.hold(F, 'metal', rod(at(t, 0), at(t, .11), .009, 4), steel);
  p.hold(F, 'cloth2', rod(along(g, d, 1.22), along(g, d, 1.4), .048, 6, .02), { color: 0xb3261c });
  const f = heldShield(p, { outline: rect(.46, .92, .07), drop: .12, board: ['wood', { color: 0x4a2a1c }], face: .9 });
  patch(p, f, ellipse(.3, .3, 12), 0, .14, .03, 'accent', gold);
  patch(p, f, ellipse(.2, .2, 10), 0, .14, .038, 'cloth2', { color: 0x8a1c1a });
  patch(p, f, rect(.36, .05), 0, -.25, .03, 'accent', gold);
}

/** Six named units retain the pose and mount chosen by their gameplay type. */
export function asiaVisual(type: UnitTypeDef, base: VisualDef): VisualDef | undefined {
  const hero = type.special === 'hero';
  if (!hero && !type.id.endsWith('_elite')) return;
  const variant = (palette: Palette, build: VisualDef['build']): VisualDef =>
    ({ ...base, weapon: type.weapon, shield: type.hasShield, palette, build });
  switch (type.nation) {
    case 'mongols': return variant(steppe, hero ? borte : keshig);
    case 'chinese': return variant(court, hero ? empress : repeater);
    case 'khmer': return variant(angkor, p => angkorRider(p, hero));
    default: return;
  }
}
