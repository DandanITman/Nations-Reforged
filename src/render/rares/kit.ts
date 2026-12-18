// Rare resource models (docs/TECH.md section 31): the six ground-following props (props.ts) as raw
// arrays for the bake, plus the instanced merchant's stall and the strategic marker. Model space as the
// building kit: y up from the ground, the front toward +z. Player-colour faces take the instance colour.

import type * as THREE from 'three';
import type { RareKind } from '../../data/rares';
import { Layer, Mesher, type P3 } from '../buildings/kit/Mesher';
import { barrel, crate, sack } from '../buildings/kit/props';
import { PAD_Y } from '../buildings/kit/parts';
import { COMMON, styleOf, tone } from '../buildings/kit/style';
import { RC } from './looks';
import { gems, horses, salt, silk, spices, wine } from './props';
import { RareMesher } from './RareMesher';

/** A prop as raw arrays (flat shaded, three vertices per triangle), with its ground items. */
export interface RareModel {
  readonly kind: RareKind;
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  /** Building shader info per vertex: paint, layer, sway. */
  readonly info: Float32Array;
  readonly depth: Uint8Array;
  /** Ground items, ITEM_STRIDE numbers each (RareMesher). */
  readonly items: Float32Array;
  /** Glints, GLINT_STRIDE numbers each (RareMesher). */
  readonly glints: Float32Array;
  readonly vertices: number;
  readonly triangles: number;
  /** Farthest vertex from the centre on the ground plane (m), and the top (m). */
  readonly radius: number;
  readonly height: number;
}

const BUILDERS: Record<RareKind, (m: RareMesher) => void> = { horses, spices, silk, gems, wine, salt };
const SEEDS: Record<RareKind, number> = { horses: 11, spices: 23, silk: 37, gems: 41, wine: 53, salt: 67 };

/** Build the prop of a kind. */
export function buildRareModel(kind: RareKind): RareModel {
  const m = new RareMesher(SEEDS[kind] * 7919 + 17);
  BUILDERS[kind](m);
  const out = m.build();
  const g = out.geometry;
  const positions = g.getAttribute('position').array as Float32Array;
  const colors = g.getAttribute('color').array as Float32Array;
  const info = g.getAttribute('bInfo').array as Float32Array;
  const depth = g.getAttribute('bDepth').array as Uint8Array;
  g.dispose();
  let radius = 0;
  for (let i = 0; i < positions.length; i += 3) radius = Math.max(radius, Math.hypot(positions[i]!, positions[i + 2]!));
  return {
    kind,
    positions,
    colors,
    info,
    depth,
    items: Float32Array.from(m.items),
    glints: Float32Array.from(m.glints),
    vertices: positions.length / 3,
    triangles: out.triangles,
    radius,
    height: out.max.y,
  };
}

/** An instanced model: geometry plus its culling sphere about (0, height / 2, 0). */
export interface RareInstanceModel {
  readonly geometry: THREE.BufferGeometry;
  readonly height: number;
  readonly radius: number;
  readonly triangles: number;
}

function finish(m: Mesher, name: string): RareInstanceModel {
  const out = m.build();
  out.geometry.name = name;
  const ex = Math.max(Math.abs(out.min.x), Math.abs(out.max.x));
  const ez = Math.max(Math.abs(out.min.z), Math.abs(out.max.z));
  const height = Math.max(0.3, out.max.y);
  return { geometry: out.geometry, height, radius: Math.sqrt(ex * ex + ez * ez + (height * height) / 4), triangles: out.triangles };
}

/** Stall size (m): width along x and depth along z; the merchant stands behind the counter at z = STALL_SERVE. */
export const STALL_W = 2.5;
export const STALL_D = 1.9;
export const STALL_SERVE = -0.3;

/**
 * The merchant's stall, facing +z (its customers): posts reaching into the ground, a counter with
 * goods, a sloping striped awning in the player colour with a valance, a crate, a sack and a jar
 * behind.
 */
