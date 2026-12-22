// The three palettes follow the faction portraits. All coordinates are in the game's
// bind pose except held items, which follow the measured fist centres of the animation.
import type { UnitTypeDef } from '../../../data/units';
import { Bone } from '../rig';
import { addBody, band, hull, TORSO, type Hull } from './body';
import { bow } from './gear';
import { ridingSkirt } from './m2Cavalry';
import { heldShield, patch, quiver, selfBowProfile, shoulderFrame, SWORD_AXIS } from './m4Gear';
import { longCape } from './r4Heroes';
import { along, ball, box, cone, cyl, disc, dome, offset, ring, rod, sheet, slab, strip, taper, unit, type V3 } from './shapes';
import { Parts, type Palette, type VisualDef } from './types';

type Culture = 'inca' | 'mexica' | 'haudenosaunee';
type Dress = 'hero' | 'elite' | 'line';
const H = Bone.Head, T = Bone.Torso, P = Bone.Pelvis, R = Bone.ForearmR, L = Bone.ForearmL;
const GOLD = 0xe8ae38, IVORY = 0xffedd0, JADE = 0x15b997;
const BRICK = 0x991c22, BLOOD = 0xd63322, PLUM = 0x532850, OCHRE = 0xe1a244;
const palettes: Record<Culture, Palette> = {
  inca: { skin: 0xa96844, hair: 0x21171c, cloth1: 0xa0222d, cloth2: 0xf1dbaf, metal: 0xb87526, wood: 0x79412a, leather: 0x6c3625, accent: GOLD },
  mexica: { skin: 0xb46c42, hair: 0x1a181a, cloth1: 0x116c62, cloth2: 0xf3ddac, metal: 0xd59931, wood: 0x6e3520, leather: 0x773d23, accent: JADE },
  haudenosaunee: { skin: 0xb27452, hair: 0x211a1a, cloth1: 0x663571, cloth2: 0xc19763, metal: 0x928173, wood: 0x5a3726, leather: 0x75462e, accent: IVORY },
};
/** Spear and dart heads: bronze, obsidian and flint. */
const POINT: Record<Culture, number> = { inca: 0xc07f2e, mexica: 0x2a2838, haudenosaunee: 0x9a9184 };
const skirt: Hull = { w0: .43, d0: .31, w1: .335, d1: .23, y0: .65, y1: 1.04 };
const supported = (type: UnitTypeDef): type is UnitTypeDef & {nation: Culture} =>
  type.nation === 'inca' || type.nation === 'mexica' || type.nation === 'haudenosaunee';

function star(r: number, inner: number, n: number): [number, number][] {
  return Array.from({ length: 2 * n }, (_, i) => {
    const a = i * Math.PI / n, radius = i % 2 ? inner : r;
    return [Math.sin(a) * radius, Math.cos(a) * radius];
  });
}

// Broad tapered feather vanes on a swept arc. A forward offset keeps adjacent
// shafts from occupying the same plane when seen edge-on.
function fan(p: Parts, count: number, reach: number, spread: number, colors: number[], back: number): void {
  for (let i = -count; i <= count; i++) {
    const a = i * spread / count;
    const s = Math.sin(a), c = Math.cos(a);
    const r = reach * (1 - .12 * Math.abs(i) / count);
    const at = (t: number): V3 => [r * t * s, 1.65 + r * t * c, back - .12 * t * t - .003 * i];
    const side: V3 = [c, -s, 0];
    const w = reach * spread * 1.14 / count;
    p.add(H, 'cloth1', strip([at(.19), at(.72), at(1)], [w * .39, w, .006], .014, side),
      { color: colors[Math.abs(i) % colors.length]! });
    p.add(H, 'cloth2', strip([at(.35), at(.58)], [w * .56, w * .78], .019, side), { color: GOLD, shine: .4 });
  }
}

