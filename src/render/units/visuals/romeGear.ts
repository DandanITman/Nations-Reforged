// Rome (play-test round 8, docs/feedback8-notes.md "roman-sim contract"): shared Roman gear for the
// foot (romeFoot.ts, romeLate.ts), the riders, generals and crews (romeSupport.ts) and the civil units.
// Dress: a madder red or off-white wool tunic to the knee, the cingulum belt with its studded apron,
// caligae and the focale scarf. Armour: the bronze pectoral square, mail (lorica hamata) with shoulder
// doubling, lorica segmentata, a muscled cuirass with pteruges. Helmets: Montefortino, Imperial Gallic,
// Attic and a conical one. Shields: the curved scutum (rectangular, or oval with a spine) and the round
// parma. Weapons: the gladius, the pilum, the javelin, a composite recurve bow. Every helper takes the
// Parts and its options. Held items follow the carry poses in anim/carry.ts (see m4Gear.ts): the
// gladius along SWORD_AXIS, the scutum hung on the left forearm round the left fist like heldShield, the
// thrown javelin on the right fist in the Pot item group. Several small pieces of one colour on one bone
// are fused into one part (fuse) to keep the part count low; the triangles are what they cost.

import * as THREE from 'three';
import { NATIONS } from '../../../data/nations';
import { Bone } from '../rig';
import { band, hull, split, TORSO, type Hull, type Paint } from './body';
import { bow } from './gear';
import { ellipse, SWORD_AXIS } from './m4Gear';
import { along, ball, box, chain, cone, cyl, dirOf, disc, dome, ring, rod, sheet, slab, strip, taper, unit, type V3 } from './shapes';
import { ToolGroup, type PartOptions, type Parts, type Slot } from './types';

export const RO = NATIONS.rome;
/** Helmets, fittings and the scutum's edging. */
export const BRONZE = 0xa8743a;
/** Gilded fittings (Praetorians, officers). */
export const GILT = 0xd8b04c;
/** Polished iron (segmentata, Gallic helmets, blades): lighter than m4Gear IRON so it does not read black. */
export const IRON = 0x8d939a;
/** Mail (lorica hamata). */
export const MAIL = 0x7f868d;
/** Madder red wool tunic. */
export const MADDER = 0x8a2a22;
/** Off-white undyed wool. */
export const WOOL = 0xe4dcc8;
/** Mediterranean skin tone (the skin slot still varies per soldier). */
export const SKIN = 0xd6a47e;
export const HAIR = 0x2e2118;
export const LEATHER = 0x5a3a22;
/** Bone or ivory gladius grip. */
export const IVORY = 0xe3d6b8;
/** Wolf pelt of the velites. */
export const WOLF = 0x6e5c4a;
export const HORSEHAIR_BLACK = 0x1e1b19;
export const HORSEHAIR_RED = 0xa3231b;

const T = Bone.Torso;
const H = Bone.Head;
const P = Bone.Pelvis;
const FL = Bone.ForearmL;
const FR = Bone.ForearmR;
const DEG = Math.PI / 180;

const paint = (p: Paint): [Slot, PartOptions] => split(p);

/**
 * Several geometries as one (a part per piece would spend the part budget on studs and straps). Only
 * positions are kept: build.ts flat shades from the winding.
 */
export function fuse(geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out: number[] = [];
  for (const g of geos) {
    const n = g.index ? g.toNonIndexed() : g;
    const pos = n.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (n !== g) n.dispose();
    g.dispose();
  }
  const f = new THREE.BufferGeometry();
  f.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return f;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

function placed(g: THREE.BufferGeometry, at: V3, rot?: V3): THREE.BufferGeometry {
  _e.set((rot?.[0] ?? 0) * DEG, (rot?.[1] ?? 0) * DEG, (rot?.[2] ?? 0) * DEG, 'XYZ');
  return g.applyMatrix4(_m.compose(_v.set(at[0], at[1], at[2]), _q.setFromEuler(_e), _one));
}

/** A one sided rectangle facing +z (two triangles): painted strips, studs and borders on a surface. */
export const quad = (w: number, h: number, at: V3, rot?: V3): THREE.BufferGeometry => placed(new THREE.PlaneGeometry(w, h), at, rot);

/** A one sided flat shape from a 2D outline, facing +z: painted devices on a surface. */
export function flat(outline: readonly (readonly [number, number])[], at: V3, rot?: V3): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  outline.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  return placed(new THREE.ShapeGeometry(shape, 1), at, rot);
}

// ---------------------------------------------------------------- dress

/** A short sleeve `r` wide on the upper arm (side +1 left), capped over the shoulder ball of the body. */
function sleeve(side: number, r: number): THREE.BufferGeometry {
  const ax = 0.215 * side;
  return fuse([cyl(r, r - 0.004, 0.15, 7, [ax, 1.325, 0]), dome(r + 0.002, [ax, 1.4, 0], [1, 0.88, 1], 7, 2)]);
}

export interface TunicSpec {
  /** Tunic colour (madder red by default). */
  cloth?: Paint;
  /** Height of the hem (m); just above the knee (0.49 m) by default. */
  hem?: number;
  /** Short sleeves over the upper arms. */
  sleeves?: boolean;
  /** Clavi: two upright stripes down the chest and back. */
  clavi?: Paint;
  /** A band round the hem. */
  trim?: Paint;
}

/** Wool tunic: a skirt to the knee on the pelvis, short sleeves. The torso keeps the body's own paint. Returns the skirt. */
export function tunic(p: Parts, s: TunicSpec = {}): Hull {
  const [slot, opts] = paint(s.cloth ?? ['cloth1', { color: MADDER }]);
  const skirt: Hull = { w0: 0.42, d0: 0.31, w1: 0.34, d1: 0.245, y0: s.hem ?? 0.57, y1: 1.04 };
  p.add(P, slot, hull(skirt), opts);
  if (s.sleeves !== false) {
    for (const side of [1, -1]) p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, slot, sleeve(side, 0.072), opts);
  }
  if (s.trim) {
    const [ts, to] = paint(s.trim);
    p.add(P, ts, band(skirt, skirt.y0 + 0.02, 0.03), to);
  }
  if (s.clavi) {
    const [cs, co] = paint(s.clavi);
    const g: THREE.BufferGeometry[] = [];
    for (const x of [-0.07, 0.07]) for (const z of [1, -1]) g.push(box(0.03, 0.36, 0.01, [x, 1.24, z * 0.112]));
    p.add(T, cs, fuse(g), co);
  }
  return skirt;
}

