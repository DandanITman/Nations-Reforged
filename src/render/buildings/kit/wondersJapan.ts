// Japanese wonders (GDD 5.9, docs/TECH.md 26.6): the Great Shrine (Ise style: a raised hall of plain
// cypress under thatch with chigi and katsuogi, a vermilion torii and fences), the Great Buddha Hall
// (Todai-ji: a vast two-storey hall with golden shibi and the Buddha's face in the upper window), the
// Dejima trade post (a fan-shaped island with warehouses, the Dutch house, a tall flag and a ship) and
// White Heron Castle (Himeji), the Great Wonder. Models face +z and stay inside their footprint.

import type { Mesher } from './Mesher';
import { BRONZE, cedar, chigiRidge, CYPRESS, GRAVEL_WHITE, sailingShip, shibi, skirtRoof, steps } from './monuments';
import { banner, curvedRoof, facade, FOUNDATION, gableRoof, pad, PAD_Y, patch } from './parts';
import { torii, ishigaki, yardTree } from './forms';
import { lantern } from './props';
import { water } from './fortParts';
import { prism } from '../../forts/kit/geom';
import { COMMON, mix, tone, type Style } from './style';
import { lin } from '../../world/palette';

/** One storey of a keep or hall: walls from y0 with a curved roof. Returns the wall top. */
function storey(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y0: number, h: number, ov: number, rise: number, frontGable: boolean, gables: boolean, door = false): number {
  const y1 = y0 + h;
  m.set(s.wall).box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  facade(m, s, cx, cz, w, d, y0, y1, { door, storeys: 1 });
  curvedRoof(m, s, cx, cz, w, d, y1, rise, ov, gables, frontGable, s.wall);
  return y1;
}

/** A multi-tier keep: tiers of (w, d, h, ov, rise), the lower ones with front gables, the top an irimoya. */
function keep(m: Mesher, s: Style, cx: number, cz: number, y0: number, tiers: readonly (readonly [number, number, number, number, number])[]): number {
  let y = y0;
  for (let i = 0; i < tiers.length; i++) {
    const [tw, td, th, ov, rise] = tiers[i]!;
    const last = i === tiers.length - 1;
    const y1 = storey(m, s, cx, cz, tw, td, y, th, ov, rise, !last && i % 2 === 0, last, i === 0);
    if (i === 0) m.body(cx - tw / 2, cz - td / 2, cx + tw / 2, cz + td / 2, y1);
    y = y1 + rise * 0.45;
  }
  return y;
}

/** A plank fence of plain wood along a line, posts every 2 m, `h` high. */
function boardFence(m: Mesher, ax: number, az: number, bx: number, bz: number, h: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const a = Math.atan2(bx - ax, bz - az);
  m.set(CYPRESS).tbox((ax + bx) / 2, PAD_Y - 0.3, (az + bz) / 2, 0.12, h + 0.3, len, a);
  const n = Math.max(1, Math.round(len / 2));
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const x = ax + (bx - ax) * f;
    const z = az + (bz - az) * f;
    m.set(tone(CYPRESS, 0.82)).block(x, PAD_Y - 0.3, z, 0.22, h + 0.55, 0.22);
    m.set(COMMON.gold).block(x, PAD_Y + h + 0.25, z, 0.25, 0.08, 0.25);
  }
}