function face(p: Parts, n: Culture, kind: Dress): void {
  const hero = kind === 'hero';
  const forest = n === 'haudenosaunee';
  const cat = n === 'mexica' && kind === 'elite';
  const hair = hero && forest ? 0x38302d : palettes[n].hair;
  p.add(H, 'hair', dome(.119, [0, 1.638, -.009], [1, .91, 1.06], 9, 3), { color: hair });
  p.add(H, 'hair', ball(.104, [0, 1.595, -.066], [1.06, 1.12, .75], 8, 4), { color: hair });
  for (const s of [-1, 1]) {
    // The rig supplies nose, jaw and eyebrows. Recessed eyes and high cheek marks
    // give distinct profiles even in the smaller tactical zoom.
    p.add(H, 'hair', box(.025, .009, .009, [s * .039, 1.599, .111], [0, 22 * s, 0]));
    if (!hero) p.add(H, 'cloth1', box(.046, .013, .009, [s * .055, 1.578, .097], [0, s * 33, s * 10]),
      { color: forest ? PLUM : BRICK });
    p.add(H, 'hair', rod([s * .091, 1.66, -.018], [s * .096, 1.46, -.062], .033, 5, .04), { color: hair });
    if (!cat) {
      const x = s * .121;
      const radius = forest ? .024 : hero ? .044 : .031;
      p.add(H, 'accent', disc(radius, .018, 8, [x, 1.549, .013], [0, s * 57, 0]), { shine: .8 });
      p.add(H, 'metal', disc(radius * .55, .01, 8, [x + s * .009, 1.549, .021], [0, s * 57, 0]));
    }
  }
  if (hero && forest) {
    p.add(H, 'hair', ball(.089, [0, 1.62, -.162], [1.15, .87, .9], 8, 4), { color: hair });
    p.add(H, 'hair', ring(.1, .016, [0, 1.69, -.012], [10, 0, 0]), { color: 0x645851 });
    for (const s of [-1, 1]) for (let k = 0; k < 7; k++) {
      p.add(H, 'accent', ball(.012, [s * .114, 1.68 - k * .021, -.036 + k * .008], undefined, 5, 3));
    }
    return;
  }
  if (cat) {
    fan(p, 4, .283, 1.27, [0x176756, JADE, 0x0c766c], -.078);
    // A jaguar hood with the soldier's face visible under the upper jaw.
    p.add(H, 'cloth1', ball(.149, [0, 1.716, .007], [1.04, .89, 1.06], 10, 5), { color: OCHRE });
    p.add(H, 'hair', box(.218, .043, .106, [0, 1.661, .127]));
    for (const s of [-1, 1]) {
      p.add(H, 'leather', ball(.046, [s * .119, 1.803, .004], [.9, 1, .52], 6, 3), { color: OCHRE });
      p.add(H, 'hair', disc(.025, .012, 6, [s * .12, 1.802, .024]));
      p.add(H, 'hair', box(.058, .033, .036, [s * .066, 1.739, .136], [0, s * 23, s * 18]));
      p.add(H, 'accent', disc(.012, .008, 6, [s * .065, 1.737, .156]), { color: 0xffde42 });
      p.add(H, 'cloth2', ball(.044, [s * .039, 1.686, .168], [1.27, .69, 1.04], 7, 3));
      p.add(H, 'cloth2', cone(.017, .074, 5, [s * .07, 1.63, .168], [180, 0, 0]), { color: IVORY });
      for (let i = 0; i < 3; i++) p.add(H, 'hair', disc(.017, .013, 6, [s * (.123 - .029 * i), 1.689 + .052 * i, .092 + .014 * i], [0, s * 55, 0]));
    }
    p.add(H, 'hair', taper(.022, .037, .061, .032, .031, [0, 1.706, .199]));
    return;
  }
  p.add(H, 'player', cyl(.126, .122, .046, 10, [0, 1.657, .003], undefined, [1, 1, 1.06]));
  if (forest) {
    p.add(H, 'cloth1', ring(.124, .012, [0, 1.671, 0], undefined, [1, 1, 1.06]));
    for (let k = 0; k < (kind === 'elite' ? 2 : 1); k++) {
      const start: V3 = [-.036, 1.685, -.081];
      const tip: V3 = [-.14 + .1 * k, 1.94 - .075 * k, -.2];
      p.add(H, 'accent', strip([start, along(start, unit(-.4, 1, -.38), .14), tip], [.018, .055, .006], .013, [1, 0, 0]), { color: k ? 0x996448 : IVORY });
      p.add(H, 'hair', strip([tip, offset(tip, [.01, -.042, .012])], [.012, .026], .016, [1, 0, 0]));
    }
  } else {
    const sun = n === 'inca';
    if (hero || kind === 'elite') fan(p, hero ? 6 : 4, hero ? .36 : .308, hero ? 1.37 : 1.17,
      sun ? (hero ? [GOLD, 0xfed565] : [BLOOD, BRICK]) : [BLOOD, 0xe24622, 0xa5221a], -.032);
    p.add(H, 'accent', ring(.121, .016, [0, 1.68, .006], undefined, [1, 1, 1.05], 4, 12), { shine: .7 });
    if (sun) {
      p.add(H, 'cloth1', cyl(.132, .127, .034, 12, [0, 1.65, .005]));
      p.add(H, 'accent', slab(star(hero ? .085 : .045, .032, 9), .017, [0, 1.69, .145]), { shine: .95 });
      p.add(H, 'metal', disc(.025, .022, 8, [0, 1.69, .159]));
    } else {
      // Turquoise diadem round the brow, rising to a point at the front, with a gold stud.
      p.add(H, 'metal', sheet(.142, .131, .052, 6, -66, 132, [0, 1.7, .004], undefined, [1, 1, 1.05]), { double: true });
      p.add(H, 'metal', slab([[-.052, 0], [.052, 0], [0, .088]], .014, [0, 1.722, .148], [6, 0, 0]));
      p.add(H, 'accent', disc(.02, .014, 8, [0, 1.708, .153]), { shine: .8 });
    }
  }
}

