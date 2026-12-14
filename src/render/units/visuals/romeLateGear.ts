// Late Roman and Byzantine gear (play-test round 8, docs/feedback8-notes.md "roman-sim contract"):
// curved oval and kite shields (the scutum of the field army and the Byzantine skouta), the ridge
// helmet, the spangenhelm and the tall conical helmet with a mail aventail and the touphion plume,
// lamellar (the klibanion) and the short composite bow. Shields are authored like m4Gear heldShield
// (facing +z round the left fist in the shield carry) but bent back toward the bearer at the edges:
// their faces are built in columns, so the curve holds over the whole face and the boss sits on it.

import * as THREE from 'three';
import { Bone } from '../rig';
import { band, hull, type Hull } from './body';
import { bow } from './gear';
import { BRONZE, GILT, MADDER, MAIL, WOOL } from './romeGear';
import { ball, box, chain, cone, cyl, dome, sheet, strip, unit, type V3 } from './shapes';
import type { Parts, PartOptions, Slot } from './types';

// The cloth, mail and fittings of romeGear.ts, so all Roman foot share one look.
/** Bronze for fittings and bosses. */
export const RO_BRONZE = BRONZE;
/** Madder red cloth: brighter than the nation red, which reads near black under fog. */
export const RED_CLOTH = MADDER;
export { GILT, MAIL, WOOL };
export const LAMELLAR = 0x9aa1a8;
/** The dark lacing between rows of lamellae. */
const LACE = 0x4a3a2a;

const DEG = Math.PI / 180;
const H = Bone.Head;

// ---------------------------------------------------------------- curved shields

/** Columns of a shield face: x across, then the top and bottom edge at that x (face plane, m from the centre). */
export type Columns = readonly (readonly [number, number, number])[];

/** Columns of an oval w by h (n columns, edge to edge). */
export function ovalColumns(w: number, h: number, n = 13): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    // Cosine spacing packs columns toward the rim, where the outline turns fastest.
    const u = -Math.cos((i / (n - 1)) * Math.PI);
    const y = (h / 2) * Math.sqrt(Math.max(0, 1 - u * u));
    out.push([(u * w) / 2, y, -y]);
  }
  return out;
}

/**
 * Columns of a kite w wide and h tall: a round top, straight sides down to `waist` (share of h from
 * the top), then tapering to a point.
 */
export function kiteColumns(w: number, h: number, waist = 0.42, n = 11): [number, number, number][] {
  const out: [number, number, number][] = [];
  const top = h * 0.4;
  const side = top - h * waist;
  const tip = top - h;
  for (let i = 0; i < n; i++) {
    const u = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(u);
    // The top dips toward the rim; the bottom edge bows out a little on its way to the point.
    out.push([(u * w) / 2, top - h * 0.12 * (1 - Math.sqrt(1 - a * a)), tip + (side - tip) * a ** 1.25]);
  }
  return out;
}

export interface CurvedShieldSpec {
  cols: Columns;
  /** Centre below the left fist (m); how far the rim at the widest columns bends back (m). */
  drop: number;
  bend: number;
  /** Face turned toward the left (degrees); board thickness. */
  yaw?: number;
  thick?: number;
  /** Board (shows as the rim round the face): slot and options. */
  board: readonly [Slot, PartOptions];
  /** Share of the board the player colour face covers. */
  face?: number;
  faceColor?: number;
}

export interface CurvedShield {
  /** A point on the bent face (x across, y up from the centre), `dz` in front of the board's front. */
  at(x: number, y: number, dz: number): V3;
  /** Place geometry authored flat in the face frame (facing +z, centred on the shield) `dz` in front of the board, bent with the face. */
  put(g: THREE.BufferGeometry, dz: number): THREE.BufferGeometry;
  /** Columns scaled by `k` about the centre, for motifs that follow the outline. */
  scaled(k: number): Columns;
}