/** A raised shrine hall on posts under thatch with chigi and katsuogi. Returns its ridge top. */
function shrineHall(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, floor: number, h: number, rise: number, logs: number, size: number): number {
  const wood = tone(CYPRESS, 0.86);
  m.set(wood);
  for (let i = 0; i < 4; i++) for (const sz of [-1, 1]) m.cyl(cx - w / 2 + (i * w) / 3, cz + sz * (d / 2), PAD_Y - 0.3, PAD_Y + floor, 0.16 * size, 0.16 * size, 6, false);
  m.set(tone(CYPRESS, 0.9)).box(cx - w / 2 - 0.5, PAD_Y + floor - 0.22, cz - d / 2 - 0.5, cx + w / 2 + 0.5, PAD_Y + floor, cz + d / 2 + 0.5);
  // Veranda railing.
  m.set(wood);
  m.box(cx - w / 2 - 0.45, PAD_Y + floor + 0.55, cz + d / 2 + 0.4, cx + w / 2 + 0.45, PAD_Y + floor + 0.65, cz + d / 2 + 0.5);
  m.box(cx - w / 2 - 0.45, PAD_Y + floor + 0.55, cz - d / 2 - 0.5, cx + w / 2 + 0.45, PAD_Y + floor + 0.65, cz - d / 2 - 0.4);
  const y0 = PAD_Y + floor;
  const y1 = y0 + h;
  m.set(CYPRESS).box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  m.body(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, y1);
  // Boards and the door.
  m.set(tone(CYPRESS, 0.8));
  const n = Math.max(2, Math.round(w / 0.9));
  for (let i = 1; i < n; i++) {
    const x = cx - w / 2 + (i * w) / n;
    m.box(x - 0.04, y0, cz + d / 2 - 0.02, x + 0.04, y1, cz + d / 2 + 0.04);
    m.box(x - 0.04, y0, cz - d / 2 - 0.04, x + 0.04, y1, cz - d / 2 + 0.02);
  }
  m.set(COMMON.black).box(cx - w * 0.12, y0, cz + d / 2 - 0.01, cx + w * 0.12, y1 - 0.4, cz + d / 2 + 0.06);
  // Freestanding ridge pillars at the gable ends.
  m.set(wood);
  for (const sx of [-1, 1]) m.cyl(cx + sx * (w / 2 + 0.55), cz, PAD_Y - 0.3, y1 + rise - 0.3, 0.17 * size, 0.15 * size, 6, false);
  m.push().move(cx, 0, 0);
  const top = gableRoof(m, 0, cz, w, d, y1, rise, 0.75, true, s.roof, s.roofEdge, CYPRESS, 0.5 * size, 0, 'thatch');
  chigiRidge(m, CYPRESS, COMMON.gold, w / 2 + 0.45, cz, top - 0.1, logs, size);
  m.pop();
  return top + size;
}

// ---------------------------------------------------------------------------------------------
// Great Shrine (16 x 16, era 1).
// ---------------------------------------------------------------------------------------------

export function greatShrine(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, GRAVEL_WHITE, 0.7));
  // Outer fence with the way in at the front.
  const f = hw - 0.4;
  const g = hd - 0.4;
  boardFence(m, -f, -g, f, -g, 1.5);
  boardFence(m, -f, -g, -f, g, 1.5);
  boardFence(m, f, -g, f, g, 1.5);
  boardFence(m, -f, g, -2.0, g, 1.5);
  boardFence(m, 2.0, g, f, g, 1.5);
  torii(m, 0, g - 0.6, 3.4, 5.6);
  // Stepping-stone approach between lanterns and the owner's nobori.
  patch(m, -1.0, 2.6, 1.0, g, tone(GRAVEL_WHITE, 0.9));
  m.set(tone(s.stone, 1.05));
  for (let k = 0; k < 5; k++) m.block(0, PAD_Y, 3.0 + k * 0.85, 1.3, 0.12, 0.6);
  for (const sx of [-1, 1]) {
    lantern(m, s, sx * 1.6, 5.4);
    lantern(m, s, sx * 1.6, 3.4);
    banner(m, s, sx * 2.9, 5.8, PAD_Y, 6.6, 0.9, 3.4, 'nobori', sx > 0 ? 1 : -1);
  }
  // Inner fence round the main hall, with a small plain torii.
  const ix = 5.2;
  boardFence(m, -ix, -5.0, ix, -5.0, 1.1);
  boardFence(m, -ix, -5.0, -ix, 2.4, 1.1);
  boardFence(m, ix, -5.0, ix, 2.4, 1.1);
  boardFence(m, -ix, 2.4, -1.2, 2.4, 1.1);
  boardFence(m, 1.2, 2.4, ix, 2.4, 1.1);
  torii(m, 0, 2.4, 1.9, 3.0, tone(CYPRESS, 0.8));
  // The main hall (shoden) and its stair.
  const cz = -1.4;
  shrineHall(m, s, 0, cz, 6.8, 4.4, 1.95, 3.0, 3.3, 8, 1.1);
  steps(m, tone(CYPRESS, 0.85), -0.9, 0.9, cz + 2.7, cz + 4.1, PAD_Y, PAD_Y + 1.95, 6);
  // Treasure houses behind.
  for (const sx of [-1, 1]) shrineHall(m, s, sx * 4.4, -6.3, 2.2, 1.5, 1.2, 1.5, 1.4, 3, 0.55);
  // Sacred cedars.
  cedar(m, -6.2, -3.2, 8.2);
  cedar(m, 6.2, -2.8, 8.0);
  cedar(m, -6.3, 1.2, 7.4);
  cedar(m, 6.3, 1.4, 7.2);
}