/** Shoulder cape: straight over the upper arms, then sloping in to the neck. */
const CAPE: Hull = { w0: .478, d0: .3, w1: .428, d1: .262, y0: 1.31, y1: 1.464 };
const YOKE: Hull = { w0: .428, d0: .262, w1: .215, d1: .175, y0: 1.464, y1: 1.508 };
/** Front face of the cape at height y (m forward). */
const capeFront = (y: number): number => (CAPE.d0 + (CAPE.d1 - CAPE.d0) * (y - CAPE.y0) / (CAPE.y1 - CAPE.y0)) / 2;

function cape(p: Parts, color: number): void {
  p.add(T, 'cloth1', hull(CAPE), { color });
  p.add(T, 'cloth1', hull(YOKE), { color });
  p.add(T, 'player', band(CAPE, 1.326, .034, .004));
}

function garment(p: Parts, n: Culture, kind: Dress, riding: boolean): void {
  const hero = kind === 'hero', elite = kind === 'elite';
  const forest = n === 'haudenosaunee', sun = n === 'inca', cat = n === 'mexica' && elite;
  const coat = cat ? OCHRE : forest && !hero ? 0xba8753 : palettes[n].cloth1;
  addBody(p, { torso: 'cloth2', pelvis: 'cloth1', sleeve: hero ? 'cloth1' : 'skin', cuff: 'skin',
    thigh: cat ? ['cloth2', { color: OCHRE }] : forest || riding ? 'cloth2' : 'skin', shin: 'leather', foot: 'leather' });
  p.add(T, 'cloth1', hull(TORSO, .019), { color: coat });
  p.add(P, 'player', box(.36, .088, .26, [0, 1.005, 0]));
  if (riding) ridingSkirt(p, .99, .68, .39, .23, 'cloth1', { color: coat });
  else {
    p.add(P, 'cloth2', hull(skirt), { color: cat ? OCHRE : forest ? 0xd6ad70 : IVORY });
    p.add(P, 'accent', band(skirt, .681, .028), { shine: .45 });
    p.add(P, 'player', band(skirt, .967, .055, .013));
  }
  for (const s of [-1, 1]) {
    const arm = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const fore = s > 0 ? Bone.ForearmL : Bone.ForearmR;
    const ankle = s > 0 ? Bone.ShinL : Bone.ShinR;
    p.add(arm, 'player', cyl(.076, .069, .084, 7, [s * .215, 1.327, 0]));
    p.add(fore, 'leather', cyl(.058, .047, .151, 7, [s * .215, .98, 0]));
    p.add(fore, 'accent', cyl(.053, .052, .027, 7, [s * .215, .925, 0]), { shine: .58 });
    p.add(ankle, 'cloth1', cyl(.072, .063, .078, 7, [s * .1, .389, 0]), { color: coat });
    if (elite || hero) p.add(ankle, 'accent', cyl(.058, .054, .03, 7, [s * .1, .156, 0]), { shine: .4 });
  }
  if (hero) {
    longCape(p, 'cloth1', { color: coat }, .88, ['accent', { shine: .55 }]);
    p.add(T, 'player', strip([[-.19, 1.41, -.177], [-.214, 1.17, -.312], [-.23, .894, -.399]],
      [.055, .058, .063], .021, [1, 0, 0]));
  }
  if (sun) {
    p.add(T, 'metal', band(TORSO, 1.276, .291, .025), { color: hero ? BRICK : 0xd39228, shine: .6 });
    cape(p, BLOOD);
    p.add(T, 'accent', slab(star(.092, .054, 10), .022, [-.076, 1.385, .155]), { shine: .88 });
    p.add(T, 'metal', disc(.037, .01, 8, [-.076, 1.385, .171]));
    // Alternating woven blocks across both sides of the tunic.
    for (const s of [-1, 1]) for (let row = 0; row < 3; row++) for (let k = 0; k < 6; k++) {
      if ((k + row) % 2) continue;
      p.add(P, 'cloth1', box(.061, .073, .015, [(.5 * k - 1.25) * .122, .755 + row * .071, s * (riding ? .146 : .153 - row * .007)]));
    }
  } else if (cat) {
    for (const s of [-1, 1]) {
      p.add(s > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'cloth1', ball(.087, [s * .214, 1.387, 0], [1, .99, 1.16], 7, 4), { color: OCHRE });
      for (let k = 0; k < 9; k++) {
        const y = 1.081 + .12 * Math.floor(k / 3);
        const x = .102 * (k % 3 - 1) + .023 * (k % 2);
        p.add(T, 'hair', disc(.022 + .009 * (k % 3), .018, 6, [x, y, s * (.122 + .004 * Math.floor(k / 3))]));
      }
      for (let k = 0; k < 4; k++) p.add(P, 'hair', disc(.027, .021, 5, [s * (.11 + .045 * (k % 2)), .723 + k * .066, .151 - k * .006]));
    }
    p.add(P, 'cloth2', taper(.127, .032, .164, .027, .323, [0, .825, .157], [-8, 0, 0]));
    p.add(P, 'cloth1', box(.069, .069, .018, [0, .813, .176], [0, 0, 45]), { color: BRICK });
  } else if (forest && elite) {
    // Two staggered layers of broad leaf shapes over a dark shoulder mantle.
    p.add(T, 'leather', ball(.23, [0, 1.385, -.02], [1.13, .39, .75], 9, 4), { color: 0x444522 });
    const leaves = [0x46522a, 0x778536, 0x5a6b2a, 0xa9a14e];
    for (let row = 0; row < 2; row++) for (let k = 0; k < 12; k++) {
      const a = Math.PI * (k + .44 * row) / 6, s = Math.sin(a), c = Math.cos(a);
      const pt = (r: number, y: number): V3 => [s * r, y, c * r * .68 - .01];
      p.add(T, 'cloth1', strip([pt(.083, 1.484), pt(.218 + row * .02, 1.415), pt(.281 + row * .037, 1.315 - .077 * row - .043 * (k % 2))],
        [.058, .145, .005], .019, [c, 0, -s]), { color: leaves[(k + row * 3) % 4]! });
    }
    p.add(T, 'leather', strip([[-.157, 1.385, .151], [.139, 1.036, .131]], [.044, .048], .017, [1, 0, 0]));
  } else {
    cape(p, forest ? PLUM : IVORY);
    for (let i = -3; i <= 3; i++) {
      const x = i * .056, y = 1.378 + Math.abs(i) * .013, z = capeFront(y);
      p.add(T, 'accent', box(.044, .044, .012, [x, y, z + .003], [0, 0, 45]), { color: forest ? IVORY : BRICK });
      p.add(T, 'cloth1', box(.022, .022, .012, [x, y, z + .007], [0, 0, 45]));
    }
    if (hero) for (let i = -5; i <= 5; i++) {
      p.add(T, 'accent', ball(.022, [i * .028, 1.375 + .004 * i * i, .192], undefined, 6, 3), { shine: .36 });
    }
  }
  if (forest) {
    p.add(P, 'cloth1', taper(.146, .024, .174, .027, .414, [0, .773, .166], [-7, 0, 0]));
    for (let i = 0; i < 3; i++) p.add(P, 'accent', box(.061, .061, .017, [0, .671 + .106 * i, .198 - .013 * i], [0, 0, 45]));
  }
  face(p, n, kind);
}