export interface CingulumSpec {
  /** Height of the belt (m). */
  y?: number;
  /** Hanging apron strips at the front (0 for none) and their length (m). */
  strips?: number;
  len?: number;
  /** Belt leather and the bronze plates, studs and pendants. */
  leather?: Paint;
  metal?: Paint;
}

/**
 * The cingulum: a leather belt with bronze plates round the hull it wraps (the tunic skirt), and an
 * apron of studded strips hanging at the front, each ending in a pendant.
 */
export function cingulum(p: Parts, around: Hull, s: CingulumSpec = {}): void {
  const y = s.y ?? 1.0;
  const [ls, lo] = paint(s.leather ?? ['leather', {}]);
  const [ms, mo] = paint(s.metal ?? ['metal', { color: BRONZE, shine: 0.85 }]);
  p.add(P, ls, band(around, y, 0.045, 0.008), lo);
  p.add(P, ms, band(around, y, 0.026, 0.012), mo);
  const n = s.strips ?? 4;
  if (n <= 0) return;
  const len = s.len ?? 0.26;
  // The skirt's front face at height yy, and its slope (it widens toward the hem).
  const front = (yy: number): number => {
    const t = (yy - around.y0) / (around.y1 - around.y0);
    return (around.d0 + (around.d1 - around.d0) * t) / 2;
  };
  const slope = Math.atan2(front(y - len) - front(y), len) / DEG;
  const leather: THREE.BufferGeometry[] = [];
  const studs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : -0.07 + (0.14 * i) / (n - 1);
    const mid = y - 0.02 - len / 2;
    leather.push(quad(0.024, len, [x, mid, front(mid) + 0.014], [-slope, 0, 0]));
    for (const t of [0.25, 0.5, 0.75]) {
      const yy = y - 0.02 - len * t;
      studs.push(quad(0.016, 0.016, [x, yy, front(yy) + 0.017], [-slope, 0, 0]));
    }
    // The pendant: a bronze drop below the strip.
    const end = y - 0.02 - len;
    studs.push(flat([[-0.006, 0], [0.006, 0], [0.014, -0.022], [0, -0.04], [-0.014, -0.022]], [x, end + 0.004, front(end) + 0.016], [-slope, 0, 0]));
  }
  p.add(P, ls, fuse(leather), lo);
  p.add(P, ms, fuse(studs), mo);
}

/**
 * Caligae: hobnailed sandals of open strapwork. Give addBody a skin coloured foot: the sole, the heel,
 * a strap over the instep and one round the ankle leave the toes and gaps bare.
 */
export function caligae(p: Parts, leather: Paint = ['leather', {}]): void {
  const [ls, lo] = paint(leather);
  for (const side of [1, -1]) {
    const lx = 0.1 * side;
    p.add(side > 0 ? Bone.ShinL : Bone.ShinR, ls, fuse([
      box(0.108, 0.02, 0.262, [lx, 0.008, 0.045]),
      box(0.108, 0.064, 0.085, [lx, 0.04, -0.044]),
      box(0.106, 0.016, 0.026, [lx, 0.07, 0.05]),
      sheet(0.05, 0.05, 0.03, 5, 0, 360, [lx, 0.105, 0]),
    ]), lo);
  }
}

/** Focale: a wool scarf round the neck, knotted at the throat. */
export function focale(p: Parts, cloth: Paint = ['cloth2', { color: WOOL }]): void {
  const [s, o] = paint(cloth);
  p.add(T, s, fuse([ring(0.074, 0.024, [0, 1.45, 0.008], [-8, 0, 0], undefined, 3, 8), ball(0.026, [0, 1.42, 0.085], [1, 1.2, 0.8], 4, 3)]), o);
}

export interface CapeSpec {
  /** Cape colour (the player colour by default). */
  cloth?: Paint;
  /** Height of the hem at the back (m). */
  bottom?: number;
  /** Round brooch at the right shoulder. */
  brooch?: Paint;
}

/** Sagum or paludamentum: a short cape over the shoulders and down the back, pinned at the right shoulder. */
export function cape(p: Parts, s: CapeSpec = {}): void {
  const [cs, co] = paint(s.cloth ?? 'player');
  p.add(T, cs, hull({ w0: 0.48, d0: 0.32, w1: 0.24, d1: 0.21, y0: 1.29, y1: 1.47 }), co);
  // The back falls in a curve round the shoulders, not as a flat board.
  const hem = s.bottom ?? 0.82;
  p.add(T, cs, sheet(0.232, 0.292, 1.4 - hem, 7, 104, 152, [0, (1.4 + hem) / 2, 0.01], undefined, [1, 1, 0.82]), { ...co, double: true });
  const [bs, bo] = paint(s.brooch ?? ['accent', { color: GILT, shine: 0.9 }]);
  p.add(T, bs, disc(0.03, 0.02, 6, [-0.14, 1.41, 0.115]), bo);
}

/** Empty scabbard hanging at a hip (side -1 right, as the legion wore the gladius), with bronze fittings. */
export function scabbard(p: Parts, side: number, sheath: Paint = ['leather', { color: 0x3a2618 }], fittings: Paint = ['metal', { color: BRONZE, shine: 0.85 }]): void {
  const a: V3 = [0.2 * side, 1.0, 0.07];
  const b: V3 = [0.235 * side, 0.6, -0.04];
  const d = dirOf(a, b);
  const [ss, so] = paint(sheath);
  const [fs, fo] = paint(fittings);
  p.add(P, ss, rod(a, b, 0.026, 5, 0.018), so);
  p.add(P, fs, fuse([rod(along(a, d, -0.01), along(a, d, 0.04), 0.03, 5), rod(along(b, d, -0.05), b, 0.021, 4, 0.004)]), fo);
}

// ---------------------------------------------------------------- armour

export interface PectoralSpec {
  metal?: Paint;
  /** A plate on the back as well. */
  back?: boolean;
  straps?: Paint;
}