// ---------------------------------------------------------------------------------------------
// Great Buddha Hall (20 x 18, era 2).
// ---------------------------------------------------------------------------------------------

export function greatBuddhaHall(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -1.7, 3.4, 1.7, hd - 0.1, COMMON.paving);
  // Stone platform.
  const cz = -2.4;
  m.set(s.stone).box(-8.6, FOUNDATION, cz - 5.8, 8.6, PAD_Y + 1.0, cz + 5.8);
  m.set(tone(s.stone, 0.9)).box(-8.7, PAD_Y + 0.85, cz - 5.9, 8.7, PAD_Y + 1.0, cz + 5.9);
  steps(m, s.stone, -2.2, 2.2, cz + 5.8, cz + 7.6, PAD_Y, PAD_Y + 1.0, 4);
  // Lower storey with its skirt roof.
  const y0 = PAD_Y + 1.0;
  const y1 = y0 + 4.4;
  m.set(s.wall).box(-7.6, y0, cz - 4.6, 7.6, y1, cz + 4.6);
  m.body(-7.6, cz - 4.6, 7.6, cz + 4.6, y1);
  facade(m, s, 0, cz, 15.2, 9.2, y0, y1, { doorW: 2.8, storeys: 1 });
  // Great pillars along the front.
  m.set(s.timber);
  for (let i = 0; i < 8; i++) m.cyl(-7.0 + i * 2.0, cz + 4.75, y0, y1, 0.24, 0.24, 6, false);
  // The skirt roof runs from the upper walls out over the lower ones.
  const y2 = y1 + 0.35;
  const y3 = y2 + 3.6;
  skirtRoof(m, s.roof, s.roofEdge, 0, cz, 12.0, 7.2, y2 + 0.5, 2.9, 1.25);
  // Karahafu: a cusped bow-shaped gable over the entrance, on the skirt roof.
  const kz = cz + 3.6 + 2.8;
  const ky = y1 - 0.55;
  m.set(s.roof);
  const segs = 8;
  for (let i = 0; i < segs; i++) {
    const x0 = -2.6 + (5.2 * i) / segs;
    const x1 = -2.6 + (5.2 * (i + 1)) / segs;
    const b0 = Math.cos((x0 / 2.6) * (Math.PI / 2)) ** 2 * 1.1;
    const b1 = Math.cos((x1 / 2.6) * (Math.PI / 2)) ** 2 * 1.1;
    m.slab([x0, ky + b0, kz], [x1, ky + b1, kz], [x1, y2 + 0.6 + b1 * 0.6, cz + 3.6], [x0, y2 + 0.6 + b0 * 0.6, cz + 3.6], 0.12, [0, 1, 1]);
  }
  m.set(s.wall).tri([-2.2, ky - 0.05, kz - 0.3], [2.2, ky - 0.05, kz - 0.3], [0, ky + 1.0, kz - 0.3], [0, 0, 1]);
  m.set(COMMON.gold).box(-0.25, ky + 0.25, kz - 0.28, 0.25, ky + 0.6, kz - 0.24);
  // Upper storey with the window that shows the Buddha's face.
  m.set(s.wall).box(-6.0, y2 - 0.6, cz - 3.6, 6.0, y3, cz + 3.6);
  facade(m, s, 0, cz, 12.0, 7.2, y2, y3, { door: false, storeys: 1 });
  m.set(COMMON.black).box(-1.4, y2 + 0.9, cz + 3.58, 1.4, y2 + 2.5, cz + 3.66);
  m.set(COMMON.gold).rod([0, y2 + 1.75, cz + 3.5], [0, y2 + 1.75, cz + 3.7], 0.55, 10);
  m.set(s.timber).box(-1.5, y2 + 0.8, cz + 3.6, 1.5, y2 + 0.9, cz + 3.72);
  curvedRoof(m, s, 0, cz, 12.0, 7.2, y3, 4.0, 1.5, true, false, s.wall);
  shibi(m, -5.0, 5.0, cz, y3 + 4.25, 1.3);
  // Bronze lantern, stone lanterns and the owner's nobori.
  const lz = 6.4;
  m.set(tone(s.stone, 0.95)).block(0, PAD_Y - 0.2, lz, 1.5, 0.5, 1.5);
  m.set(BRONZE).cyl(0, lz, PAD_Y + 0.3, PAD_Y + 1.6, 0.22, 0.18, 8, false);
  m.cyl(0, lz, PAD_Y + 1.6, PAD_Y + 1.8, 0.65, 0.65, 8);
  m.set(tone(BRONZE, 1.2)).cyl(0, lz, PAD_Y + 1.8, PAD_Y + 2.8, 0.5, 0.5, 8, false);
  m.set(COMMON.black).cyl(0, lz, PAD_Y + 2.0, PAD_Y + 2.6, 0.52, 0.52, 4, false, false, Math.PI / 4);
  m.set(BRONZE).cyl(0, lz, PAD_Y + 2.8, PAD_Y + 3.5, 0.95, 0.12, 8, false, true);
  m.set(COMMON.gold).cyl(0, lz, PAD_Y + 3.5, PAD_Y + 4.0, 0.14, 0, 6, false);
  for (const sx of [-1, 1]) {
    lantern(m, s, sx * 3.4, 5.6);
    banner(m, s, sx * 8.4, hd - 1.2, PAD_Y, 8.6, 1.2, 4.6, 'nobori', sx > 0 ? 1 : -1);
    yardTree(m, sx * 5.8, hd - 1.6, 3.6, COMMON.leafDark, s.timber);
  }
}

