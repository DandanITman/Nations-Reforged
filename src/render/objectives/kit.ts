// Objective models (docs/TECH.md 26.6), built with the building kit's Mesher: ruins by region flavour
// (a burned temple with a fallen torii, broken columns with a fallen obelisk and a half-buried sphinx,
// an abbey's broken gable and arches, three columns of a forum temple over fallen drums and a broken
// arch), the relic pedestal and the six relics, the mercenary camp
// (tents, a fire, a weapon rack and banners), the supply depot (an awning, crates, barrels, sacks and a
// cart), the three thieves' camps (two tents, the stolen cart, and a big fire, a lookout or a horse line),
// the sacred grove (standing stones round a spring, between the trees of world/groves.ts) and the raiders'
// banner. Player-colour faces take the instance colour (mercenary, neutral or raider colours). Model
// space as the kit: y up, the front toward +z, base at y = 0.

import type * as THREE from 'three';
import type { NationId } from '../../data/nations';
import { RELICS } from '../../data/relics';
import { lin } from '../world/palette';
import { column, standingStone } from '../buildings/kit/forms';
import { bellTent, tent } from '../buildings/kit/fortParts';
import { Mesher, type P3 } from '../buildings/kit/Mesher';
import { campfire, CYPRESS, LIMESTONE, SAND, sphinx } from '../buildings/kit/monuments';
import { banner } from '../buildings/kit/parts';
import { barrel, cart, crate, lantern, sack, weaponRack } from '../buildings/kit/props';
import { COMMON, styleOf, tone, type Style } from '../buildings/kit/style';

/** Objective model ids. Relics follow, one per RELICS entry. */
export const OM = {
  RuinJapan: 0,
  RuinEgypt: 1,
  RuinEngland: 2,
  RuinRome: 3,
  Pedestal: 4,
  Camp: 5,
  Depot: 6,
  Grove: 7,
  RaiderBanner: 8,
  ThiefClub: 9,
  ThiefBow: 10,
  ThiefRider: 11,
  Envoy: 12,
  Relic0: 13,
} as const;
export const OBJECTIVE_MODELS = OM.Relic0 + RELICS.length;

/** Height of the pedestal's top (relics stand on it). */
export const PEDESTAL_TOP = 1.05;

export interface ObjectiveModel {
  readonly id: number;
  readonly geometry: THREE.BufferGeometry;
  readonly height: number;
  /** Culling sphere about (0, height / 2, 0). */
  readonly radius: number;
  readonly triangles: number;
}

const MOSS = lin(0x5f7a3a);
const CHAR = lin(0x2d2724);
const TILE = lin(0x4a4f57);
const ABBEY = lin(0xa8a091);
const IVY = lin(0x46682f);
const BRONZE = lin(0x7a6a3c);
const GOLD = COMMON.gold;
const IRON = lin(0x4a4a50);

/** Ruin model of a nation flavour. */
export const ruinModel = (n: NationId): number => (n === 'japan' ? OM.RuinJapan : n === 'egypt' ? OM.RuinEgypt : n === 'rome' ? OM.RuinRome : OM.RuinEngland);

/** Build one objective model. */
export function buildObjectiveModel(id: number): ObjectiveModel {
  const m = new Mesher(id * 7919 + 101);
  switch (id) {
    case OM.RuinJapan:
      ruinJapan(m, styleOf('japan', 2));
      break;
    case OM.RuinEgypt:
      ruinEgypt(m, styleOf('egypt', 1));
      break;
    case OM.RuinEngland:
      ruinEngland(m, styleOf('england', 2));
      break;
    case OM.RuinRome:
      ruinRome(m, styleOf('rome', 2));
      break;
    case OM.Pedestal:
      pedestal(m);
      break;
    case OM.Camp:
      camp(m, styleOf('england', 2));
      break;
    case OM.Depot:
      depot(m, styleOf('england', 2));
      break;
    case OM.Grove:
      grove(m);
      break;
    case OM.ThiefClub:
    case OM.ThiefBow:
    case OM.ThiefRider:
      thieves(m, styleOf('england', 1), id);
      break;
    case OM.RaiderBanner:
      raiderBanner(m, styleOf('england', 1));
      break;
    case OM.Envoy:
      envoy(m, styleOf('persians', 2));
      break;
    default:
      relic(m, RELICS[id - OM.Relic0]?.id ?? 'sun_disk');
  }
  const out = m.build();
  const height = Math.max(0.3, out.max.y);
  const ex = Math.max(Math.abs(out.min.x), Math.abs(out.max.x));
  const ez = Math.max(Math.abs(out.min.z), Math.abs(out.max.z));
  out.geometry.name = `objective:${id}`;
  return { id, geometry: out.geometry, height, radius: Math.sqrt(ex * ex + ez * ez + (height * height) / 4), triangles: out.triangles };
}