/** Bronze pectoral square on the chest (and back), on leather straps over the shoulders. */
export function pectoral(p: Parts, s: PectoralSpec = {}): void {
  const [ms, mo] = paint(s.metal ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  const plates = [box(0.2, 0.2, 0.014, [0, 1.3, 0.122]), ring(0.06, 0.008, [0, 1.3, 0.13], [-90, 0, 0], undefined, 3, 8)];
  if (s.back !== false) plates.push(box(0.2, 0.2, 0.014, [0, 1.3, -0.122]));
  p.add(T, ms, fuse(plates), mo);
  const [ls, lo] = paint(s.straps ?? ['leather', {}]);
  p.add(T, ls, fuse([-1, 1].map((x) => box(0.035, 0.03, 0.25, [0.09 * x, 1.435, 0])).concat([band(TORSO, 1.25, 0.03, 0.006)])), lo);
}

export interface MailSpec {
  color?: number;
  shine?: number;
  /** Height of the hem (m): the hips (0.84) by default. */
  hem?: number;
  /** Shoulder doubling (humeralia), its edge and the chest hook. */
  doubling?: boolean;
  edge?: Paint;
  hook?: Paint;
  /** Mail sleeves over the upper arms. */
  sleeves?: boolean;
  /** Darker rows across the torso, so scale reads as scale (lorica squamata). */
  rows?: number;
}

/** Lorica hamata (or squamata with rows): a shirt to the hips with sleeves and the doubled shoulder cape. */
export function hamata(p: Parts, s: MailSpec = {}): void {
  const m: PartOptions = { color: s.color ?? MAIL, shine: s.shine ?? 0.45 };
  p.add(T, 'metal', hull(TORSO, 0.014), m);
  p.add(P, 'metal', hull({ w0: 0.38, d0: 0.285, w1: 0.345, d1: 0.25, y0: s.hem ?? 0.84, y1: 1.045 }), m);
  if (s.sleeves !== false) {
    for (const side of [1, -1]) p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'metal', sleeve(side, 0.078), m);
  }
  if (s.rows) {
    const g: THREE.BufferGeometry[] = [];
    for (let i = 0; i < s.rows; i++) g.push(band(TORSO, 1.06 + (0.26 * i) / Math.max(1, s.rows - 1), 0.012, 0.016));
    p.add(T, 'metal', fuse(g), { color: 0x5c6167, shine: 0.3 });
  }
  if (s.doubling === false) return;
  const cap: Hull = { w0: 0.47, d0: 0.3, w1: 0.23, d1: 0.205, y0: 1.31, y1: 1.47 };
  p.add(T, 'metal', hull(cap), m);
  const [es, eo] = paint(s.edge ?? ['leather', {}]);
  p.add(T, es, band(cap, 1.32, 0.022, 0.005), eo);
  const [hs, ho] = paint(s.hook ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  p.add(T, hs, fuse([-1, 1].map((x) => ball(0.022, [0.07 * x, 1.33, 0.138], [1, 1, 0.5], 5, 3)).concat([box(0.12, 0.012, 0.01, [0, 1.33, 0.142])])), ho);
}

export interface SegmentataSpec {
  /** Plate iron and the brass hinges and buckles. */
  iron?: number;
  fittings?: Paint;
  /** Curved lames over the shoulders. */
  shoulders?: boolean;
}

/**
 * Lorica segmentata: girth hoops round the lower torso over a dark lining that shows in the gaps,
 * breast and back plates, a collar, curved lames over the shoulders, brass hinges and buckles down the front.
 */
export function segmentata(p: Parts, s: SegmentataSpec = {}): void {
  const iron: PartOptions = { color: s.iron ?? IRON, shine: 0.8 };
  const lined: Hull = { ...TORSO, w0: TORSO.w0 + 0.024, d0: TORSO.d0 + 0.024, w1: TORSO.w1 + 0.024, d1: TORSO.d1 + 0.024 };
  p.add(T, 'leather', hull(lined), { color: 0x2c2826 });
  p.add(T, 'metal', fuse([1.06, 1.125, 1.19, 1.255].map((y) => band(lined, y, 0.055, 0.008))), iron);
  p.add(T, 'metal', hull({ w0: lined.w0 + 0.008, d0: lined.d0 + 0.016, w1: lined.w1 + 0.016, d1: lined.d1 + 0.016, y0: 1.29, y1: 1.43 }), iron);
  const [fs, fo] = paint(s.fittings ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  const fit: THREE.BufferGeometry[] = [quad(0.016, 0.3, [0, 1.17, 0.13])];
  for (const y of [1.34, 1.4]) for (const x of [-1, 1]) fit.push(quad(0.034, 0.022, [0.05 * x, y, 0.138]));
  for (const y of [1.09, 1.22]) fit.push(quad(0.05, 0.018, [0, y, 0.132]));
  p.add(T, fs, fuse(fit), fo);
  if (s.shoulders === false) return;
  for (const side of [1, -1]) {
    const ax = 0.215 * side;
    const out = side > 0 ? 90 : 270;
    p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, 'metal', fuse([
      dome(0.086, [ax, 1.4, 0], [1, 0.7, 1.08], 7, 2),
      sheet(0.084, 0.088, 0.05, 5, out - 100, 200, [ax, 1.37, 0]),
      sheet(0.078, 0.083, 0.05, 5, out - 100, 200, [ax, 1.325, 0]),
      sheet(0.072, 0.077, 0.045, 5, out - 95, 190, [ax, 1.282, 0]),
    ]), iron);
  }
}

export interface CuirassSpec {
  metal?: Paint;
  /** Pteruges: leather strips round the waist and the upper arms. */
  pteruges?: Paint;
  /** Strips round the waist. */
  strips?: number;
  /** Height of the pteruges' hem (m). */
  hem?: number;
}

/** Muscled cuirass (Praetorians, officers, generals): sculpted chest and belly, a flared lower edge, pteruges below. */
export function muscleCuirass(p: Parts, s: CuirassSpec = {}): void {
  const [ms, mo] = paint(s.metal ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  const plate: Hull = { w0: 0.34, d0: 0.25, w1: 0.41, d1: 0.265, y0: 1.0, y1: 1.43 };
  p.add(T, ms, hull(plate), mo);
  p.add(T, ms, fuse([
    ...[-1, 1].map((x) => ball(0.075, [0.075 * x, 1.33, 0.115], [1, 0.72, 0.42], 5, 3)),
    box(0.012, 0.22, 0.014, [0, 1.17, 0.136]),
    taper(0.36, 0.27, 0.34, 0.255, 0.035, [0, 1.0, 0]),
  ]), mo);
  const [ps, po] = paint(s.pteruges ?? ['leather', { color: 0xe6dcc4 }]);
  const n = s.strips ?? 9;
  const hem = s.hem ?? 0.78;
  const g: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    // Round the front and sides of the waist (the back is under the cape or plain).
    const a = (-110 + (220 * i) / (n - 1)) * DEG;
    g.push(quad(0.05, 0.99 - hem, [Math.sin(a) * 0.2, (0.99 + hem) / 2, Math.cos(a) * 0.155], [0, a / DEG, 0]));
  }
  p.add(P, ps, fuse(g), { ...po, double: true });
  for (const side of [1, -1]) {
    p.add(side > 0 ? Bone.UpperArmL : Bone.UpperArmR, ps, sheet(0.07, 0.078, 0.12, 7, 0, 360, [0.215 * side, 1.3, 0]), { ...po, double: true });
  }
}

// ---------------------------------------------------------------- helmets

export type Plume = 'none' | 'tuft' | 'feathers' | 'crest';

export interface HelmetSpec {
  /** Bowl colour (bronze for Montefortino and Attic, iron for Imperial Gallic) and shine. */
  metal?: Paint;
  /** Edging, bosses and the crest holder. */
  trim?: Paint;
  /** Hinged cheek guards. */
  cheeks?: boolean;
  /** Top knob (Montefortino) or crest holder. */
  knob?: boolean;
  /** Montefortino plume: a horsehair tuft on the knob, three tall feathers (hastati) or a fore and aft crest. */
  plume?: Plume;
  /** Plume or crest colour (black horsehair by default). */
  plumeColor?: Paint;
  /** Imperial Gallic and Attic crest: none, the holder knob only, side to side (centurions) or fore and aft. */
  crest?: 'none' | 'knob' | 'transverse' | 'foreaft';
}

const bronzeHelm: Paint = ['metal', { color: BRONZE, shine: 0.9 }];

/** Cheek guards as flat plates down both sides of the face, `top` the hinge height. */
function cheekGuards(top: number, w: number, len: number): THREE.BufferGeometry {
  const g: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    g.push(...strip([[0.118 * s, top, 0.035], [0.096 * s, top - len, 0.05]], [w, w * 0.5], 0.01, [0, 0, 1]));
  }
  return fuse(g);
}