// ---------------------------------------------------------------------------------------------
// Dejima Trade Post (20 x 16, era 3).
// ---------------------------------------------------------------------------------------------

/** The fan-shaped island: front edge along z = 3.4, the rounded back toward -z. */
const ISLAND = [-7.2, 3.4, 7.2, 3.4, 7.6, 0.8, 6.8, -2.6, 4.6, -4.9, 1.6, -5.9, -1.6, -5.9, -4.6, -4.9, -6.8, -2.6, -7.6, 0.8] as const;

/** A two-storey kura warehouse at (x, z) turned by `a`: white plaster over a dark band, tile gable roof. */
function kura(m: Mesher, s: Style, x: number, z: number, a: number, w: number, d: number, y0: number): void {
  m.push().move(x, 0, z).turn(a);
  const h = 3.2;
  m.set(s.wall).box(-w / 2, y0, -d / 2, w / 2, y0 + h, d / 2);
  m.body(-w / 2, -d / 2, w / 2, d / 2, y0 + h);
  // Namako walls: a dark band with a white lattice.
  m.set(lin(0x3a3a3e)).box(-w / 2 - 0.03, y0, -d / 2 - 0.03, w / 2 + 0.03, y0 + 1.0, d / 2 + 0.03);
  m.set(COMMON.white);
  for (let i = 0; i < 4; i++) {
    const u = -w / 2 + ((i + 0.5) * w) / 4;
    m.box(u - 0.03, y0 + 0.1, d / 2 + 0.02, u + 0.03, y0 + 0.9, d / 2 + 0.05);
  }
  m.box(-w / 2, y0 + 0.47, d / 2 + 0.02, w / 2, y0 + 0.53, d / 2 + 0.05);
  m.set(s.timber).box(-0.45, y0, d / 2 - 0.02, 0.45, y0 + 1.8, d / 2 + 0.06);
  m.set(s.glass).box(-0.3, y0 + 2.1, d / 2 - 0.02, 0.3, y0 + 2.6, d / 2 + 0.05);
  gableRoof(m, 0, 0, w, d, y0 + h, 1.2, 0.35, true, s.roof, s.roofEdge, s.wall, 0.14, 3, 'slate');
  m.pop();
}