// ---------------------------------------------------------------------------------------------
// Ruins.
// ---------------------------------------------------------------------------------------------

/** A burned temple: a broken stone base, charred pillar stumps, a fallen torii, lanterns and tile heaps. */
function ruinJapan(m: Mesher, s: Style): void {
  m.jitter = 0.1;
  m.set(tone(s.stone, 0.9)).box(-3.6, -0.6, -2.8, 3.0, 0.7, 2.0);
  m.set(tone(s.stone, 0.8)).tbox(3.4, -0.3, 1.2, 1.2, 0.6, 1.0, 0.5);
  m.set(MOSS).box(-3.2, 0.69, -2.4, -0.8, 0.74, -0.2);
  m.set(CHAR);
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 3; k++) {
      if ((i + k) % 3 === 1) continue;
      const h = 0.5 + ((i * 7 + k * 3) % 5) * 0.35;
      m.cyl(-3.0 + i * 1.8, -2.2 + k * 1.8, 0.7, 0.7 + h, 0.2, 0.17, 6);
    }
  }
  // Charred beams and tile heaps.
  m.beam([-2.6, 0.75, 0.6], [0.8, 1.4, -1.0], 0.22);
  m.beam([1.2, 0.75, 1.2], [2.6, 1.1, -1.8], 0.2);
  m.set(TILE);
  for (let i = 0; i < 8; i++) m.tbox(-2.4 + (i % 4) * 1.3, 0.7, -1.2 + Math.floor(i / 4) * 1.6, 0.9, 0.25 + (i % 3) * 0.12, 0.7, i * 0.7);
  // A fallen torii in front: pillars lying in the grass and the lintel across them.
  m.set(COMMON.vermilion);
  m.rod([-2.3, 0.2, 3.4], [0.6, 0.2, 4.4], 0.17, 7);
  m.rod([1.2, 0.2, 2.8], [3.6, 0.2, 3.9], 0.17, 7);
  m.set(tone(COMMON.vermilion, 0.85)).tbox(0.6, 0.0, 3.5, 4.6, 0.26, 0.3, 0.35);
  m.set(COMMON.black).tbox(0.6, 0.26, 3.5, 4.8, 0.14, 0.34, 0.35);
  // Lanterns: one standing, one toppled.
  lantern(m, s, -3.9, 3.0);
  m.set(s.stone).rod([3.0, 0.2, -3.2], [4.2, 0.25, -2.6], 0.12, 6);
  m.set(tone(s.stone, 0.95)).tbox(4.4, 0.0, -2.4, 0.5, 0.42, 0.5, 0.7);
}

/** Broken columns half in sand, a fallen obelisk and a half-buried sphinx. */
function ruinEgypt(m: Mesher, s: Style): void {
  m.jitter = 0.08;
  const stone = tone(LIMESTONE, 0.92);
  m.set(SAND).cyl(-0.6, -0.4, -0.5, 0.45, 5.2, 3.9, 14);
  m.set(tone(stone, 0.92)).box(-3.6, 0.2, -2.6, 2.6, 0.6, -1.6);
  // Columns: one whole with a broken lintel, two broken, and drums of a fallen one.
  column(m, s, -3.0, -2.1, 0.6, 4.6, 0.36, stone);
  column(m, s, -0.8, -2.1, 0.6, 4.6, 0.36, stone);
  m.set(tone(stone, 1.04)).box(-3.5, 5.2, -2.45, -0.2, 5.75, -1.75);
  m.set(stone).cyl(1.4, -2.1, 0.6, 2.4, 0.36, 0.34, 8);
  m.set(tone(stone, 0.9)).cyl(1.4, -2.1, 2.4, 2.6, 0.34, 0.2, 8, true);
  m.set(stone).cyl(-3.0, 0.4, 0.3, 1.5, 0.36, 0.35, 8);
  for (let i = 0; i < 3; i++) m.set(tone(stone, 0.95 + i * 0.03)).rod([-1.4 + i * 1.05, 0.62, 0.9 + i * 0.12], [-0.6 + i * 1.05, 0.62, 1.0 + i * 0.12], 0.36, 8);
  // A fallen obelisk, broken in two.
  m.set(tone(stone, 1.02)).rod([1.2, 0.5, 1.6], [3.4, 0.35, 0.6], 0.38, 4);
  m.set(tone(stone, 0.98)).rod([3.6, 0.32, 0.45], [4.3, 0.28, 0.1], 0.32, 4);
  m.set(GOLD).cyl(4.45, 0.0, 0.0, 0.5, 0.3, 0, 4, false, false, Math.PI / 4);
  // A sphinx half buried in the sand.
  sphinx(m, -2.6, 3.0, 0.4, 0.9, tone(SAND, 0.95), lin(0x2a5ea8));
  m.set(SAND).cyl(-2.6, 3.0, -0.3, 0.55, 2.1, 1.2, 9);
}