/** A round woven face mounted on the shield arm. Emblems sit above the player
 * colour so the field still reads when the inner details drop out at distance. */
function insignia(p: Parts, n: Culture, radius: number): void {
  const shield = heldShield(p, { outline: star(radius, radius, 9), drop: .058, yaw: 12, board: ['metal', { shine: .68 }], face: .93 });
  if (n === 'inca') {
    patch(p, shield, star(radius * .84, radius * .39, 12), 0, 0, .03, 'accent', { shine: .87 });
    p.hold(L, 'metal', disc(radius * .3, .033, 14, shield.at(0, 0, .049), [0, shield.yaw, 0]));
    p.hold(L, 'accent', disc(radius * .234, .025, 12, shield.at(0, 0, .067), [0, shield.yaw, 0]), { shine: .82 });
  } else if (n === 'mexica') {
    patch(p, shield, star(radius * .78, radius * .78, 9), 0, 0, .03, 'cloth1', { color: 0x047568 });
    for (let i = 0; i < 4; i++) {
      const w = radius * (1.2 - .245 * i);
      p.hold(L, 'metal', box(w, .19 * radius, .017, shield.at(0, (i - 1.5) * radius * .185, .047), [0, shield.yaw, 0]), { color: GOLD });
    }
    for (let i = -4; i <= 4; i++) {
      const x = i * radius * .16;
      const y = -Math.sqrt(radius * radius - x * x);
      p.hold(L, 'cloth1', strip([shield.at(x, y + .02, 0), shield.at(x * 1.09, y - .115, -.012)], [.047, .022], .018, [1, 0, 0]),
        { color: i % 2 ? JADE : 0x076356 });
    }
  } else {
    for (let i = -1; i <= 1; i++) {
      const x = radius * .48 * i;
      const w = i ? radius * .18 : radius * .29;
      patch(p, shield, [[0,w],[w,0],[0,-w],[-w,0]], x, 0, .032, 'accent', {});
    }
  }
}