/** Fore and aft (rot 90) or side to side crest: a half disc of horsehair `len` long and `h` tall standing at `y`. */
function crestSlab(y: number, len: number, h: number, z: number, foreAft: boolean): THREE.BufferGeometry {
  const out: [number, number][] = [];
  for (let i = 0; i <= 7; i++) {
    const a = (i / 7) * Math.PI;
    out.push([Math.cos(a) * len * 0.5, Math.sin(a) * h]);
  }
  return slab(out, 0.04, [0, y, z], foreAft ? [0, 90, 0] : undefined);
}

/** A horsehair plume, a crest or three feathers over the knob at `top`. */
function plume(p: Parts, kind: Plume, top: number, color: Paint): void {
  if (kind === 'none') return;
  const [s, o] = paint(color);
  if (kind === 'tuft') {
    p.add(H, s, fuse(chain([[0, top, 0.005], [0, top + 0.08, -0.06], [0, top + 0.05, -0.16], [0, top - 0.06, -0.22]], 0.04, 0.016, 5)), o);
  } else if (kind === 'feathers') {
    const g: THREE.BufferGeometry[] = [];
    for (const x of [-1, 0, 1]) {
      g.push(...strip([[0.05 * x, top - 0.02, 0.0], [0.075 * x, top + 0.2, -0.02], [0.095 * x, top + 0.4, -0.05]], [0.014, 0.045, 0], 0.008, [1, 0, 0]));
    }
    p.add(H, s, fuse(g), o);
  } else {
    p.add(H, s, crestSlab(top - 0.02, 0.32, 0.13, -0.02, true), o);
  }
}

/** Montefortino: a tall bronze bowl with a top knob, a rolled rim, a small neck flange and cheek guards. */
export function montefortino(p: Parts, s: HelmetSpec = {}): void {
  const [ms, mo] = paint(s.metal ?? bronzeHelm);
  p.add(H, ms, dome(0.124, [0, 1.65, 0.005], [1, 1.12, 1.07], 8, 3), mo);
  p.add(H, ms, fuse([
    sheet(0.127, 0.13, 0.02, 10, 0, 360, [0, 1.656, 0.005], undefined, [1, 1, 1.07]),
    sheet(0.13, 0.162, 0.024, 5, 135, 90, [0, 1.64, 0.005], undefined, [1, 1, 1.07]),
  ]), { ...mo, double: true });
  if (s.cheeks !== false) p.add(H, ms, cheekGuards(1.645, 0.1, 0.13), mo);
  if (s.knob !== false) p.add(H, ms, fuse([rod([0, 1.775, 0.005], [0, 1.81, 0.005], 0.013, 5), ball(0.022, [0, 1.82, 0.005], [1, 0.8, 1], 6, 4)]), mo);
  plume(p, s.plume ?? 'none', 1.84, s.plumeColor ?? ['hair', { color: HORSEHAIR_BLACK }]);
}

/**
 * Imperial Gallic (the legion's iron helmet): a round iron bowl, a brow ridge standing forward, a wide
 * sloping neck guard edged in bronze, broad cheek guards, a crest holder or a crest for officers.
 */