/**
 * A forum temple: a broken podium with three marble columns still carrying a piece of entablature,
 * column drums and a capital in the grass, the stub of an arch and a cypress.
 */
function ruinRome(m: Mesher, s: Style): void {
  m.jitter = 0.08;
  const st = tone(s.trim, 0.95);
  // The podium, broken at the front, and its steps.
  m.set(tone(s.stone, 0.88)).box(-3.4, -0.5, -3.0, 1.6, 1.4, -0.4);
  m.set(tone(s.stone, 0.84)).box(-3.4, -0.5, -0.4, -0.6, 0.8, 0.8);
  m.set(tone(s.stone, 0.92));
  for (let i = 0; i < 3; i++) m.box(-3.0 + i * 0.3, -0.2, 0.8 + i * 0.35, -1.0 - i * 0.2, 0.55 - i * 0.18, 1.15 + i * 0.35);
  // Three columns and the entablature on them.
  for (const x of [-2.7, -1.5, -0.3]) column(m, s, x, -1.2, 1.4, 5.2, 0.27, st);
  m.set(tone(st, 1.04)).box(-3.15, 6.6, -1.6, 0.15, 7.15, -0.8);
  m.set(tone(st, 0.92)).box(-3.15, 7.15, -1.6, -1.2, 7.45, -0.8);
  m.set(st).cyl(1.0, -2.2, 1.4, 2.6, 0.27, 0.25, 8);
  // Drums and a capital in the grass.
  for (let i = 0; i < 3; i++) m.set(tone(st, 0.94 + i * 0.03)).rod([1.0 + i * 0.95, 0.27, 1.4 + i * 0.2], [1.75 + i * 0.95, 0.27, 1.55 + i * 0.2], 0.27, 8);
  m.set(tone(st, 0.9)).tbox(-1.8, -0.05, 2.6, 0.75, 0.5, 0.75, 0.4);
  // The stub of a brick arch, its marble facing gone.
  m.set(COMMON.brick);
  m.box(2.4, -0.3, -3.0, 3.2, 3.6, -2.2);
  m.box(4.4, -0.3, -3.0, 5.0, 2.4, -2.2);
  m.beam([2.8, 3.4, -2.6], [3.8, 4.0, -2.6], 0.6);
  // Stones, ivy and a cypress.
  m.set(tone(s.stone, 0.86));
  for (let i = 0; i < 6; i++) m.tbox(-2.6 + (i % 3) * 1.6, -0.1, 3.4 + Math.floor(i / 3) * 0.7, 0.55 + (i % 2) * 0.25, 0.4, 0.45, i * 0.9);
  m.set(IVY).box(-3.42, 0.0, -2.4, -3.36, 1.3, -0.8);
  m.set([0.3, 0.21, 0.13]).cyl(4.2, 1.2, -0.1, 0.5, 0.12, 0.1, 5, false);
  m.set(tone(COMMON.leafDark, 0.82)).cyl(4.2, 1.2, 0.4, 2.6, 0.4, 0.55, 6, false, true);
  m.set(tone(COMMON.leafDark, 0.9)).cyl(4.2, 1.2, 2.6, 5.4, 0.55, 0.04, 6, false);
}