export function dejima(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  // The bay: a bed under shallow water, and the town quay along the front.
  m.set(COMMON.soilDark).box(-hw + 0.05, FOUNDATION, -hd + 0.05, hw - 0.05, PAD_Y - 0.9, 6.4);
  water(m, -hw + 0.05, -hd + 0.05, hw - 0.05, 6.4);
  m.set(s.stone).box(-hw + 0.05, FOUNDATION, 6.4, hw - 0.05, PAD_Y, hd - 0.05);
  m.set(s.ground).box(-hw + 0.05, PAD_Y - 0.05, 6.65, hw - 0.05, PAD_Y + 0.02, hd - 0.05);
  // The island: a stone sea wall and its ground.
  const top = PAD_Y + 0.6;
  m.set(s.stone);
  prism(m, ISLAND, PAD_Y - 1.4, top, 0.15, false);
  const inner: number[] = [];
  for (let i = 0; i < ISLAND.length; i += 2) inner.push(ISLAND[i]! * 0.985, ISLAND[i + 1]! * 0.985 - 0.02);
  m.set(s.ground);
  prism(m, inner, top - 0.1, top, 0, true);
  m.body(-7.4, -5.9, 7.4, 3.4, top + 3.2);
  // Bridge to the town, with its gate on the island.
  m.set(s.wood).box(-0.9, PAD_Y + 0.4, 3.2, 0.9, PAD_Y + 0.58, 6.7);
  m.set(s.timber);
  for (const sx of [-1, 1]) {
    m.box(sx * 0.9 - 0.06, PAD_Y + 0.58, 3.4, sx * 0.9 + 0.06, PAD_Y + 1.25, 6.6);
    for (const z of [4.2, 5.4]) m.block(sx * 0.9, PAD_Y - 0.9, z, 0.18, 1.5, 0.18);
  }
  m.set(s.timber);
  for (const sx of [-1, 1]) m.block(sx * 1.2, top, 2.9, 0.3, 2.6, 0.3);
  curvedRoof(m, s, 0, 2.9, 3.0, 1.0, top + 2.6, 0.7, 0.4, true, false, s.wall);
  m.set(s.wall);
  m.box(-6.6, top, 2.7, -1.35, top + 1.3, 3.0);
  m.box(1.35, top, 2.7, 6.6, top + 1.3, 3.0);
  m.set(s.roof);
  m.box(-6.7, top + 1.3, 2.6, -1.3, top + 1.45, 3.1);
  m.box(1.3, top + 1.3, 2.6, 6.7, top + 1.45, 3.1);
  // Warehouses along the back.
  kura(m, s, -4.8, -2.0, 0.55, 2.6, 2.0, top);
  kura(m, s, -1.8, -3.9, 0.15, 2.6, 2.0, top);
  kura(m, s, 1.8, -3.9, -0.15, 2.6, 2.0, top);
  kura(m, s, 4.8, -2.0, -0.55, 2.6, 2.0, top);
  // The Dutch house: two storeys with a balcony and glazed windows.
  const hz = 0.0;
  m.set(s.wall).box(-2.6, top, hz - 1.4, 2.6, top + 4.4, hz + 1.4);
  facade(m, s, 0, hz, 5.2, 2.8, top, top + 4.4, { storeys: 2, doorW: 1.0 });
  m.set(s.wood).box(-2.8, top + 2.15, hz + 1.4, 2.8, top + 2.3, hz + 2.1);
  m.set(s.timber);
  for (let i = 0; i < 7; i++) m.block(-2.7 + i * 0.9, top + 2.3, hz + 2.05, 0.06, 0.8, 0.06);
  m.box(-2.8, top + 3.05, hz + 2.0, 2.8, top + 3.12, hz + 2.1);
  for (const sx of [-1, 1]) m.block(sx * 2.7, top, hz + 2.05, 0.14, 2.2, 0.14);
  m.set(lin(0x7fa9b8));
  for (const u of [-1.6, -0.5, 0.6, 1.7]) m.box(u - 0.28, top + 2.6, hz + 1.38, u + 0.28, top + 3.6, hz + 1.45);
  curvedRoof(m, s, 0, hz, 5.2, 2.8, top + 4.4, 1.6, 0.6, true, false, s.wall);
  // The flag mast with its yard and the owner's great flag.
  m.set(s.timber).box(1.6, top + 8.6, 1.96, 3.6, top + 8.7, 2.04);
  banner(m, s, 2.6, 2.0, top, 11.0, 2.5, 1.6, 'flag', -1);
  yardTree(m, -3.6, 1.4, 3.0, COMMON.leaf, s.timber);
  // A Dutch East Indiaman at anchor beside the island.
  sailingShip(m, s, 8.6, -2.0, 0, 6.0);
}

// ---------------------------------------------------------------------------------------------
// White Heron Castle (24 x 24, the Great Wonder).
// ---------------------------------------------------------------------------------------------

/** A white plaster wall with a tile cap along a line on the platform. */
function dobei(m: Mesher, s: Style, ax: number, az: number, bx: number, bz: number, y: number, h: number): void {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const a = Math.atan2(bx - ax, bz - az);
  m.set(s.wall).tbox((ax + bx) / 2, y - 0.2, (az + bz) / 2, 0.4, h + 0.2, len, a);
  m.set(s.roof).tbox((ax + bx) / 2, y + h, (az + bz) / 2, 0.75, 0.22, len + 0.3, a);
  m.set(s.roofEdge).tbox((ax + bx) / 2, y + h + 0.22, (az + bz) / 2, 0.22, 0.14, len + 0.3, a);
}