function handItem(p: Parts, n: Culture, hero: boolean): void {
  const tip = n === 'mexica' ? .783 : .692;
  const at = (t: number, side = 0): V3 => offset(along(p.gripR, SWORD_AXIS, t), [side, 0, 0]);
  p.hold(R, 'wood', rod(at(-.123), at(tip), .022, 7, .028));
  p.hold(R, 'leather', rod(at(-.076), at(.108), .026, 7));
  p.hold(R, 'accent', rod(at(-.135), at(-.1), .035, 7), { shine: .62 });
  if (n === 'mexica') {
    // Dark individual teeth contrast with the broad warm wooden centre.
    p.hold(R, 'wood', strip([at(.119),at(.21),at(tip)], [.047,.112,.136], .045, [1,0,0]), { color: 0x9b5226 });
    for (const s of [-1,1]) for (let i = 0; i < 6; i++) {
      const t = .225 + i * .092;
      p.hold(R, 'metal', strip([at(t, s * .068), at(t + .084, s * .069)], [.048, .057], .029, [1,0,0]),
        { color: 0x212030, shine: .69 });
    }
    p.hold(R, 'accent', strip([at(.15), at(.196)], [.105, .121], .049, [1,0,0]));
    if (hero) for (const t of [.311, .473, .635]) p.hold(R, 'accent', ball(.036, at(t), [1,1,1], 5, 3));
  } else if (n === 'inca') {
    p.hold(R, 'metal', rod(at(tip - .17), at(tip + .044), .036, 8, .046));
    p.hold(R, 'accent', slab(star(hero ? .141 : .113, .069, hero ? 10 : 6), .055, at(tip), [31, 0, 0]), { shine: .78 });
    p.hold(R, 'metal', ball(.057, at(tip), undefined, 7, 4));
    p.hold(R, 'cloth1', rod(at(.165), at(.238), .029, 7));
  } else {
    p.hold(R, 'wood', rod(at(.527), at(tip, .06), .035, 7, .05));
    p.hold(R, 'wood', ball(.084, at(tip, .069), undefined, 8, 4));
    p.hold(R, 'cloth1', rod(at(.39), at(.491), .033, 6));
    for (const t of [.4, .467]) p.hold(R, 'accent', rod(at(t), at(t + .019), .036, 6));
    if (hero) {
      p.hold(R, 'accent', rod(at(.505), at(.556), .04, 7));
      for (const s of [-1, 1]) p.hold(R, 'cloth1', strip([at(.526), offset(at(.526), [.063 * s, -.185, -.064])], [.035, .025], .012, [1,0,0]));
    }
  }
}