/** An abbey's broken gable with its great window, a side arcade stub and fallen stones under ivy. */
function ruinEngland(m: Mesher, s: Style): void {
  m.jitter = 0.08;
  const st = ABBEY;
  // The gable end: two piers framing a tall pointed opening, the arch over it and a broken top.
  const z = -2.6;
  m.set(st).box(-3.2, -0.4, z - 0.45, -1.0, 5.6, z + 0.45);
  m.box(1.0, -0.4, z - 0.45, 3.2, 5.0, z + 0.45);
  m.set(tone(st, 0.95));
  const arc = (a: number, r: number, y: number): P3 => [Math.cos(a) * r, y + Math.sin(a) * r * 1.4, 0];
  for (let i = 0; i < 6; i++) {
    const a0 = (i / 6) * Math.PI;
    const a1 = ((i + 1) / 6) * Math.PI;
    if (i === 4) continue;
    const p0 = arc(a0, 1.25, 3.4);
    const p1 = arc(a1, 1.25, 3.4);
    m.beam([p0[0], p0[1], z], [p1[0], p1[1], z], 0.55);
  }
  m.set(st).box(-3.2, 5.6, z - 0.45, -2.2, 6.6, z + 0.45);
  m.box(-0.3, 5.0, z - 0.4, 0.5, 5.4, z + 0.4);
  // Tracery stub and the sill.
  m.set(tone(st, 0.88)).box(-1.0, 0.8, z - 0.3, 1.0, 1.0, z + 0.3);
  m.box(-0.08, 1.0, z - 0.12, 0.08, 2.6, z + 0.12);
  // The side arcade: low wall with two arches.
  m.set(tone(st, 0.97)).box(2.6, -0.4, -2.2, 3.4, 2.6, 2.6);
  m.set(COMMON.black);
  for (const zz of [-0.9, 1.3]) {
    m.box(2.58, 0.0, zz - 0.5, 3.42, 1.8, zz + 0.5);
  }
  m.set(st).box(2.6, 2.6, 1.6, 3.4, 3.2, 2.6);
  // Fallen stones and ivy.
  m.set(tone(st, 0.9));
  for (let i = 0; i < 9; i++) m.tbox(-3.0 + (i % 5) * 1.3, -0.1, -0.6 + Math.floor(i / 5) * 2.4 + (i % 2) * 0.4, 0.6 + (i % 3) * 0.2, 0.45, 0.5, i * 0.8);
  m.set(IVY);
  m.box(-3.25, 0.0, z + 0.44, -1.6, 3.6, z + 0.5);
  m.box(1.6, 1.2, z + 0.44, 3.25, 4.4, z + 0.5);
  m.box(3.39, 0.0, -2.0, 3.45, 2.2, -0.3);
  m.box(-3.1, 5.5, z - 0.3, -2.3, 6.68, z + 0.3);
}

// ---------------------------------------------------------------------------------------------
// Relics.
// ---------------------------------------------------------------------------------------------

/** A stone pedestal with a cap and a step. */
function pedestal(m: Mesher): void {
  const st = tone(LIMESTONE, 0.86);
  m.set(tone(st, 0.9)).box(-0.75, -0.3, -0.75, 0.75, 0.18, 0.75);
  m.set(st).frustum(0, 0, 0.18, PEDESTAL_TOP - 0.12, 0.85, 0.85, 0.7, 0.7);
  m.set(tone(st, 1.06)).box(-0.5, PEDESTAL_TOP - 0.12, -0.5, 0.5, PEDESTAL_TOP, 0.5);
  m.set(GOLD).box(-0.36, PEDESTAL_TOP - 0.5, 0.35, 0.36, PEDESTAL_TOP - 0.42, 0.37);
}

/** A ring of beams of radius r in the plane spanned by unit axes u and v round (cx, cy, cz). */
function hoop(m: Mesher, cx: number, cy: number, cz: number, r: number, u: P3, v: P3, n: number, t: number): void {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p = (a: number): P3 => [cx + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, cy + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, cz + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r];
    m.beam(p(a0), p(a1), t);
  }
}