export function whiteHeron(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  // The great stone platform and the stair to its gate.
  const pz = -1.5;
  const ph = 4.2;
  ishigaki(m, s, 0, pz, 21.0, 19.0, 18.6, 16.6, ph);
  const top = PAD_Y + ph;
  steps(m, s.stone, -1.7, 1.7, 6.6, 11.4, PAD_Y, top, 10);
  // White walls round the platform edge and the gatehouse over the stair.
  const ex = 8.95;
  const zb = pz - 7.95;
  const zf = pz + 7.95;
  dobei(m, s, -ex, zb, ex, zb, top, 1.3);
  dobei(m, s, -ex, zb, -ex, zf, top, 1.3);
  dobei(m, s, ex, zb, ex, zf, top, 1.3);
  dobei(m, s, -ex, zf, -2.6, zf, top, 1.3);
  dobei(m, s, 2.6, zf, ex, zf, top, 1.3);
  m.set(s.stone);
  for (const sx of [-1, 1]) m.box(sx * 2.6 - 0.5, top - 0.2, zf - 0.9, sx * 2.6 + 0.5, top + 1.6, zf + 0.4);
  m.set(s.wall).box(-2.6, top + 1.6, zf - 0.9, 2.6, top + 3.6, zf + 0.4);
  facade(m, s, 0, zf - 0.25, 5.2, 1.3, top + 1.6, top + 3.6, { door: false, storeys: 1 });
  curvedRoof(m, s, 0, zf - 0.25, 5.2, 1.3, top + 3.6, 1.0, 0.5, true, false, s.wall);
  m.set(s.timber).box(-1.5, top - 0.1, zf - 0.85, 1.5, top + 1.6, zf + 0.35);
  // The main keep on its own base: five roofs, chidori gables, golden shachihoko on top.
  const kz = -2.6;
  m.set(tone(s.stone, 0.95)).frustum(0, kz, top - 0.3, top + 1.4, 10.4, 9.0, 9.8, 8.4);
  keep(m, s, 0, kz, top + 1.4, [
    [9.4, 8.0, 3.0, 0.9, 1.5],
    [7.8, 6.6, 2.6, 0.8, 1.3],
    [6.4, 5.4, 2.4, 0.7, 1.2],
    [5.0, 4.2, 2.2, 0.6, 1.1],
    [3.8, 3.2, 2.2, 0.6, 1.6],
  ]);
  // Three small keeps linked by roofed galleries.
  const small: [number, number][] = [
    [-7.3, -7.4],
    [7.3, -7.4],
    [-7.3, 2.6],
  ];
  for (const [x, z] of small) {
    m.set(tone(s.stone, 0.95)).frustum(x, z, top - 0.3, top + 0.8, 3.8, 3.4, 3.5, 3.1);
    keep(m, s, x, z, top + 0.8, [
      [3.4, 3.0, 2.1, 0.5, 1.0],
      [2.6, 2.2, 1.8, 0.45, 0.9],
      [1.9, 1.6, 1.6, 0.45, 1.1],
    ]);
  }
  const gallery = (x0: number, z0: number, x1: number, z1: number): void => {
    m.set(s.wall).box(x0, top - 0.2, z0, x1, top + 2.4, z1);
    facade(m, s, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, top, top + 2.4, { door: false, storeys: 1, windows: true });
    gableRoof(m, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, top + 2.4, 1.0, 0.3, x1 - x0 >= z1 - z0, s.roof, s.roofEdge, s.wall, 0.14, 3, 'slate');
  };
  gallery(-5.3, -8.4, 5.3, -6.6);
  gallery(-7.9, -5.6, -6.1, 0.8);
  // The owner's banners: a great standard on the platform and nobori at the foot of the stair.
  banner(m, s, 7.6, 4.9, top, 7.4, 1.3, 4.4, 'nobori', -1);
  for (const sx of [-1, 1]) {
    banner(m, s, sx * 3.0, hd - 0.9, PAD_Y, 8.0, 1.1, 4.4, 'nobori', sx > 0 ? 1 : -1);
    yardTree(m, sx * 9.8, hd - 1.4, 4.2, COMMON.leafDark, s.timber);
  }
  void hw;
}