export function buildStallModel(): RareInstanceModel {
  const m = new Mesher(4049);
  const s = styleOf('egypt', 2);
  const hw = STALL_W / 2;
  const hd = STALL_D / 2;
  // Posts: taller at the back, so the awning sheds toward the front.
  m.set(RC.stallTimber);
  for (const sx of [-1, 1]) {
    m.block(sx * (hw - 0.08), -0.6, hd - 0.12, 0.11, 2.66, 0.11);
    m.block(sx * (hw - 0.08), -0.6, -hd + 0.1, 0.11, 3.11, 0.11);
    m.box(sx * (hw - 0.08) - 0.04, 1.95, -hd + 0.1, sx * (hw - 0.08) + 0.04, 2.03, hd - 0.12);
  }
  // The counter: a plank front over a frame, with a cloth over its top.
  m.set(RC.stallWood).box(-hw + 0.15, -0.3, 0.32, hw - 0.15, 0.86, 0.82);
  m.set(tone(RC.stallWood, 0.8));
  for (let i = 0; i < 4; i++) {
    const u = -hw + 0.3 + i * ((STALL_W - 0.6) / 3);
    m.box(u - 0.04, -0.3, 0.81, u + 0.04, 0.86, 0.84);
  }
  m.player(0.9).box(-hw + 0.1, 0.86, 0.28, hw - 0.1, 0.92, 0.86);
  m.player(0.75).box(-hw + 0.1, 0.62, 0.84, hw - 0.1, 0.92, 0.88);
  // Goods on the counter: jars, a bolt of cloth, a small chest and a dish.
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(RC.terracotta).cyl(-0.85, 0.55, 0.92, 1.18, 0.12, 0.16, 7, false);
  m.cyl(-0.85, 0.55, 1.18, 1.3, 0.16, 0.07, 7, true);
  m.set(tone(RC.terracotta, 1.1)).cyl(-0.55, 0.5, 0.92, 1.12, 0.1, 0.12, 7, true);
  m.set(RC.teal).rod([-0.25, 1.02, 0.42], [0.35, 1.02, 0.7], 0.1, 7);
  m.set(RC.loom).box(0.55, 0.92, 0.42, 0.95, 1.14, 0.72);
  m.set(COMMON.gold).box(0.55, 1.14, 0.42, 0.95, 1.18, 0.72);
  m.set(tone(RC.terracotta, 1.15)).cyl(0.2, 0.5, 0.92, 0.98, 0.14, 0.16, 7, false);
  m.set(RC.saffron).cyl(0.2, 0.5, 0.97, 1.04, 0.14, 0.03, 7, true);
  m.layer = l;
  // Stores behind.
  m.push().move(0, -PAD_Y - 0.03, 0);
  crate(m, s, -0.75, 0, -0.62, 0.5, 0.3);
  sack(m, 0.8, -0.6, -0.4, RC.burlap);
  barrel(m, s, 0.25, -0.72, 0.22, 0.65);
  m.pop();
  // The awning: stripes from back to front, every other one in the player colour, and a valance.
  const n = 6;
  const yb = 2.6;
  const yf = 2.15;
  for (let i = 0; i < n; i++) {
    const u0 = -hw - 0.12 + ((STALL_W + 0.24) * i) / n;
    const u1 = -hw - 0.12 + ((STALL_W + 0.24) * (i + 1)) / n;
    if (i % 2 === 0) m.player(1);
    else m.set(RC.canvas);
    m.slab([u0, yf, hd + 0.3], [u1, yf, hd + 0.3], [u1, yb, -hd - 0.12], [u0, yb, -hd - 0.12], 0.05, [0, 1, 0.25]);
  }
  m.player(0.8).box(-hw - 0.12, yf - 0.24, hd + 0.25, hw + 0.12, yf - 0.02, hd + 0.32);
  m.set(RC.canvas).box(-hw - 0.12, yb - 0.3, -hd - 0.16, hw + 0.12, yb - 0.04, -hd - 0.1);
  return finish(m, 'rares:stall');
}

/**
 * The strategic marker: a cut gem (all faces take the instance colour, shaded by facet) floating over
 * a low hexagonal base (a separate model, so it can take another colour). Model size: the gem 1.6 m
 * across, the base 2.6 m; the renderer scales the pair 2.6 to 5 times.
 */
export function buildMarkerGem(): RareInstanceModel {
  const m = new Mesher(5153);
  m.jitter = 0;
  const n = 8;
  const girdle = 1.75;
  const r = 0.8;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const p = (a: number, rr: number, y: number): P3 => [Math.sin(a) * rr, y, Math.cos(a) * rr];
    const out: P3 = [Math.sin(am), 0, Math.cos(am)];
    // Crown, table and pavilion.
    m.player(i % 2 === 0 ? 1.05 : 0.92).quad(p(a0, r, girdle), p(a1, r, girdle), p(a1, r * 0.55, girdle + 0.42), p(a0, r * 0.55, girdle + 0.42), [out[0], 0.8, out[2]]);
    m.player(1.15).tri([0, girdle + 0.42, 0], p(a0, r * 0.55, girdle + 0.42), p(a1, r * 0.55, girdle + 0.42), [0, 1, 0]);
    m.player(i % 2 === 0 ? 0.8 : 0.7).tri(p(a0, r, girdle), p(a1, r, girdle), [0, 0.7, 0], [out[0], -0.7, out[2]]);
  }
  return finish(m, 'rares:marker-gem');
}

/** The marker's base: a low hexagonal plate with a darker rim, reaching a little into the ground. */
export function buildMarkerBase(): RareInstanceModel {
  const m = new Mesher(5167);
  m.jitter = 0;
  m.player(0.72).cyl(0, 0, -0.5, 0.16, 1.3, 1.2, 6, false);
  m.player(1).cyl(0, 0, 0.16, 0.24, 1.2, 1.05, 6, true);
  m.player(0.6).cyl(0, 0, 0.24, 0.42, 0.22, 0.16, 6, true);
  return finish(m, 'rares:marker-base');
}