/** One relic, about 0.8 m tall, standing on y = 0. */
function relic(m: Mesher, id: string): void {
  switch (id) {
    case 'sun_disk': {
      m.set(BRONZE).box(-0.2, 0, -0.12, 0.2, 0.12, 0.12);
      m.set(GOLD).rod([0, 0.55, -0.04], [0, 0.55, 0.04], 0.36, 12);
      m.set(tone(GOLD, 1.15)).rod([0, 0.55, 0.04], [0, 0.55, 0.07], 0.18, 10, false);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        m.set(GOLD).beam([Math.cos(a) * 0.38, 0.55 + Math.sin(a) * 0.38, 0], [Math.cos(a) * 0.52, 0.55 + Math.sin(a) * 0.52, 0], 0.05);
      }
      m.set(BRONZE).box(-0.03, 0.1, -0.03, 0.03, 0.22, 0.03);
      return;
    }
    case 'war_banner': {
      m.set(lin(0x4a3424)).cyl(0, 0, 0, 1.55, 0.04, 0.035, 5);
      m.set(GOLD).cyl(0, 0, 1.55, 1.78, 0.07, 0, 5);
      m.set(lin(0x4a3424)).box(-0.45, 1.42, -0.025, 0.45, 1.47, 0.025);
      const red = lin(0x9b2219);
      m.set(red).panel([-0.42, 1.42, 0], [0.42, 1.42, 0], [0.42, 0.62, 0], [-0.42, 0.62, 0], [0, 0, 1]);
      m.set(tone(red, 0.85)).panelTri([-0.42, 0.62, 0], [0, 0.62, 0], [-0.21, 0.42, 0], [0, 0, 1]);
      m.panelTri([0, 0.62, 0], [0.42, 0.62, 0], [0.21, 0.4, 0], [0, 0, 1]);
      m.set(GOLD).box(-0.14, 0.95, 0.01, 0.14, 1.2, 0.03);
      m.box(-0.14, 0.95, -0.03, 0.14, 1.2, -0.01);
      return;
    }
    case 'star_chart': {
      m.set(BRONZE).cyl(0, 0, 0, 0.1, 0.22, 0.2, 8);
      m.cyl(0, 0, 0.1, 0.3, 0.04, 0.04, 6);
      const blue = lin(0x1d3a7a);
      m.set(blue).dome(0, 0, 0.62, 0.3, 0.3, 10, 3);
      m.set(tone(blue, 0.9)).cyl(0, 0, 0.32, 0.62, 0.0, 0.3, 10, false);
      m.set(GOLD);
      hoop(m, 0, 0.62, 0, 0.36, [1, 0, 0], [0, 1, 0], 14, 0.035);
      hoop(m, 0, 0.62, 0, 0.36, [Math.cos(0.41), Math.sin(0.41), 0], [0, 0, 1], 14, 0.035);
      for (const [x, y, z] of [
        [0.12, 0.8, 0.22],
        [-0.18, 0.7, 0.2],
        [0.05, 0.55, 0.29],
      ] as const) m.block(x, y, z, 0.05, 0.05, 0.05);
      return;
    }
    case 'healing_spring': {
      const st = lin(0x3fa59a);
      m.set(tone(LIMESTONE, 0.9)).cyl(0, 0, 0, 0.16, 0.36, 0.38, 8, true);
      m.set(COMMON.water).cyl(0, 0, 0.12, 0.17, 0.3, 0.3, 8, true);
      m.set(st).cyl(0, 0, 0.12, 0.5, 0.12, 0.26, 7, false);
      m.set(tone(st, 1.15)).cyl(0, 0, 0.5, 0.86, 0.26, 0.05, 7, false);
      return;
    }
    case 'golden_scale': {
      m.set(GOLD).cyl(0, 0, 0, 0.06, 0.22, 0.2, 8);
      m.cyl(0, 0, 0.06, 0.8, 0.035, 0.03, 6);
      m.box(-0.42, 0.78, -0.025, 0.42, 0.82, 0.025);
      m.cyl(0, 0, 0.82, 0.9, 0.05, 0, 6);
      for (const sx of [-1, 1]) {
        m.set(tone(GOLD, 0.85)).box(sx * 0.4 - 0.008, 0.48, -0.008, sx * 0.4 + 0.008, 0.78, 0.008);
        m.set(GOLD).cyl(sx * 0.4, 0, 0.42, 0.48, 0.05, 0.16, 8, true, true);
      }
      return;
    }
    default: {
      // The iron crown.
      m.set(BRONZE).cyl(0, 0, 0, 0.12, 0.3, 0.32, 8);
      m.set(IRON).cyl(0, 0, 0.12, 0.38, 0.28, 0.3, 10, false, true);
      m.set(GOLD).cyl(0, 0, 0.18, 0.24, 0.305, 0.305, 10, false);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.set(IRON).cyl(Math.sin(a) * 0.28, Math.cos(a) * 0.28, 0.38, 0.6, 0.07, 0, 4);
        m.set(lin(0xb5243a)).block(Math.sin(a + 0.52) * 0.3, 0.22, Math.cos(a + 0.52) * 0.3, 0.06, 0.06, 0.06);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Camps, depots, groves and banners.
// ---------------------------------------------------------------------------------------------

/** Mercenary camp: tents round a fire, a weapon rack, horses' post and banners in the camp colour. */
function camp(m: Mesher, s: Style): void {
  const cloth = lin(0x9a8a68);
  tent(m, -3.4, -2.2, 3.0, 2.2, 1.9, 0.5, cloth);
  tent(m, 2.8, -2.6, 2.8, 2.0, 1.8, -0.4, tone(cloth, 0.9));
  bellTent(m, -3.6, 2.4, 1.3, 2.6, tone(cloth, 1.06));
  campfire(m, s, 0.2, 0.2, 0.65);
  // Logs to sit on round the fire.
  m.set(s.wood);
  m.rod([-1.2, 0.2, 1.2], [-0.2, 0.2, 1.6], 0.17, 6);
  m.rod([1.4, 0.2, -0.4], [1.7, 0.2, 0.8], 0.17, 6);
  weaponRack(m, s, 3.2, 1.8, 2.0, -0.9);
  // A horse post and barrels.
  m.set(s.timber).box(1.4, 0, 3.5, 4.2, 0.08, 3.6);
  for (const x of [1.5, 4.1]) m.block(x, -0.2, 3.55, 0.14, 1.3, 0.14);
  m.box(1.4, 1.0, 3.5, 4.2, 1.08, 3.6);
  barrel(m, s, -1.3, -3.4);
  barrel(m, s, -0.6, -3.6, 0.28, 0.8);
  crate(m, s, 0.6, 0, -3.4, 0.7, 0.4);
  // The company's banners.
  banner(m, s, -0.9, -1.6, 0, 4.6, 1.3, 0.9, 'flag', 1);
  banner(m, s, 4.3, -0.6, 0, 3.4, 0.9, 0.6, 'pennant', -1);
  banner(m, s, -4.3, 0.1, 0, 3.4, 0.9, 0.6, 'pennant', 1);
}

/** Where a thieves' camp has its fire: in the open before the tents. */
export const THIEF_FIRE = { x: -0.4, z: 0.4 };

/** The stolen cart: heaped with somebody's bright cloth, sacks and a chest, some of it spilled. */
function stolenCart(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  cart(m, s, x, z, rot, lin(0xb0402e));
  m.push().move(x, 0, z).turn(rot);
  m.set(lin(0x2f6f8f)).tbox(-0.3, 1.0, -0.4, 0.55, 0.5, 0.7, 0.12);
  m.set(lin(0xd9a83a)).tbox(0.32, 1.0, 0.25, 0.45, 0.45, 0.6, 0.12);
  m.pop();
  sack(m, x - 1.2, z + 0.9, 0.5);
  sack(m, x - 1.35, z + 0.3, 1.4, lin(0xb79a66));
}

/** A thieves' camp by its kind: two patched tents behind, the stolen cart at the side, the men stand before it (+z). */
function thieves(m: Mesher, s: Style, id: number): void {
  const rag = lin(id === OM.ThiefBow ? 0x5f6a48 : id === OM.ThiefRider ? 0x7a5648 : 0x7d6d50);
  tent(m, -2.9, -2.1, 3.0, 2.3, 1.8, 1.25, rag);
  tent(m, id === OM.ThiefBow ? -0.1 : 0.5, -2.9, 2.8, 2.1, 1.65, 1.75, tone(rag, 0.82));
  // Patches on the flysheets.
  m.set(lin(0xa89468)).slab([-2.4, 0.62, -1.35], [-1.9, 0.62, -1.5], [-2.15, 1.05, -1.75], [-2.6, 1.05, -1.6], 0.07, [1, 1, 0.2]);
  campfire(m, s, THIEF_FIRE.x, THIEF_FIRE.z, id === OM.ThiefClub ? 0.85 : 0.5);
  m.set(s.wood);
  m.rod([-2.2, 0.2, 0.0], [-2.0, 0.2, 1.4], 0.18, 6);
  if (id === OM.ThiefClub) {
    // A pot on three poles over the big fire, a chopping block, bones and barrels.
    m.rod([1.0, 0.2, 1.5], [-0.1, 0.2, 1.9], 0.18, 6);
    const top: P3 = [THIEF_FIRE.x, 2.1, THIEF_FIRE.z];
    m.set(s.timber);
    for (let i = 0; i < 3; i++) m.rod([top[0] + Math.sin(i * 2.09) * 1.05, 0, top[2] + Math.cos(i * 2.09) * 1.05], top, 0.05, 5);
    m.set(IRON).cyl(top[0], top[2], 0.95, 1.35, 0.26, 0.34, 8, true);
    m.set(s.wood).cyl(-3.4, 1.3, 0, 0.5, 0.35, 0.33, 8, true);
    barrel(m, s, -4.2, 0.2);
    barrel(m, s, -4.0, 0.9, 0.28, 0.8);
    stolenCart(m, s, 3.2, -0.4, 0.5);
  } else if (id === OM.ThiefBow) {
    // A lookout on four poles with a ladder, sharpened stakes in front.
    m.set(s.timber);
    for (const [x, z] of [[2.9, -2.9], [4.7, -2.9], [2.9, -1.1], [4.7, -1.1]] as const) m.block(x, -0.2, z, 0.16, 3.9, 0.16);
    m.set(s.wood).box(2.7, 2.6, -3.1, 4.9, 2.75, -0.9);
    m.box(2.7, 3.3, -0.98, 4.9, 3.42, -0.9);
    m.box(2.7, 3.3, -3.1, 4.9, 3.42, -3.02);
    m.set(rag).slab([2.6, 4.0, -3.2], [5.0, 4.0, -3.2], [5.0, 3.65, -0.8], [2.6, 3.65, -0.8], 0.05, [0, 1, 0.2]);
    m.set(s.timber);
    m.rod([3.5, 0, -0.1], [3.5, 2.8, -0.9], 0.05, 5);
    m.rod([4.1, 0, -0.1], [4.1, 2.8, -0.9], 0.05, 5);
    for (let i = 1; i < 6; i++) m.rod([3.5, i * 0.46, -0.1 - i * 0.13], [4.1, i * 0.46, -0.1 - i * 0.13], 0.035, 4);
    for (let i = 0; i < 7; i++) m.rod([-3.6 + i * 1.1, 0, 2.3 + (i % 2) * 0.2], [-3.6 + i * 1.1, 1.15, 3.0 + (i % 2) * 0.2], 0.07, 5);
    stolenCart(m, s, 3.4, 1.2, 1.3);
  } else {
    // A hitching rail with hay and saddles, and room for the horses.
    m.set(s.timber);
    for (const x of [-4.4, -2.6]) m.block(x, -0.2, 1.7, 0.14, 1.35, 0.14);
    m.box(-4.6, 0.95, 1.64, -2.4, 1.07, 1.76);
    m.set(lin(0xc7a94e)).tbox(-3.5, 0, 2.5, 1.7, 0.75, 1.0, 0.25);
    m.tbox(-4.6, 0, 2.3, 0.9, 0.5, 0.8, 0.2);
    m.set(lin(0x5a3622));
    for (const x of [-3.1, -3.9]) m.tbox(x, 1.02, 1.7, 0.45, 0.22, 0.55, 0.1);
    m.set(s.wood).box(1.0, 0, 1.6, 2.4, 0.4, 2.1);
    m.set(COMMON.water).box(1.08, 0.36, 1.68, 2.32, 0.42, 2.02);
    stolenCart(m, s, 3.3, -0.8, 0.2);
  }
}

/** Supply depot: an awning over stores, crates, barrels and sacks, a cart and a pennant. */
function depot(m: Mesher, s: Style): void {
  // The awning: four posts and a sloping canvas roof.
  m.set(s.timber);
  for (const x of [-2.6, 2.6]) {
    m.block(x, -0.2, -2.2, 0.16, 3.0, 0.16);
    m.block(x, -0.2, 1.0, 0.16, 2.3, 0.16);
  }
  m.set(COMMON.canvas).slab([-2.9, 2.85, -2.4], [2.9, 2.85, -2.4], [2.9, 2.15, 1.3], [-2.9, 2.15, 1.3], 0.05, [0, 1, 0.4]);
  m.set(tone(COMMON.canvas, 0.88)).box(-2.9, 1.95, 1.25, 2.9, 2.15, 1.32);
  // Stores under it.
  for (let i = 0; i < 4; i++) crate(m, s, -2.0 + i * 0.9, 0, -1.5, 0.8, (i % 2) * 0.2);
  crate(m, s, -1.6, 0.8, -1.5, 0.7, 0.3);
  crate(m, s, -0.6, 0.8, -1.5, 0.7, 0.1);
  for (let i = 0; i < 4; i++) barrel(m, s, 0.9 + (i % 2) * 0.7, -0.4 + Math.floor(i / 2) * 0.75);
  for (let i = 0; i < 5; i++) sack(m, -2.2 + i * 0.5, 0.4 + (i % 2) * 0.2, i * 0.6);
  // A cart beside it and a pennant on the corner post.
  cart(m, s, 3.0, 2.4, -0.6, COMMON.canvas);
  banner(m, s, -2.6, -2.2, 2.8, 1.6, 0.9, 0.55, 'pennant', 1);
}

/** Sacred grove: standing stones in a ring round a spring and an offering stone. Its trees are the forest's (world/groves.ts). */
function grove(m: Mesher): void {
  const n = 7;
  const r = 8.4;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const b = a + Math.PI / n;
    standingStone(m, Math.sin(b) * (r - 0.6), Math.cos(b) * (r - 0.6), 0.8, 1.8 + (i % 2) * 0.5, 0.5, b, lin(0x8f8a80));
  }
  // The spring: a ring of stones round still water, and a flat offering stone.
  m.set(lin(0x7f7a70));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    m.block(Math.sin(a) * 1.3, -0.1, Math.cos(a) * 1.3, 0.45, 0.32, 0.45);
  }
  m.set(COMMON.water).cyl(0, 0, -0.05, 0.08, 1.15, 1.15, 10, true);
  m.set(tone(lin(0x8f8a80), 0.9)).tbox(0, -0.1, -2.6, 1.6, 0.55, 0.9, 0.1);
  // Flowers among the grass.
  const cols = [lin(0xe9d55a), lin(0xd8d8e8), lin(0xc0607a)];
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39;
    const rr = 2.4 + (i % 5) * 0.9;
    m.set(cols[i % 3]!).block(Math.sin(a) * rr, 0, Math.cos(a) * rr, 0.16, 0.18, 0.16);
  }
  m.set(CYPRESS).box(-0.05, 0.45, -2.62, 0.05, 0.6, -2.58);
}