/** A face built from columns (a quad between each pair), facing +z, or -z when `back`. */
function panel(cols: Columns, z: number, back: boolean): THREE.BufferGeometry {
  const v: number[] = [];
  const quad = (a: V3, b: V3, c: V3, d: V3): void => {
    if (back) v.push(...a, ...c, ...b, ...a, ...d, ...c);
    else v.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  for (let i = 0; i + 1 < cols.length; i++) {
    const [x0, t0, b0] = cols[i]!;
    const [x1, t1, b1] = cols[i + 1]!;
    quad([x0, b0, z], [x1, b1, z], [x1, t1, z], [x0, t0, z]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

/** The board's edge: walls along the top and bottom rims and the two end columns, from z0 (back) to z1 (front). */
function rimWall(cols: Columns, z0: number, z1: number): THREE.BufferGeometry {
  const v: number[] = [];
  const n = cols.length;
  for (let i = 0; i + 1 < n; i++) {
    const [x0, t0, b0] = cols[i]!;
    const [x1, t1, b1] = cols[i + 1]!;
    v.push(x0, t0, z1, x1, t1, z1, x1, t1, z0, x0, t0, z1, x1, t1, z0, x0, t0, z0);
    v.push(x0, b0, z1, x1, b1, z0, x1, b1, z1, x0, b0, z1, x0, b0, z0, x1, b1, z0);
  }
  for (const [i, s] of [[0, -1], [n - 1, 1]] as const) {
    const [x, t, b] = cols[i]!;
    if (t - b < 1e-4) continue;
    if (s > 0) v.push(x, b, z1, x, b, z0, x, t, z0, x, b, z1, x, t, z0, x, t, z1);
    else v.push(x, b, z1, x, t, z0, x, b, z0, x, b, z1, x, t, z1, x, t, z0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return g;
}

const scaleCols = (cols: Columns, k: number): Columns => cols.map(([x, t, b]) => [x * k, t * k, b * k] as const);

/** A curved shield on the left forearm (shield carry): a bent board and a player colour face. Returns its face frame. */
export function curvedShield(p: Parts, s: CurvedShieldSpec): CurvedShield {
  const gl = p.gripL;
  const yaw = s.yaw ?? 12;
  const thick = s.thick ?? 0.03;
  const half = Math.max(...s.cols.map((c) => Math.abs(c[0])));
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(gl[0] + 0.03, gl[1] - s.drop, gl[2] + 0.05),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw * DEG, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const sag = (x: number): number => -s.bend * (x / half) ** 2;
  const put = (g: THREE.BufferGeometry, dz: number): THREE.BufferGeometry => {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + thick / 2 + dz + sag(pos.getX(i)));
    return g.applyMatrix4(m);
  };
  const L = Bone.ForearmL;
  p.hold(L, s.board[0], put(panel(s.cols, 0, false), 0), s.board[1]);
  p.hold(L, s.board[0], put(panel(s.cols, 0, true), -thick), s.board[1]);
  p.hold(L, s.board[0], put(rimWall(s.cols, -thick, 0), 0), s.board[1]);
  const k = s.face ?? 0.9;
  p.hold(L, 'player', put(panel(scaleCols(s.cols, k), 0, false), 0.007), { color: s.faceColor });
  const v = new THREE.Vector3();
  return {
    at: (x, y, dz) => {
      v.set(x, y, thick / 2 + dz + sag(x)).applyMatrix4(m);
      return [v.x, v.y, v.z];
    },
    put,
    scaled: (f) => scaleCols(s.cols, f),
  };
}

/** A painted ring on a curved shield face round its centre (cy up from it): radii rIn to rOut. */
export function shieldRing(p: Parts, f: CurvedShield, cy: number, rIn: number, rOut: number, slot: Slot, opts: PartOptions, dz = 0.011, seg = 16): void {
  p.hold(Bone.ForearmL, slot, f.put(new THREE.RingGeometry(rIn, rOut, seg, 1).translate(0, cy, 0), dz), opts);
}

/** A painted band on a curved shield face: a bar w by h at (x, y), turned `roll` degrees. Wide bars are cut in columns so they bend. */
export function shieldBar(p: Parts, f: CurvedShield, x: number, y: number, w: number, h: number, slot: Slot, opts: PartOptions, dz = 0.011): void {
  const n = Math.max(2, Math.ceil(w / 0.08) + 1);
  const cols: [number, number, number][] = [];
  for (let i = 0; i < n; i++) cols.push([x - w / 2 + (w * i) / (n - 1), y + h / 2, y - h / 2]);
  p.hold(Bone.ForearmL, slot, f.put(panel(cols, 0, false), dz), opts);
}

/** A painted rim following the outline: the face columns at `k`, less the inside at `k - w`. Drawn as the band between them. */
export function shieldEdge(p: Parts, f: CurvedShield, k: number, w: number, slot: Slot, opts: PartOptions, dz = 0.011): void {
  const outer = f.scaled(k);
  const inner = f.scaled(k - w);
  const v: number[] = [];
  const n = outer.length;
  // The top and bottom rims as strips between the outer and inner outline, column by column.
  for (let i = 0; i + 1 < n; i++) {
    const [ox0, ot0, ob0] = outer[i]!;
    const [ox1, ot1, ob1] = outer[i + 1]!;
    const [ix0, it0, ib0] = inner[i]!;
    const [ix1, it1, ib1] = inner[i + 1]!;
    v.push(ix0, it0, 0, ix1, it1, 0, ox1, ot1, 0, ix0, it0, 0, ox1, ot1, 0, ox0, ot0, 0);
    v.push(ox0, ob0, 0, ox1, ob1, 0, ix1, ib1, 0, ox0, ob0, 0, ix1, ib1, 0, ix0, ib0, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  p.hold(Bone.ForearmL, slot, f.put(g, dz), opts);
}

/** A domed boss at the shield's centre (cy up from it), with an optional flange ring. */
export function shieldBoss(p: Parts, f: CurvedShield, cy: number, r: number, slot: Slot, opts: PartOptions): void {
  p.hold(Bone.ForearmL, slot, f.put(dome(r, [0, cy, 0], [1, 1, 0.65], 8, 3, [90, 0, 0]), 0.008), opts);
  p.hold(Bone.ForearmL, slot, f.put(new THREE.RingGeometry(r * 0.95, r * 1.3, 10, 1).translate(0, cy, 0), 0.01), opts);
}

/** A painted ring on a flat round shield made with gear.ts roundShield at `at` and `yaw` (its face front is 0.028 ahead). */
export function roundShieldRing(p: Parts, at: V3, yaw: number, rIn: number, rOut: number, slot: Slot, opts: PartOptions, seg = 16): void {
  const g = new THREE.RingGeometry(rIn, rOut, seg, 1).translate(0, 0, 0.032).rotateY(yaw * DEG).translate(at[0], at[1], at[2]);
  p.hold(Bone.ForearmL, slot, g, opts);
}

// ---------------------------------------------------------------- armour

/** Lamellar on a bone: a plated hull, rows of dark lacing, a trim band at the top and the bottom. */
export function lamellar(p: Parts, bone: Bone, h: Hull, rows: readonly number[], plate: PartOptions, trim: readonly [Slot, PartOptions]): void {
  p.add(bone, 'metal', hull(h), { color: LAMELLAR, shine: 0.6, ...plate });
  for (const y of rows) p.add(bone, 'metal', band(h, y, 0.012, 0.004), { color: LACE, shine: 0.2 });
  p.add(bone, trim[0], band(h, h.y1 - 0.018, 0.03), trim[1]);
  p.add(bone, trim[0], band(h, h.y0 + 0.016, 0.026), trim[1]);
}

/** Lamellar shoulder guards over the upper arms. */
export function shoulderGuards(p: Parts, plate: number, trim: readonly [Slot, PartOptions], long = false): void {
  for (const s of [1, -1]) {
    const arm = s > 0 ? Bone.UpperArmL : Bone.UpperArmR;
    const h = long ? 0.2 : 0.13;
    p.add(arm, 'metal', box(0.15, h, 0.17, [0.24 * s, 1.43 - h / 2, 0], [0, 0, -14 * s]), { color: plate, shine: 0.6 });
    p.add(arm, trim[0], box(0.155, 0.022, 0.175, [0.24 * s, 1.43 - h + 0.012, 0], [0, 0, -14 * s]), trim[1]);
  }
}

/** Mail aventail hanging from a helmet's rim round the sides and back, open at the face. */
export function aventail(p: Parts, y: number, h: number, flare: number, open = 80): void {
  p.add(H, 'metal', sheet(0.132, 0.132 + flare, h, 10, open / 2, 360 - open, [0, y - h / 2, -0.005]), { color: MAIL, shine: 0.45, double: true });
}

/** The touphion: a tuft of dyed horsehair on the helmet's top, in the player colour. */
export function touphion(p: Parts, y: number, h = 0.13): void {
  p.add(H, 'metal', cyl(0.014, 0.02, 0.04, 5, [0, y + 0.02, 0]), { color: GILT, shine: 0.8 });
  p.add(H, 'player', cyl(0.055, 0.016, h, 6, [0, y + 0.04 + h / 2, -0.01], [-10, 0, 0]));
}

// ---------------------------------------------------------------- helmets

/** Late Roman ridge helmet: two bowl halves joined by a gilt ridge, a brow band, cheek pieces, a nasal, a neck guard, a small crest. */
export function ridgeHelmet(p: Parts, crest: readonly [Slot, PartOptions]): void {
  const r = 0.132;
  const sy = 1.06;
  const sz = 1.08;
  const y0 = 1.655;
  p.add(H, 'metal', dome(r, [0, y0, -0.005], [1, sy, sz], 10, 4), { shine: 0.9 });
  const arc = (rr: number, degs: readonly number[]): V3[] => degs.map((a): V3 => [0, y0 + rr * sy * Math.cos(a * DEG), -0.005 + rr * sz * Math.sin(a * DEG)]);
  p.add(H, 'accent', strip(arc(r + 0.004, [-84, -45, 0, 45, 84]), [0.03, 0.03, 0.03, 0.03, 0.03], 0.016, [1, 0, 0]), { shine: 0.9 });
  p.add(H, crest[0], strip(arc(r + 0.02, [-45, -10, 25, 60]), [0.015, 0.036, 0.036, 0.02], 0.03, [0, 1, 0]), crest[1]);
  p.add(H, 'accent', cyl(r + 0.005, r + 0.005, 0.03, 10, [0, y0 + 0.008, -0.005], undefined, [1, 1, sz]), { shine: 0.9 });
  for (const s of [1, -1]) p.add(H, 'metal', box(0.018, 0.14, 0.095, [0.118 * s, 1.58, 0.035], [0, 0, -5 * s]), { shine: 0.85 });
  p.add(H, 'metal', box(0.024, 0.09, 0.02, [0, 1.615, 0.138]), { shine: 0.85 });
  p.add(H, 'metal', sheet(r + 0.004, r + 0.026, 0.07, 6, 125, 110, [0, 1.62, -0.005], undefined, [1, 1, sz]), { shine: 0.85, double: true });
}

/** Spangenhelm: a tall segmented bowl, gilt bands (spangen) up to a knob, a brow band. */
export function spangenhelm(p: Parts, y0: number, tall: number): void {
  const r = 0.134;
  p.add(H, 'metal', dome(r, [0, y0, 0], [1, tall, 1.05], 8, 4), { shine: 0.85 });
  p.add(H, 'accent', cyl(r + 0.004, r + 0.004, 0.032, 8, [0, y0 + 0.01, 0], undefined, [1, 1, 1.05]), { shine: 0.85 });
  for (let i = 0; i < 4; i++) {
    const t = (i * Math.PI) / 2 + Math.PI / 4;
    const pts: V3[] = [0, 45, 80].map((e): V3 => {
      const c = Math.cos(e * DEG) * (r + 0.004);
      return [c * Math.sin(t), y0 + Math.sin(e * DEG) * (r + 0.004) * tall, c * Math.cos(t) * 1.05];
    });
    p.add(H, 'accent', chain(pts, 0.011, 0.008, 4), { shine: 0.85 });
  }
  p.add(H, 'accent', ball(0.02, [0, y0 + r * tall + 0.005, 0], [1, 1, 1], 5, 4), { shine: 0.9 });
}

/** Tall conical helmet: an iron cone, a gilt brow band and a nasal. Returns the height of its tip. */
export function conicalHelmet(p: Parts, h: number, nasal: boolean): number {
  p.add(H, 'metal', cone(0.136, h, 9, [0, 1.67 + h / 2, 0]), { shine: 0.85 });
  p.add(H, 'accent', cyl(0.138, 0.138, 0.032, 9, [0, 1.68, 0]), { shine: 0.85 });
  if (nasal) p.add(H, 'metal', box(0.024, 0.11, 0.02, [0, 1.615, 0.134]), { shine: 0.85 });
  return 1.67 + h;
}

/** A short full beard under the jaw. */
export function shortBeard(p: Parts, h = 0.08): void {
  p.add(H, 'hair', box(0.13, h, 0.06, [0, 1.525 - (h - 0.07) / 2, 0.078]));
}

// ---------------------------------------------------------------- bows

/** Short composite bow with recurved tips, about `len` tip to tip, in the left fist (bow carry). */
export function compositeBow(p: Parts, len: number): void {
  const k = len / 1.06;
  const prof: [number, number][] = [
    [-0.53, 0.0],
    [-0.44, -0.1],
    [-0.3, -0.08],
    [-0.15, -0.03],
    [0, 0],
    [0.15, -0.03],
    [0.3, -0.08],
    [0.44, -0.1],
    [0.53, 0.0],
  ].map(([u, f]) => [u! * k, f! * k]);
  bow(p, Bone.ForearmL, p.gripL, unit(0, 1, 0.3), unit(0, -0.3, 1), prof, [1, 7], 0.009, 0.018, { shine: 0.4 });
}