export function imperialGallic(p: Parts, s: HelmetSpec = {}): void {
  const [ms, mo] = paint(s.metal ?? ['metal', { color: IRON, shine: 0.85 }]);
  const [ts, to] = paint(s.trim ?? bronzeHelm);
  p.add(H, ms, dome(0.126, [0, 1.65, -0.005], [1, 1.04, 1.08], 8, 3), mo);
  p.add(H, ms, fuse([
    sheet(0.13, 0.15, 0.024, 6, -62, 124, [0, 1.662, -0.005], undefined, [1, 1, 1.08]),
    sheet(0.13, 0.2, 0.06, 7, 112, 136, [0, 1.627, -0.012], undefined, [1, 1, 1.05]),
  ]), { ...mo, double: true });
  if (s.cheeks !== false) p.add(H, ms, cheekGuards(1.648, 0.11, 0.15), mo);
  const trim: THREE.BufferGeometry[] = [sheet(0.2, 0.204, 0.014, 7, 112, 136, [0, 1.593, -0.012], undefined, [1, 1, 1.05])];
  // Bosses on the brow and the cheek guards, the holder on the crown.
  for (const x of [-1, 1]) trim.push(ball(0.016, [0.117 * x, 1.6, 0.05], [0.5, 1, 1], 4, 3));
  const crest = s.crest ?? 'knob';
  if (crest !== 'none') trim.push(cyl(0.016, 0.02, 0.03, 6, [0, 1.79, -0.005]));
  p.add(H, ts, fuse(trim), to);
  if (crest === 'transverse' || crest === 'foreaft') {
    const [cs, co] = paint(s.plumeColor ?? ['cloth1', { color: HORSEHAIR_RED }]);
    p.add(H, cs, crestSlab(1.8, 0.34, 0.14, -0.005, crest === 'foreaft'), co);
  }
}

/**
 * Attic helmet (Praetorians, officers): a tall bowl with a raised diadem over the brow, cheek guards, a
 * short neck guard and a tall fore and aft crest whose horsehair falls down the back.
 */
export function atticHelmet(p: Parts, s: HelmetSpec = {}): void {
  const [ms, mo] = paint(s.metal ?? bronzeHelm);
  const [ts, to] = paint(s.trim ?? ['accent', { color: GILT, shine: 0.95 }]);
  p.add(H, ms, dome(0.128, [0, 1.65, 0], [1, 1.12, 1.1], 8, 3), mo);
  p.add(H, ms, sheet(0.13, 0.158, 0.05, 6, 128, 104, [0, 1.63, 0]), { ...mo, double: true });
  if (s.cheeks !== false) p.add(H, ms, cheekGuards(1.648, 0.1, 0.14), mo);
  p.add(H, ts, sheet(0.134, 0.132, 0.065, 6, -58, 116, [0, 1.69, 0.0], undefined, [1, 1, 1.1]), { ...to, double: true });
  if ((s.crest ?? 'foreaft') === 'none') return;
  const [cs, co] = paint(s.plumeColor ?? 'player');
  p.add(H, cs, fuse([crestSlab(1.79, 0.36, 0.2, -0.02, true), ...strip([[0, 1.84, -0.19], [0, 1.7, -0.23], [0, 1.56, -0.22]], [0.04, 0.05, 0.03], 0.03, [1, 0, 0])]), co);
}

/** Conical helmet (Eastern archers): an iron cone with a bronze rim and finial, a mail curtain behind (aventail). */
export function conicalHelmet(p: Parts, s: HelmetSpec & { aventail?: Paint | null } = {}): void {
  const [ms, mo] = paint(s.metal ?? ['metal', { color: IRON, shine: 0.85 }]);
  const [ts, to] = paint(s.trim ?? bronzeHelm);
  p.add(H, ms, cone(0.128, 0.24, 8, [0, 1.77, 0.0], undefined, [1, 1, 1.06]), mo);
  p.add(H, ts, fuse([sheet(0.13, 0.132, 0.03, 8, 0, 360, [0, 1.663, 0], undefined, [1, 1, 1.06]), ball(0.016, [0, 1.895, 0], [1, 1.4, 1], 5, 3)]), to);
  if (s.aventail === null) return;
  const [as, ao] = paint(s.aventail ?? ['metal', { color: MAIL, shine: 0.45 }]);
  p.add(H, as, sheet(0.13, 0.15, 0.12, 8, 70, 220, [0, 1.6, 0]), { ...ao, double: true });
}

/**
 * Wolf pelt worn over the helmet by the velites: the wolf's head on the crown with its muzzle over the
 * brow and two ears, the pelt down the back with the forepaws knotted over the chest.
 */
export function wolfPelt(p: Parts, fur: Paint = ['leather', { color: WOLF }]): void {
  const [s, o] = paint(fur);
  p.add(H, s, fuse([
    ball(0.138, [0, 1.735, -0.015], [1, 0.62, 1.16], 7, 4),
    rod([0, 1.765, 0.07], [0, 1.735, 0.215], 0.052, 5, 0.03),
    ...[-1, 1].map((x) => cone(0.028, 0.07, 4, [0.07 * x, 1.81, 0.03])),
    ...strip([[0, 1.73, -0.11], [0, 1.6, -0.16]], [0.22, 0.26], 0.02, [1, 0, 0]),
  ]), o);
  p.add(H, 'hair', ball(0.022, [0, 1.735, 0.24], [1, 0.8, 1], 4, 3), { color: 0x1a1612 });
  p.add(T, s, fuse([
    ...strip([[0, 1.5, -0.14], [0, 1.2, -0.17], [0, 0.98, -0.18]], [0.3, 0.34, 0.22], 0.02, [1, 0, 0]),
    ...[-1, 1].flatMap((x) => strip([[0.13 * x, 1.46, 0.02], [0.08 * x, 1.39, 0.12], [0.02 * x, 1.34, 0.13]], [0.06, 0.05, 0.04], 0.018, [0, 0, 1])),
    rod([0, 0.99, -0.18], [0.03, 0.78, -0.2], 0.035, 5, 0.015),
  ]), o);
}

// ---------------------------------------------------------------- shields

/** Face frame of a curved shield: points on its face and the face's facing (the curve turns it). */
export interface CurvedFrame {
  /** A point on the face, `x` meters along the curve (+ toward the bearer's left, +x), `y` up from the centre, `dz` out of it. */
  at(x: number, y: number, dz: number): V3;
  /** Facing of the face at `x` along the curve (degrees about y, 0 = +z). */
  yawAt(x: number): number;
  /** Width along the curve and height of the board (m). */
  readonly w: number;
  readonly h: number;
}