/** An envoy's tent before a Free City's hall, in his ruler's colours, with a tall banner, a carpet and gifts. */
function envoy(m: Mesher, s: Style): void {
  bellTent(m, 0, -0.6, 1.75, 3.3, lin(0xeadfc4));
  // Broad bands of the ruler's colour from the peak to the eaves, and a valance.
  for (let i = 0; i < 6; i++) {
    const a = (i + 0.5) * Math.PI / 3, w = 0.2;
    const at = (r: number, y: number, d: number): P3 => [Math.sin(a + d) * r, y, -0.6 + Math.cos(a + d) * r];
    m.player(1).slab(at(1.84, 1.1, -w), at(1.84, 1.1, w), at(0.2, 3.2, w), at(0.2, 3.2, -w), 0.05, [Math.sin(a), 0.7, Math.cos(a)]);
  }
  m.player(0.8).box(-0.75, 0.01, 1.1, 0.75, 0.06, 3.1);
  m.set(GOLD).box(-0.75, 0.02, 3.0, 0.75, 0.075, 3.12);
  banner(m, s, 1.9, 1.5, 0, 6.2, 1.9, 1.3, 'flag', 1);
  banner(m, s, -1.9, 1.5, 0, 4.2, 1.0, 0.7, 'pennant', -1);
  crate(m, s, -1.7, 0, 0.5, 0.6, 0.3);
  sack(m, 1.75, 0.55, 0.4);
}