/** The two-handed axe of the late line, on the haft and in the carry of the kit's Dane axe. */
function longAxe(p: Parts, n: Culture): void {
  const { g, d, at } = shoulderFrame(p);
  p.hold(R, 'wood', rod(along(g, d, -.35), along(g, d, 1.27), .02, 6, .023));
  const head = { color: POINT[n], shine: .6 };
  if (n === 'inca') {
    // A bronze crescent, a star knob behind it.
    p.hold(R, 'metal', strip([at(1.13, .01), at(1.13, .1), at(1.12, .17)], [.075, .1, .27], .02, d), head);
    p.hold(R, 'metal', cone(.034, .1, 6, at(1.13, -.055)), head);
  } else if (n === 'mexica') {
    // Obsidian teeth in a broad wooden head.
    p.hold(R, 'wood', strip([at(.84, 0), at(.92, 0), at(1.22, 0)], [.05, .13, .15], .036, at(0, 1).map((v, i) => v - at(0, 0)[i]!) as unknown as V3), { color: 0x9b5226 });
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
      p.hold(R, 'metal', strip([at(.94 + i * .073, .058 * s), at(.94 + i * .073, .108 * s)], [.064, .04], .018, d), head);
    }
  } else {
    // A ground stone wedge lashed through the haft.
    p.hold(R, 'metal', strip([at(1.12, -.075), at(1.12, .05), at(1.12, .165)], [.07, .11, .15], .042, d), { ...head, shine: .2 });
    for (const t of [1.05, 1.19]) p.hold(R, 'leather', rod(along(g, d, t - .02), along(g, d, t + .02), .032, 6));
  }
  p.hold(R, 'player', rod(along(g, d, .74), along(g, d, .82), .03, 6));
}

function kit(type: UnitTypeDef & { nation: Culture }, base: VisualDef, kind: Dress): VisualDef {
  const n = type.nation;
  return {
    palette: palettes[n], weapon: type.weapon, shield: type.hasShield,
    build(p) {
      garment(p, n, kind, type.mount !== 'none');
      if (type.weapon === 'bow') {
        quiver(p, T, [.113, .978, -.171], [-.137, 1.485, -.213], .056, 'leather', {}, 5, ['player', {}]);
        bow(p, L, p.gripL, unit(0, 1, .3), unit(0, -.3, 1), selfBowProfile(1.57, .136), [0,8], .01, .02, { color: 0x57321c });
      } else if (type.weapon === 'sword') {
        handItem(p, n, kind === 'hero');
        if (type.hasShield) insignia(p, n, kind === 'elite' ? .351 : .294);
      } else if (type.weapon === 'polearm') {
        longAxe(p, n);
        if (type.hasShield) insignia(p, n, .296);
      } else {
        // Keep the authored two-handed and throwing poses, carry-only items and
        // swappable groups for the animation system. No old armour is carried over.
        const equipment = new Parts(p.gripL, p.gripR);
        base.build(equipment);
        for (const part of equipment.list) {
          if (part.carry && !(type.hasShield && part.bone === L)) {
            // Steel spear and dart heads turn to the nation's own bronze, obsidian or flint.
            if (part.slot === 'metal' && (type.weapon === 'spear' || type.weapon === 'throw')) part.color = POINT[n];
            p.list.push(part);
          }
          else part.geo.dispose();
        }
        if (type.hasShield) insignia(p, n, type.shield === 'small' ? .239 : .296);
      }
    },
  };
}

export function americasVisual(type: UnitTypeDef, base: VisualDef): VisualDef | undefined {
  if (!supported(type)) return;
  if (type.special === 'hero') return kit(type, base, 'hero');
  if (type.id.endsWith('_elite')) return kit(type, base, 'elite');
  return;
}

export function americasRegular(type: UnitTypeDef, base: VisualDef): VisualDef | undefined {
  if (!supported(type) || type.role !== 'military' || type.special || type.id.endsWith('_elite')) return;
  return kit(type, base, 'line');
}