function curvedFrame(c: V3, r: number, yaw: number, w: number, h: number): CurvedFrame {
  const sn = Math.sin(yaw * DEG);
  const cs = Math.cos(yaw * DEG);
  return {
    w,
    h,
    at(x, y, dz) {
      const a = x / r;
      const lx = (r + dz) * Math.sin(a);
      const lz = (r + dz) * Math.cos(a) - r;
      return [c[0] + lx * cs + lz * sn, c[1] + y, c[2] - lx * sn + lz * cs];
    },
    yawAt: (x) => yaw + x / r / DEG,
  };
}

/** Flat geometry authored in face space (x along the curve, y up, z out) wrapped onto the curved face. */
export function onFace(f: CurvedFrame, g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = fuse([g]);
  const pos = n.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const v = f.at(pos.getX(i), pos.getY(i), pos.getZ(i));
    pos.setXYZ(i, v[0], v[1], v[2]);
  }
  return n;
}

/**
 * Curved panel in face space at `dz`: `cols` upright strips across `w`, each running from the bottom
 * to the top `edge(x)` gives. `ease` packs the strips toward the sides (an oval's tight ends); `back`
 * turns it to face -z (the back of a board, whose front another layer covers).
 */
function panel(w: number, cols: number, edge: (x: number) => readonly [number, number], ease: boolean, dz: number, back = false): THREE.BufferGeometry {
  const xs: number[] = [];
  for (let i = 0; i <= cols; i++) {
    const t = -1 + (2 * i) / cols;
    xs.push((w / 2) * (ease ? Math.sin((t * Math.PI) / 2) : t));
  }
  const out: number[] = [];
  for (let i = 0; i < cols; i++) {
    const x0 = xs[i]!;
    const x1 = xs[i + 1]!;
    const [b0, t0] = edge(x0);
    const [b1, t1] = edge(x1);
    if (back) out.push(x0, b0, dz, x1, t1, dz, x1, b1, dz, x0, b0, dz, x0, t0, dz, x1, t1, dz);
    else out.push(x0, b0, dz, x1, b1, dz, x1, t1, dz, x0, b0, dz, x1, t1, dz, x0, t0, dz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return g;
}

export interface ScutumSpec {
  /** Width along the curve and height (m). */
  w?: number;
  h?: number;
  /** Radius of the curve (m). */
  r?: number;
  /** Centre below the left fist (m) and the face turned toward the left (degrees). */
  drop?: number;
  yaw?: number;
  /** The back of the board (leather over plywood). */
  board?: Paint;
  /** The bronze edging showing round the face. */
  rim?: Paint;
  /** Player face shade (white = pure player colour). */
  faceColor?: number;
  /** The boss. */
  boss?: Paint;
}

/** Board, rim and player face of a curved shield on the left forearm (shield carry). */
function curvedShield(p: Parts, s: ScutumSpec, w: number, h: number, r: number, oval: boolean, cols: number): CurvedFrame {
  const gl = p.gripL;
  const c: V3 = [gl[0] + 0.03, gl[1] - (s.drop ?? 0.29), gl[2] + 0.055];
  const f = curvedFrame(c, r, s.yaw ?? 12, w, h);
  const edge = (ww: number, hh: number) => (x: number): [number, number] => {
    const k = oval ? Math.sqrt(Math.max(0, 1 - ((2 * x) / ww) ** 2)) : 1;
    return [(-hh / 2) * k, (hh / 2) * k];
  };
  const [bs, bo] = paint(s.board ?? ['wood', { color: 0x806040 }]);
  const [rs, ro] = paint(s.rim ?? ['metal', { color: BRONZE, shine: 0.8 }]);
  p.hold(FL, bs, onFace(f, panel(w, cols, edge(w, h), oval, 0, true)), bo);
  p.hold(FL, rs, onFace(f, panel(w, cols, edge(w, h), oval, 0.004)), ro);
  const fw = w - 0.05;
  const fh = h - 0.05;
  p.hold(FL, 'player', onFace(f, panel(fw, cols, edge(fw, fh), oval, 0.009)), { color: s.faceColor });
  return f;
}

/**
 * The Imperial scutum: a curved rectangle (about 0.66 m across, 1.05 m tall) of leather-covered
 * plywood, the face in the player colour, bronze edging with thick side rails and a square boss
 * plate with a round umbo. Returns the face frame for a motif (scutumWings, scutumScorpion).
 */
export function scutum(p: Parts, s: ScutumSpec = {}): CurvedFrame {
  const w = s.w ?? 0.72;
  const h = s.h ?? 1.05;
  const f = curvedShield(p, s, w, h, s.r ?? 0.5, false, 8);
  const [rs, ro] = paint(s.rim ?? ['metal', { color: BRONZE, shine: 0.8 }]);
  p.hold(FL, rs, fuse([-1, 1].map((x) => box(0.018, h, 0.024, f.at((x * w) / 2, 0, 0.004), [0, f.yawAt((x * w) / 2), 0]))), ro);
  const [bs, bo] = paint(s.boss ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  p.hold(FL, bs, fuse([onFace(f, box(0.17, 0.17, 0.012, [0, 0, 0.016])), dome(0.062, f.at(0, 0, 0.02), [1, 0.6, 1], 7, 2, [90, 0, -f.yawAt(0)])]), bo);
  return f;
}

/**
 * The Republican scutum: a tall curved oval (about 0.68 by 1.14 m) with a wooden spine (spina) down
 * the middle and a long bronze boss over the hand grip. Returns the face frame.
 */
export function ovalScutum(p: Parts, s: ScutumSpec = {}): CurvedFrame {
  const w = s.w ?? 0.7;
  const h = s.h ?? 1.14;
  const f = curvedShield(p, { drop: 0.27, ...s }, w, h, s.r ?? 0.55, true, 12);
  const [bs, bo] = paint(s.boss ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  p.hold(FL, 'wood', onFace(f, box(0.04, h * 0.9, 0.016, [0, 0, 0.016])));
  p.hold(FL, bs, fuse([onFace(f, box(0.1, 0.22, 0.016, [0, 0, 0.026])), dome(0.05, f.at(0, 0, 0.03), [1, 0.6, 1.8], 7, 2, [90, 0, -f.yawAt(0)])]), bo);
  return f;
}

/** Wing outline for the right side of the boss (x out from 0), feathered at the tip. */
const WING: readonly (readonly [number, number])[] = [
  [0, 0.016], [0.05, 0.042], [0.11, 0.058], [0.175, 0.052], [0.15, 0.03], [0.17, 0.018],
  [0.14, 0.004], [0.152, -0.01], [0.115, -0.02], [0.06, -0.026], [0, -0.016],
];

/** Outline of a flat ribbon along a 2D polyline, `hw` half wide at each point. */
function ribbon(pts: readonly (readonly [number, number])[], hw: readonly number[]): [number, number][] {
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / l;
    const ny = (b[0] - a[0]) / l;
    const [x, y] = pts[i]!;
    left.push([x + nx * hw[i]!, y + ny * hw[i]!]);
    right.push([x - nx * hw[i]!, y - ny * hw[i]!]);
  }
  return [...left, ...right.reverse()];
}

/** Painted devices stand this far out of the board (the face is at 0.009). */
const PAINT = 0.013;

/** A zigzag thunderbolt from (x, y0) to (x, y1) in face space, ending in an arrowhead. */
function bolt(y0: number, y1: number, x: number): THREE.BufferGeometry[] {
  const k = y1 - y0;
  const s = Math.sign(k);
  const zig: [number, number][] = [[x, y0], [x + 0.035, y0 + k * 0.35], [x - 0.035, y0 + k * 0.6], [x, y0 + k * 0.85]];
  return [flat(ribbon(zig, [0.012, 0.012, 0.012, 0.012]), [0, 0, PAINT]), flat([[-0.035, 0], [0.035, 0], [0, 0.07 * s]], [x, y0 + k * 0.85, PAINT])];
}

export interface MotifSpec {
  /** Motif paint (the accent slot, gold, by default). */
  paint?: Paint;
  /** Thin border inside the edge. */
  border?: boolean;
  /** Wings either side of the boss. */
  wings?: boolean;
  /** Thunderbolts above and below the boss (2) or to the four corners (4). */
  bolts?: 0 | 2 | 4;
}

/** The legion's shield device in gold on the face: wings beside the boss, thunderbolts, a border line. */
export function scutumWings(p: Parts, f: CurvedFrame, s: MotifSpec = {}): void {
  const [ms, mo] = paint(s.paint ?? ['accent', { shine: 0.6 }]);
  const g: THREE.BufferGeometry[] = [];
  const hw = f.w / 2 - 0.055;
  const hh = f.h / 2 - 0.055;
  if (s.border !== false) {
    for (const y of [-hh, hh]) g.push(quad(hw * 2 + 0.016, 0.016, [0, y, PAINT]));
    for (const x of [-hw, hw]) g.push(quad(0.016, hh * 2 - 0.016, [x, 0, PAINT]));
  }
  if (s.wings !== false) {
    g.push(flat(WING, [0.095, 0, PAINT]));
    g.push(flat(WING.map(([x, y]) => [-x, y] as const), [-0.095, 0, PAINT]));
  }
  const bolts = s.bolts ?? 2;
  if (bolts === 2) for (const k of [1, -1]) g.push(...bolt(0.1 * k, (hh - 0.03) * k, 0));
  if (bolts === 4) for (const k of [1, -1]) for (const x of [-0.12, 0.12]) g.push(...bolt(0.1 * k, (hh - 0.04) * k, x));
  p.hold(FL, ms, onFace(f, fuse(g)), mo);
}

/** The Praetorian scorpion in gold above the boss (pair it with scutumWings for the wings and border). */
export function scutumScorpion(p: Parts, f: CurvedFrame, at = 0.24, s: Pick<MotifSpec, 'paint'> = {}): void {
  const [ms, mo] = paint(s.paint ?? ['accent', { shine: 0.6 }]);
  const g: THREE.BufferGeometry[] = [];
  // Body down the face, the tail curling up over it, two claws reaching down from the head, four legs a side.
  g.push(flat(ellipse(0.05, 0.14, 8), [0, at, PAINT]));
  g.push(flat(ribbon([[0, at + 0.06], [0.03, at + 0.12], [0.02, at + 0.17], [-0.03, at + 0.17], [-0.045, at + 0.13]], [0.013, 0.011, 0.009, 0.007, 0.002]), [0, 0, PAINT]));
  for (const x of [-1, 1]) {
    g.push(flat(ribbon([[0.015 * x, at - 0.06], [0.05 * x, at - 0.09], [0.04 * x, at - 0.135]], [0.007, 0.006, 0.012]), [0, 0, PAINT]));
    for (const y of [-0.03, 0.0, 0.03]) g.push(quad(0.06, 0.008, [0.045 * x, at + y, PAINT], [0, 0, x * 18]));
  }
  p.hold(FL, ms, onFace(f, fuse(g)), mo);
}

export interface ParmaSpec {
  /** Radius (m), centre below the left fist (m), face turned toward the left (degrees). */
  r?: number;
  drop?: number;
  yaw?: number;
  board?: Paint;
  rim?: Paint;
  boss?: Paint;
}

/** The parma: a round shield of the velites, the face in the player colour, a bronze rim and boss. */
export function parma(p: Parts, s: ParmaSpec = {}): void {
  const gl = p.gripL;
  const r = s.r ?? 0.36;
  const yaw = s.yaw ?? 12;
  const c: V3 = [gl[0] + 0.03, gl[1] - (s.drop ?? 0.06), gl[2] + 0.05];
  const sn = Math.sin(yaw * DEG);
  const cs = Math.cos(yaw * DEG);
  const fwd = (d: number): V3 => [c[0] + sn * d, c[1], c[2] + cs * d];
  const [bs, bo] = paint(s.board ?? ['wood', {}]);
  const [rs, ro] = paint(s.rim ?? ['metal', { color: BRONZE, shine: 0.8 }]);
  const [os, oo] = paint(s.boss ?? ['metal', { color: BRONZE, shine: 0.9 }]);
  p.hold(FL, bs, disc(r, 0.03, 12, c, [0, yaw, 0]), bo);
  p.hold(FL, 'player', disc(r * 0.9, 0.01, 12, fwd(0.018), [0, yaw, 0]));
  p.hold(FL, rs, sheet(r + 0.006, r + 0.006, 0.04, 12, 0, 360, fwd(0.005), [90, 0, -yaw]), { ...ro, double: true });
  p.hold(FL, os, dome(r * 0.2, fwd(0.02), [1, 0.6, 1], 7, 3, [90, 0, -yaw]), oo);
}

// ---------------------------------------------------------------- weapons

export interface GladiusSpec {
  /** Blade length and width at the hilt (m). */
  blade?: number;
  width?: number;
  /** Blade, grip and hilt (guard and pommel) colours. */
  metal?: number;
  grip?: number;
  hilt?: Paint;
}

/**
 * Gladius in the right fist along SWORD_AXIS: a short broad blade, waisted, with a long point; a
 * ribbed bone grip between a rounded hand guard and a round pommel.
 */
export function gladius(p: Parts, s: GladiusSpec = {}): void {
  const g = p.gripR;
  const d = SWORD_AXIS;
  const blade = s.blade ?? 0.56;
  const w = s.width ?? 0.056;
  const [hs, ho] = paint(s.hilt ?? ['wood', { color: 0x6a4428 }]);
  p.hold(FR, 'cloth1', fuse([rod(along(g, d, -0.075), along(g, d, 0.055), 0.017, 5), rod(along(g, d, -0.016), along(g, d, -0.004), 0.02, 5)]), { color: s.grip ?? IVORY });
  p.hold(FR, hs, fuse([ball(0.03, along(g, d, 0.072), [1.55, 0.7, 0.8], 6, 3), ball(0.03, along(g, d, -0.095), [1.2, 0.85, 1.1], 5, 3)]), { ...ho, shine: 0.5 });
  const b0 = along(g, d, 0.09);
  p.hold(FR, 'metal', strip([b0, along(b0, d, blade * 0.55), along(b0, d, blade * 0.78), along(b0, d, blade)], [w, w * 0.9, w * 0.78, 0], 0.012, [1, 0, 0]), { color: s.metal ?? 0xb8bec4, shine: 1 });
}

export interface PilumSpec {
  /** Total length (m). */
  len?: number;
  /** Authored in the carry pose (held), and its item group. */
  held?: boolean;
  group?: number;
  wood?: number;
  iron?: number;
}

/**
 * Pilum from `butt` along `dir`: an ash shaft about 0.6 of the length, a pyramidal block where the
 * long thin iron shank joins it, and a small pyramid point. Returns the tip.
 */
export function pilum(p: Parts, bone: Bone, butt: V3, dir: V3, s: PilumSpec = {}): V3 {
  const len = s.len ?? 2.0;
  const add = s.held ? p.hold.bind(p) : p.add.bind(p);
  const group = s.group ?? ToolGroup.None;
  const joint = along(butt, dir, len * 0.62);
  const tip = along(butt, dir, len);
  add(bone, 'wood', rod(butt, joint, 0.016, 5, 0.019), { color: s.wood, group });
  add(bone, 'metal', fuse([
    rod(along(joint, dir, -0.07), joint, 0.024, 4),
    rod(joint, along(tip, dir, -0.05), 0.006, 4),
    rod(along(tip, dir, -0.05), along(tip, dir, -0.02), 0.013, 4, 0.013),
    rod(along(tip, dir, -0.02), tip, 0.013, 4, 0.0005),
  ]), { color: s.iron ?? IRON, shine: 0.7, group });
  return tip;
}

/** Hasta velitaris: a light javelin from `butt` along `dir`, a thin iron shank and a small leaf point. Returns the tip. */
export function javelin(p: Parts, bone: Bone, butt: V3, dir: V3, s: PilumSpec = {}): V3 {
  const len = s.len ?? 1.25;
  const add = s.held ? p.hold.bind(p) : p.add.bind(p);
  const group = s.group ?? ToolGroup.None;
  const joint = along(butt, dir, len - 0.24);
  const tip = along(butt, dir, len);
  add(bone, 'wood', rod(butt, joint, 0.011, 4, 0.013), { color: s.wood, group });
  add(bone, 'metal', fuse([rod(along(joint, dir, -0.03), along(tip, dir, -0.07), 0.005, 4), rod(along(tip, dir, -0.07), along(tip, dir, -0.035), 0.004, 4, 0.016), rod(along(tip, dir, -0.035), tip, 0.016, 4, 0.0005)]), { color: s.iron ?? IRON, shine: 0.7, group });
  return tip;
}

/** Direction of the javelin in the throw carry: up and forward, square to the raised forearm. */
export const JAVELIN_AXIS: V3 = unit(0, 0.8, 0.6);

/**
 * The javelin in the right fist in the throw carry, in the Pot item group (it shows only until it is
 * thrown, as the Naffatun's fire pot does). Gripped near its balance point.
 */
export function heldJavelin(p: Parts, s: PilumSpec = {}): void {
  const len = s.len ?? 1.25;
  javelin(p, FR, along(p.gripR, JAVELIN_AXIS, -len * 0.46), JAVELIN_AXIS, { ...s, len, held: true, group: ToolGroup.Pot });
}

/** Roman composite recurve: the limbs swept back from the grip, the stiff ears flicked forward. String [1, 7]. */
export const RECURVE_BOW: readonly (readonly [number, number])[] = [
  [-0.6, -0.04],
  [-0.55, -0.13],
  [-0.42, -0.115],
  [-0.22, -0.055],
  [0, 0],
  [0.22, -0.055],
  [0.42, -0.115],
  [0.55, -0.13],
  [0.6, -0.04],
];

/** The composite recurve in the left fist (bow carry), with a bone grip binding. */
export function heldRecurve(p: Parts, s: { wood?: number; grip?: number } = {}): void {
  const axis = unit(0.05, 1, 0.35);
  bow(p, FL, p.gripL, axis, unit(0, -0.35, 1), RECURVE_BOW, [1, 7], 0.008, 0.018, { color: s.wood, shine: 0.4 });
  p.hold(FL, 'cloth1', rod(along(p.gripL, axis, -0.07), along(p.gripL, axis, 0.07), 0.022, 5), { color: s.grip ?? IVORY });
}

/** Pilum or javelins slung on the back from the right hip up over the left shoulder. */
export function backPilum(p: Parts, s: PilumSpec = {}): void {
  const butt: V3 = [-0.16, 0.72, -0.17];
  pilum(p, T, butt, dirOf(butt, [0.12, 1.6, -0.2]), s);
}