/** The raiders' war banner: a tall pole with a ragged cloth in the raider colour and a horse tail. */
function raiderBanner(m: Mesher, s: Style): void {
  m.set(lin(0x3a2a1e)).cyl(0, 0, 0, 3.8, 0.045, 0.035, 5);
  m.set(lin(0xd8d0c0)).cyl(0, 0, 3.8, 4.15, 0.09, 0, 5);
  m.set(lin(0x2a2420)).cyl(0, 0, 3.35, 3.8, 0.08, 0.1, 5);
  m.box(-0.02, 3.35, -0.02, 0.02, 3.4, 0.02);
  // Ragged cloth: strips of uneven length, swaying.
  m.sway = (lx) => Math.min(1, Math.abs(lx) / 1.1);
  const tops = [3.62, 3.62, 3.62, 3.62];
  const lows = [2.3, 2.0, 2.45, 2.15];
  for (let i = 0; i < 4; i++) {
    const x0 = 0.05 + i * 0.27;
    const x1 = x0 + 0.27;
    m.player(i % 2 === 0 ? 1 : 0.85).panel([x0, tops[i]!, 0], [x1, tops[i]!, 0], [x1, lows[i]!, 0], [x0, lows[i]! + 0.15, 0], [0, 0, 1]);
  }
  // A bone-white mark on the cloth.
  m.set(lin(0xe6e0d0)).box(0.4, 2.85, -0.015, 0.75, 3.2, 0.015);
  m.sway = null;
  void s;
}
