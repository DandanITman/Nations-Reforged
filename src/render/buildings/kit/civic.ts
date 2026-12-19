// Civic building models: Town Hall, Market, Library, University and Temple, per nation and era
// (docs/TECH.md 22.4). Models face +z and stay inside their w by d footprint.

import { COMMON, tone, type Style } from './style';
import type { Mesher } from './Mesher';
import { banner, chimney, curvedRoof, door, facade, gableRoof, hall, hearth, onFace, pad, PAD_Y, patch, plinthOf, wallTopOf, windowAt } from './parts';
import { battlements, clockFace, column, domeOnDrum, minaret, obelisk, palm, pylon, roundhouse, spireTower, standingStone, torii, yardTree } from './forms';
import { barrel, cart, crate, fence, lantern, readingTable, sack, stall } from './props';
import { marketPortico, romeLibrary, romeTemple, romeUniversityCourt, tholos } from './rome';

/** Japanese storey: walls from y0 with a curved roof; returns the wall top and the roof top. */
function tier(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y0: number, h: number, ov: number, rise: number, frontGable: boolean, gables = true, door = false): [number, number] {
  const y1 = y0 + h;
  m.set(s.wall).box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  facade(m, s, cx, cz, w, d, y0, y1, { door, storeys: 1 });
  const top = curvedRoof(m, s, cx, cz, w, d, y1, rise, ov, gables, frontGable, s.wall);
  return [y1, top];
}

/** Produce colours for market goods. */
const GOODS = [
  [0.62, 0.12, 0.06],
  [0.35, 0.5, 0.12],
  [0.8, 0.45, 0.06],
  [0.55, 0.38, 0.2],
  [0.72, 0.62, 0.3],
] as const;

/** Below-ground start for foundations of custom blocks. */
const FOUNDATION_Y = -3;

/** Chigi (crossed boards at the gable ends) and katsuogi (ridge logs) of an early Japanese roof. */
export function chigi(m: Mesher, s: Style, halfLen: number, cz: number, top: number, logs: number): void {
  m.set(s.timber);
  for (const sx of [-1, 1]) {
    const x = sx * (halfLen - 0.05);
    m.beam([x, top - 1.0, cz - 0.9], [x, top + 0.9, cz + 0.7], 0.12);
    m.beam([x, top - 1.0, cz + 0.9], [x, top + 0.9, cz - 0.7], 0.12);
  }
  for (let i = 0; i < logs; i++) {
    const x = -halfLen + 0.9 + (i * (halfLen * 2 - 1.8)) / Math.max(1, logs - 1);
    m.set(s.wood).rod([x, top + 0.12, cz - 0.55], [x, top + 0.12, cz + 0.55], 0.14, 6);
  }
}

// ---------------------------------------------------------------------------------------------
// Market: stalls with awnings in the owner's colours, a shop row or market hall behind.
// ---------------------------------------------------------------------------------------------

export function market(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.3, -1.2, hw - 0.3, hd - 0.3, s.era >= 2 ? COMMON.paving : tone(s.ground, 1.08));
  const goods = [GOODS[0], GOODS[1], GOODS[2], GOODS[3]];
  const bz = -hd + 1.9;
  if (s.nation === 'england' && s.era >= 3) {
    // Covered market hall: open arcade on columns, a hall above (era 3), or an iron and glass shed (era 4).
    if (s.era === 3) {
      m.set(s.stone).box(-4.0, PAD_Y, bz - 1.4, 4.0, PAD_Y + 0.25, bz + 1.4);
      for (const x of [-3.6, -1.2, 1.2, 3.6]) for (const z of [bz - 1.1, bz + 1.1]) column(m, s, x, z, PAD_Y + 0.25, 2.6, 0.2, s.stone);
      const y0 = PAD_Y + 2.85;
      m.set(s.wall).box(-4.1, y0, bz - 1.45, 4.1, y0 + 2.4, bz + 1.45);
      facade(m, s, 0, bz, 8.2, 2.9, y0, y0 + 2.4, { door: false, storeys: 1 });
      gableRoof(m, 0, bz, 8.2, 2.9, y0 + 2.4, 1.3, 0.3, true, s.roof, s.roofEdge, s.wall, 0.12, 3, 'slate');
      m.body(-4.1, bz - 1.45, 4.1, bz + 1.45, y0 + 2.4);
      m.set(s.trim).cyl(0, bz, y0 + 3.4, y0 + 4.4, 0.4, 0.4, 8);
      m.set(COMMON.lead).cyl(0, bz, y0 + 4.4, y0 + 5.3, 0.5, 0, 8);
    } else {
      m.set(s.metal);
      for (const x of [-4.0, -1.35, 1.35, 4.0]) for (const z of [bz - 1.3, bz + 1.3]) m.block(x, PAD_Y, z, 0.18, 3.4, 0.18);
      gableRoof(m, 0, bz, 8.4, 2.8, PAD_Y + 3.4, 1.2, 0.3, true, s.glass, s.metal, s.metal, 0.06, 10, 'metal');
      m.body(-4.2, bz - 1.4, 4.2, bz + 1.4, PAD_Y + 3.4);
      stall(m, s, -2.0, bz, 2.4, 1.8, 0, goods);
      stall(m, s, 2.0, bz, 2.4, 1.8, 0, goods);
    }
  } else if (s.nation === 'egypt') {
    // Souk row: flat-roofed shops with cloth shades; a cook fire smokes on the roof.
    const top = hall(m, s, 0, bz, 8.4, 2.6, 3.0, { roof: 'flat', ov: 0.1, door: false, windows: false });
    hearth(m, s, 'flat', -3.0, bz, wallTopOf(s, 3.0), top);
    onFace(m, 0, bz, 8.4, 2.6, 0, () => {
      for (const u of [-2.8, 0, 2.8]) {
        m.set(s.glass).box(u - 0.9, PAD_Y + plinthOf(s), -0.02, u + 0.9, PAD_Y + 2.2, 0.04);
        m.player(0.92).slab([u - 1.1, PAD_Y + 2.7, 0.0], [u + 1.1, PAD_Y + 2.7, 0.0], [u + 1.1, PAD_Y + 2.2, 1.0], [u - 1.1, PAD_Y + 2.2, 1.0], 0.04, [0, 1, 1]);
      }
    });
    if (s.era >= 2) domeOnDrum(m, s, 3.0, -hd + 1.2, 0.8, PAD_Y + 3.6, 0.5, s.era === 3 ? COMMON.lead : s.wall2, 8);
  } else {
    // Japanese shop row (machiya), an English timber row or Roman tabernae, by era.
    const h = s.era >= 3 ? 4.6 : 2.8;
    const top = hall(m, s, 0, bz, 8.4, 2.5, h, { door: false, ov: 0.4, rise: s.roofKind === 'thatch' ? 1.8 : s.roofKind === 'tile' ? 0.8 : 1.3, storeys: s.era >= 3 ? 2 : 1 });
    // The shop row's kitchens: a ridge vent, or a chimney (England's own stack in era 2, below).
    if (!(s.nation === 'england' && s.era === 2)) hearth(m, s, s.roofKind, 2.8, bz, wallTopOf(s, h), top);
    onFace(m, 0, bz, 8.4, 2.5, 0, () => {
      for (const u of [-2.8, 0, 2.8]) door(m, s, u, PAD_Y + plinthOf(s), 1.9, 1.4);
    });
    if (s.nation === 'england' && s.era === 2) chimney(m, s, 3.2, bz - 0.4, PAD_Y + 3.0, PAD_Y + 5.4);
    // The macellum's portico in front of the Roman shops.
    if (s.nation === 'rome' && s.era <= 3) marketPortico(m, s, bz + 1.25, h);
  }
  // Stalls facing the square.
  stall(m, s, -hw + 1.25, 1.0, 2.4, 1.8, Math.PI / 2, goods);
  stall(m, s, hw - 1.25, 1.0, 2.4, 1.8, -Math.PI / 2, [GOODS[4], GOODS[1], GOODS[0]]);
  // A sagging line of pennants runs between the two outer stalls. The tips
  // use the existing banner wind, so the string stays fixed to the uprights.
  const end = hw - 2.05;
  const clearance = s.nation === 'rome' ? 5.0 : 3.95;
  const bunting = (x: number): number => PAD_Y + clearance + 0.46 * (x / end) ** 2;
  for (const x of [-end, end]) {
    m.set(s.timber).block(x, PAD_Y, 2.1, 0.11, bunting(x), 0.11);
    m.set(COMMON.gold).cyl(x, 2.1, bunting(x), bunting(x) + 0.22, 0.12, 0, 5);
  }
  const span = 2 * end / 9;
  for (let i = 0; i < 9; i++) {
    const x = -end + i * span;
    const y = bunting(x);
    const y1 = bunting(x + span);
    m.set(s.timber).panel([x, y, 2.1], [x + span, y1, 2.1], [x + span, y1 - 0.047, 2.1], [x, y - 0.047, 2.1], [0, 0, 1]);
    if (i % 2 === 0) m.player(1);
    else m.set(i === 3 || i === 5 ? COMMON.gold : s.cloth);
    const low = (y + y1) / 2 - 0.61;
    m.sway = (_x, py) => py === low ? 0.55 : 0;
    m.panelTri([x + 0.06, y - 0.025, 2.11], [x + span - 0.06, y1 - 0.025, 2.11], [x + span * 0.5, low, 2.14], [0, 0, 1]);
    m.sway = null;
  }
  if (s.nation === 'england' && s.era === 2) {
    // Market cross.
    m.set(s.stone);
    m.block(0, PAD_Y, 1.6, 1.6, 0.25, 1.6);
    m.block(0, PAD_Y + 0.25, 1.6, 1.1, 0.25, 1.1);
    m.cyl(0, 1.6, PAD_Y + 0.5, PAD_Y + 3.2, 0.16, 0.12, 6);
    m.box(-0.45, PAD_Y + 2.6, 1.55, 0.45, PAD_Y + 2.8, 1.65);
  } else if (s.nation === 'egypt') {
    // A fountain.
    m.set(s.stone).cyl(0, 1.6, PAD_Y, PAD_Y + 0.5, 0.95, 0.95, 8);
    m.set(COMMON.water).cyl(0, 1.6, PAD_Y + 0.4, PAD_Y + 0.52, 0.8, 0.8, 8);
    m.set(s.stone).cyl(0, 1.6, PAD_Y + 0.4, PAD_Y + 1.2, 0.15, 0.25, 6);
  } else if (s.nation === 'japan') {
    lantern(m, s, 0, 2.0);
  } else if (s.nation === 'rome') {
    // The macellum's tholos in the middle of the square.
    tholos(m, s, 0, 1.6, 1.15, s.era === 1 ? 2.0 : 2.4);
  }
  crate(m, s, -1.5, PAD_Y, hd - 0.7, 0.6, 0.2);
  crate(m, s, -0.85, PAD_Y, hd - 0.6, 0.5, -0.3);
  barrel(m, s, 1.4, hd - 0.7);
  sack(m, 0.7, hd - 0.6, 0.6);
  cart(m, s, 3.2, hd - 1.6, -Math.PI / 2 + 0.15, COMMON.hay);
  banner(m, s, -hw + 0.4, -hd + 0.4, PAD_Y, 5.0, 1.0, 0.7, s.nation === 'japan' ? 'nobori' : 'pennant', 1);
}

// ---------------------------------------------------------------------------------------------
// Library: a hall with a tower (Japan, England) or a dome (Egypt).
// ---------------------------------------------------------------------------------------------

export function library(m: Mesher, s: Style, w: number, d: number): void {
  if (s.nation === 'rome') {
    romeLibrary(m, s, w, d);
    readingTable(m, s, -3, 3.55, -.06);
    return;
  }
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  // Turn the table into the far corner to clear the two circular foundations.
  if ((s.nation === 'england' && s.era === 3) || (s.nation === 'egypt' && s.era === 4)) {
    readingTable(m, s, 3.12, 3.5, .4);
  } else if (s.nation === 'egypt') readingTable(m, s, 2.65, 3.85, -.07);
  else readingTable(m, s, 2.96, 2.59, .21);
  if (s.nation === 'japan') {
    if (s.era === 1) {
      // A raised storehouse and a timber lookout tower.
      m.set(s.timber);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(-1.0 + sx * 1.8, 0.8 + sz * 1.4, PAD_Y - 0.2, PAD_Y + 1.3, 0.14, 0.14, 6, false);
      m.set(s.wall).box(-3.2, PAD_Y + 1.3, -0.8, 1.2, PAD_Y + 3.3, 2.4);
      m.body(-3.2, -0.8, 1.2, 2.4, PAD_Y + 3.3);
      const top = gableRoof(m, -1.0, 0.8, 4.4, 3.2, PAD_Y + 3.3, 2.4, 0.55, true, s.roof, s.roofEdge, s.wall, 0.38, 0, 'thatch');
      chigi(m, s, 2.75, 0.8, top - 0.1, 4);
      const tx = 2.4;
      const tz = -2.2;
      m.set(s.timber);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(tx + sx * 1.0, tz + sz * 1.0, PAD_Y - 0.2, PAD_Y + 6.2, 0.13, 0.11, 6, false);
      m.beam([tx - 1.0, PAD_Y + 0.4, tz + 1.0], [tx + 1.0, PAD_Y + 3.0, tz + 1.0], 0.1);
      m.beam([tx + 1.0, PAD_Y + 0.4, tz - 1.0], [tx - 1.0, PAD_Y + 3.0, tz - 1.0], 0.1);
      m.set(s.wood).box(tx - 1.25, PAD_Y + 5.0, tz - 1.25, tx + 1.25, PAD_Y + 5.2, tz + 1.25);
      m.set(s.wall).box(tx - 1.1, PAD_Y + 5.2, tz - 1.1, tx + 1.1, PAD_Y + 5.9, tz + 1.1);
      gableRoof(m, tx, tz, 2.2, 2.2, PAD_Y + 6.2, 1.6, 0.35, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
      banner(m, s, -hw + 0.5, hd - 0.5, PAD_Y, 4.6, 0.7, 2.2, 'nobori', 1);
      return;
    }
    // A plastered storehouse hall and a three-storey pagoda tower.
    hall(m, s, -1.3, 1.2, 5.2, 4.2, s.era === 4 ? 3.6 : 3.0, { ov: 0.45, rise: 1.5 });
    const tx = 2.3;
    const tz = -2.3;
    const sizes = [2.8, 2.3, 1.8];
    let y = PAD_Y + 0.4;
    m.set(s.stone).box(tx - 1.6, FOUNDATION_Y, tz - 1.6, tx + 1.6, y, tz + 1.6);
    for (let i = 0; i < 3; i++) {
      const sz = sizes[i]!;
      const [y1] = tier(m, s, tx, tz, sz, sz, y, i === 0 ? 2.4 : 1.6, 0.55, 0.9, false, false, i === 0);
      if (i === 0) m.body(tx - sz / 2, tz - sz / 2, tx + sz / 2, tz + sz / 2, y1);
      y = y1 + 0.35;
    }
    // Sorin: the spire of rings.
    m.set(s.era === 4 ? s.metal : COMMON.gold);
    m.cyl(tx, tz, y + 0.5, y + 2.6, 0.08, 0.05, 6);
    for (let k = 0; k < 5; k++) m.cyl(tx, tz, y + 0.8 + k * 0.32, y + 0.88 + k * 0.32, 0.22 - k * 0.02, 0.22 - k * 0.02, 6);
    banner(m, s, -hw + 0.5, hd - 0.5, PAD_Y, 4.8, 0.7, 2.4, 'nobori', 1);
    return;
  }
  if (s.nation === 'egypt') {
    if (s.era === 1) {
      // House of Life with two obelisks.
      const top = hall(m, s, 0, -1.2, 6.6, 4.8, 3.4, {});
      obelisk(m, -2.8, 2.8, 0.55, 5.2, s.stone);
      obelisk(m, 2.8, 2.8, 0.55, 5.2, s.stone);
      banner(m, s, 0, -1.2, top - 0.5, 3.6, 1.3, 0.9, 'flag', 1);
      return;
    }
    if (s.era === 4) {
      // A tilted disc library (modern Alexandria).
      discLibrary(m, s, 0, -0.3, 4.0);
      banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 6.0, 1.4, 0.9, 'flag', 1);
      return;
    }
    const top = hall(m, s, 0, -0.6, 7.0, 6.4, 4.2, { doorW: 1.4 });
    domeOnDrum(m, s, 0, -0.6, 2.3, top - 0.3, 1.3, s.era === 3 ? COMMON.lead : s.wall2);
    if (s.era === 3) minaret(m, s, hw - 0.8, -hd + 0.8, 0.38, 10, true);
    banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 5.5, 1.3, 0.9, 'pennant', 1);
    return;
  }
  // England.
  if (s.era === 1) {
    roundhouse(m, s, -1.4, 1.2, 2.6, 1.8, 3.2);
    const tx = 2.4;
    const tz = -2.4;
    m.set(s.stone).cyl(tx, tz, PAD_Y - 0.3, PAD_Y + 5.6, 1.7, 1.35, 10, false);
    m.body(tx - 1.7, tz - 1.7, tx + 1.7, tz + 1.7, PAD_Y + 5.6);
    m.set(s.glass).box(tx - 0.2, PAD_Y + 3.8, tz + 1.35, tx + 0.2, PAD_Y + 4.5, tz + 1.5);
    m.set(s.roof).cyl(tx, tz, PAD_Y + 5.4, PAD_Y + 7.6, 1.75, 0, 10, false);
    banner(m, s, tx, tz, PAD_Y + 7.4, 2.0, 1.0, 0.6, 'pennant', -1);
    return;
  }
  if (s.era === 3) {
    // A domed rotunda.
    m.set(s.stone).cyl(0, -0.4, PAD_Y - 0.4, PAD_Y + 0.5, 3.9, 3.9, 16);
    m.set(s.wall).cyl(0, -0.4, PAD_Y + 0.5, PAD_Y + 5.4, 3.3, 3.3, 16, false);
    m.body(-3.3, -3.7, 3.3, 2.9, PAD_Y + 5.4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      column(m, s, Math.sin(a) * 3.55, -0.4 + Math.cos(a) * 3.55, PAD_Y + 0.5, 4.9, 0.14, s.stone);
      if (i % 2 === 0) {
        m.set(s.glass).tbox(Math.sin(a) * 3.28, PAD_Y + 2.6, -0.4 + Math.cos(a) * 3.28, 0.6, 1.4, 0.1, a);
      }
    }
    m.set(s.stone).cyl(0, -0.4, PAD_Y + 5.4, PAD_Y + 5.8, 3.85, 3.85, 16);
    domeOnDrum(m, s, 0, -0.4, 2.4, PAD_Y + 5.8, 1.2, COMMON.lead);
    m.set(s.door).box(-0.6, PAD_Y + 0.5, 2.85, 0.6, PAD_Y + 2.8, 3.0);
    return;
  }
  // Medieval and modern: a hall and a square tower with battlements.
  hall(m, s, -1.2, 1.0, 5.8, 4.4, s.era === 4 ? 4.2 : 3.2, { roof: s.era === 4 ? 'flat' : 'slate', wall: s.era === 2 ? s.stone : undefined, ov: s.era === 4 ? 0.1 : 0.35 });
  const tx = 2.4;
  const tz = -2.2;
  const tw = 3.0;
  const th = s.era === 4 ? 9.5 : 8.0;
  const tc = s.era === 2 ? s.stone : s.wall;
  m.set(tc).box(tx - tw / 2, PAD_Y - 0.3, tz - tw / 2, tx + tw / 2, PAD_Y + th, tz + tw / 2);
  m.body(tx - tw / 2, tz - tw / 2, tx + tw / 2, tz + tw / 2, PAD_Y + th);
  for (const f of [0, 1, 2, 3] as const) {
    onFace(m, tx, tz, tw, tw, f, () => {
      for (const y of [2.4, 4.8]) windowAt(m, s, 0, PAD_Y + y, 0.5, 1.0);
      if (s.era === 4) clockFace(m, 0, PAD_Y + th - 1.4, 0.7);
    });
  }
  if (s.era === 2) battlements(m, tc, tx - tw / 2, tz - tw / 2, tx + tw / 2, tz + tw / 2, PAD_Y + th, 0.42);
  else {
    m.set(s.wall2).box(tx - tw / 2 - 0.1, PAD_Y + th, tz - tw / 2 - 0.1, tx + tw / 2 + 0.1, PAD_Y + th + 0.4, tz + tw / 2 + 0.1);
  }
  banner(m, s, tx, tz, PAD_Y + th, 3.0, 1.4, 0.9, 'flag', -1);
}

/** The modern Alexandria library: a drum with a sloping disc roof of glass bands. */
function discLibrary(m: Mesher, s: Style, cx: number, cz: number, r: number): void {
  const n = 18;
  const yAt = (z: number): number => PAD_Y + 3.0 + (z - cz) * -0.42;
  m.set(s.stone);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p0x = cx + Math.sin(a0) * r;
    const p0z = cz + Math.cos(a0) * r;
    const p1x = cx + Math.sin(a1) * r;
    const p1z = cz + Math.cos(a1) * r;
    const am = (a0 + a1) / 2;
    m.quad([p0x, -1, p0z], [p1x, -1, p1z], [p1x, yAt(p1z), p1z], [p0x, yAt(p0z), p0z], [Math.sin(am), 0, Math.cos(am)]);
  }
  m.body(cx - r, cz - r, cx + r, cz + r, PAD_Y + 3.0);
  // Roof: bands of glass and steel, sloping down to the front.
  const bands = 7;
  for (let k = 0; k < bands; k++) {
    const x0 = cx - r + (2 * r * k) / bands;
    const x1 = cx - r + (2 * r * (k + 1)) / bands;
    const h0 = Math.sqrt(Math.max(0, r * r - (x0 - cx) * (x0 - cx)));
    const h1 = Math.sqrt(Math.max(0, r * r - (x1 - cx) * (x1 - cx)));
    m.set(k % 2 === 0 ? s.glass : tone(s.metal, 1.2));
    m.quad([x0, yAt(cz - h0), cz - h0], [x1, yAt(cz - h1), cz - h1], [x1, yAt(cz + h1), cz + h1], [x0, yAt(cz + h0), cz + h0], [0, 1, 0.4]);
  }
  m.set(s.accent).box(cx - 1.0, PAD_Y, cz + r - 0.2, cx + 1.0, PAD_Y + 1.6, cz + r + 0.25);
}

// ---------------------------------------------------------------------------------------------
// University: wings around a courtyard with a gate on the front.
// ---------------------------------------------------------------------------------------------

export function university(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  const roofKind = s.era === 4 && s.nation !== 'japan' ? 'flat' : s.roofKind;
  const ov = roofKind === 'flat' ? 0.1 : 0.45;
  const h = s.era >= 3 ? 4.6 : 2.8;
  const court = s.nation === 'england' ? COMMON.lawn : s.nation === 'japan' || s.nation === 'rome' ? COMMON.paving : tone(s.ground, 1.08);
  patch(m, -2.0, -1.8, 2.0, hd - 0.6, court);
  // Back wing and two side wings.
  hall(m, s, 0, -hd + 1.8, w - 1.6, 2.2, h, { roof: roofKind, ov, rise: roofKind === 'thatch' ? 1.7 : roofKind === 'flat' ? undefined : 1.3, storeys: h > 4 ? 2 : 1 });
  for (const sx of [-1, 1]) {
    hall(m, s, sx * (hw - 1.8), 0.5, 2.2, 5.4, h, { roof: roofKind, ov, ridgeX: false, door: false, rise: roofKind === 'thatch' ? 1.7 : roofKind === 'flat' ? undefined : 1.3, storeys: h > 4 ? 2 : 1 });
  }
  // Front wall with the gate.
  const gz = hd - 0.75;
  const wallCol = s.nation === 'england' && s.era === 1 ? s.wall : s.wall2;
  m.set(wallCol);
  m.box(-hw + 0.5, PAD_Y - 0.3, gz - 0.2, -1.4, PAD_Y + 1.6, gz + 0.2);
  m.box(1.4, PAD_Y - 0.3, gz - 0.2, hw - 0.5, PAD_Y + 1.6, gz + 0.2);
  if (s.nation === 'japan') {
    // Roofed gate (mon).
    m.set(s.era === 4 ? s.metal : s.timber);
    for (const sx of [-1, 1]) m.block(sx * 1.2, PAD_Y, gz, 0.26, 2.8, 0.26);
    m.box(-1.3, PAD_Y + 2.5, gz - 0.15, 1.3, PAD_Y + 2.75, gz + 0.15);
    if (s.era === 1) gableRoof(m, 0, gz, 2.6, 0.6, PAD_Y + 2.85, 0.9, 0.3, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
    else curvedRoof(m, s, 0, gz, 2.6, 0.6, PAD_Y + 2.85, 0.7, 0.3, true, false, s.wall);
    yardTree(m, 0, -0.2, 3.2, COMMON.leafDark, s.timber);
    lantern(m, s, -1.4, 1.6);
    banner(m, s, 1.9, gz - 0.6, PAD_Y, 4.6, 0.7, 2.2, 'nobori', 1);
  } else if (s.nation === 'egypt') {
    // Portal and (medieval on) a minaret, like a madrasa.
    m.set(s.wall2).box(-1.4, PAD_Y, gz - 0.5, 1.4, PAD_Y + 4.2, gz + 0.25);
    m.set(s.glass).box(-0.7, PAD_Y, gz + 0.2, 0.7, PAD_Y + 2.9, gz + 0.3);
    m.set(s.accent).box(-1.45, PAD_Y + 3.5, gz + 0.22, 1.45, PAD_Y + 3.8, gz + 0.3);
    if (s.era === 2 || s.era === 3) minaret(m, s, -hw + 0.85, -hd + 0.85, 0.4, 10, s.era === 3);
    if (s.era === 4) domeOnDrum(m, s, 0, -hd + 1.7, 1.2, PAD_Y + h + 0.3, 0.6, s.accent, 10);
    palm(m, 1.0, 0.2, 3.6, 0.4, 3.3);
    banner(m, s, 2.0, gz - 0.6, PAD_Y, 4.8, 1.1, 0.7, 'flag', 1);
  } else if (s.nation === 'rome') {
    // An arched gateway with a pediment, a fountain and cypresses (kit/rome.ts).
    romeUniversityCourt(m, s, gz, h, -hd + 1.8 + 1.1 + 0.12);
  } else {
    // A gate tower (Oxford quad).
    const gh = s.era === 1 ? 4.2 : s.era === 4 ? 7.5 : 6.6;
    const gc = s.era === 1 ? s.wall : s.era === 2 ? s.stone : s.wall;
    m.set(gc).box(-1.4, PAD_Y - 0.3, gz - 0.9, 1.4, PAD_Y + gh, gz + 0.35);
    m.body(-1.4, gz - 0.9, 1.4, gz + 0.35, PAD_Y + gh);
    m.set(s.door).box(-0.6, PAD_Y, gz + 0.3, 0.6, PAD_Y + 2.4, gz + 0.4);
    onFace(m, 0, gz - 0.275, 2.8, 1.25, 0, () => windowAt(m, s, 0, PAD_Y + gh - 1.6, 0.6, 1.0));
    if (s.era === 1) gableRoof(m, 0, gz - 0.275, 2.8, 1.25, PAD_Y + gh, 1.4, 0.3, true, s.roof, s.roofEdge, gc, 0.35, 0, 'thatch');
    else if (s.era === 4) {
      m.set(s.wall2).box(-1.5, PAD_Y + gh, gz - 1.0, 1.5, PAD_Y + gh + 0.3, gz + 0.45);
      onFace(m, 0, gz - 0.275, 2.8, 1.25, 0, () => clockFace(m, 0, PAD_Y + gh - 0.9, 0.5));
    } else {
      battlements(m, gc, -1.4, gz - 0.9, 1.4, gz + 0.35, PAD_Y + gh, 0.36);
      for (const sx of [-1, 1]) m.set(gc).cyl(sx * 1.4, gz + 0.3, PAD_Y, PAD_Y + gh + 1.0, 0.35, 0.3, 6);
    }
    yardTree(m, 0, -0.4, 3.4, COMMON.leaf, s.timber);
    banner(m, s, 0, gz - 0.3, PAD_Y + gh, 2.4, 1.2, 0.8, 'flag', 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Temple: a shrine and pagoda, sun temple, parish church, or Roman rotunda.
// ---------------------------------------------------------------------------------------------

/** Set back each upper storey, leaving a wide band of upturned eaves visible from above. */
function shrineRoof(m: Mesher, s: Style, z: number, y: number): void {
  const early = s.era === 1;
  const roofCol = early ? s.roof : s.era === 2 ? COMMON.slate : [0.057, 0.22, 0.17] as const;
  const shrine: Style = { ...s, roof: roofCol, roofEdge: tone(roofCol, 0.56), accent2: COMMON.gold };
  for (let level = 0; level < (early ? 1 : 2); level++) {
    const span = 4 - level * 0.81;
    curvedRoof(m, shrine, 0, z, span, span - 0.68, y, 1.33, 0.97, false, false, COMMON.white);
    const w = span - 0.81;
    const d = w - 0.68;
    m.set(s.cloth).block(0, y + 0.15, z, w, 1.88, d);
    m.set(COMMON.vermilion);
    for (const x of [-w / 2, 0, w / 2]) for (const side of [-1, 1]) {
      m.block(x, y + 0.16, z + side * d / 2, 0.19, 1.87, 0.19);
    }
    y += 2.03;
    m.block(0, y - 0.28, z, w + 0.32, 0.27, d + 0.32);
    m.set(COMMON.gold).block(0, y - 0.34, z, w + 0.26, 0.08, d + 0.26);
  }
  if (early) {
    const top = gableRoof(m, 0, z, 3.19, 2.51, y, 1.98, 0.61, true, s.roof, s.roofEdge, s.wall, 0.33, 4, 'thatch');
    chigi(m, s, 2.17, z, top - 0.1, 5);
    return;
  }
  const peak = curvedRoof(m, shrine, 0, z, 2.38, 2.38, y, 1.58, 0.76, false, false, COMMON.white);
  m.set(COMMON.gold).cyl(0, z, peak, peak + 2.24, 0.15, 0.01, 8);
  for (let k = 0; k < 5; k++) {
    const r = 0.41 - k * 0.05;
    m.cyl(0, z, peak + 0.24 + k * 0.28, peak + 0.37 + k * 0.28, r, r * 0.6, 8);
  }
}

/** A stained-glass rose set against the gable over the church door. */
function roseWindow(m: Mesher, x: number, y: number, z: number): void {
  m.push().move(x, y, z);
  m.set(COMMON.slateEdge).rod([0, 0, 0], [0, 0, 0.12], 0.84, 12);
  m.set(COMMON.gold).rod([0, 0, 0.11], [0, 0, 0.15], 0.74, 12);
  m.player().rod([0, 0, 0.14], [0, 0, 0.18], 0.63, 12);
  m.set(COMMON.canvas);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 4;
    const u = 0.64 * Math.cos(a), v = 0.64 * Math.sin(a);
    m.beam([u, v, 0.19], [-u, -v, 0.19], 0.065);
  }
  m.set(COMMON.gold).rod([0, 0, 0.18], [0, 0, 0.26], 0.22, 8);
  m.pop();
}

export function temple(m: Mesher, s: Style, w: number, d: number): void {
  if (s.nation === 'rome') {
    romeTemple(m, s, w, d);
    return;
  }
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.nation === 'japan' ? COMMON.paving : s.ground);
  if (s.nation === 'japan') {
    // Raised shrine hall: thatch with chigi (era 1), slate or copper pagoda later.
    const cz = -1.5;
    patch(m, -1.05, cz + 2, 1.05, hd - 0.06, COMMON.gravel);
    m.set(COMMON.vermilion);
    for (let i = 0; i < 3; i++) for (const sz of [-1, 1]) m.cyl(-1.9 + i * 1.9, cz + sz * 1.5, PAD_Y - 0.2, PAD_Y + 1.0, 0.13, 0.13, 6, false);
    m.set(s.wood).box(-2.5, PAD_Y + 0.9, cz - 2.0, 2.5, PAD_Y + 1.1, cz + 2.0);
    const y0 = PAD_Y + 1.1;
    m.set(s.era >= 2 ? COMMON.white : s.wall).box(-2.0, y0, cz - 1.5, 2.0, y0 + 2.2, cz + 1.5);
    m.set(COMMON.vermilion);
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) m.block(sx * 2.0, y0, cz + sz * 1.5, 0.2, 2.2, 0.2);
    m.body(-2.5, cz - 2.0, 2.5, cz + 2.0, y0 + 2.2);
    m.set(s.door).box(-0.7, y0, cz + 1.48, 0.7, y0 + 1.8, cz + 1.56);
    // Steps.
    for (let k = 0; k < 4; k++) m.set(s.wood).block(0, PAD_Y, cz + 2.16 + k * 0.32, 1.85, 0.26 * (4 - k), 0.32);
    shrineRoof(m, s, cz, y0 + 2.2);
    torii(m, 0, 3.3, 2.8, 4.06);
    // Sacred rope fence behind and lanterns along the path.
    lantern(m, s, -1.9, 1.4);
    lantern(m, s, 1.9, 1.4);
    fence(m, s, [-hw + 0.4, -hd + 0.4, hw - 0.4, -hd + 0.4], s.era >= 3 ? 'stone' : 'rail', 0.9);
    yardTree(m, -hw + 1.4, 2.6, 3.6, COMMON.leafDark, s.timber);
    yardTree(m, hw - 1.4, 2.8, 3.4, COMMON.leafDark, s.timber);
    banner(m, s, hw - 1.2, hd - 0.6, PAD_Y, 5.2, 0.7, 2.6, 'nobori', -1);
    return;
  }
  if (s.nation === 'egypt') {
    // Twin gilt obelisks, a stepped sun sanctuary and an open roof terrace behind the pylons.
    const gateH = s.era === 1 ? 4.6 : 5.4;
    pylon(m, s, 0, 3.3, w - 0.6, 1.6, gateH, 1.8);
    const sunY = PAD_Y + gateH * 0.66 + 1.66;
    m.set(s.accent).rod([0, sunY, 3.11], [0, sunY, 3.56], 0.98, 14);
    m.set(COMMON.gold).rod([0, sunY, 3.09], [0, sunY, 3.61], 0.78, 14);
    const cz = -1.9;
    const hallTop = hall(m, s, 0, cz, 6.2, 4.2, 4.0, { roof: 'flat', ov: 0.1, wall: s.era === 4 ? s.wall2 : s.stone });
    for (const x of [-2.7, -0.9, 0.9, 2.7]) column(m, s, x, 0.9, PAD_Y, 3.8, 0.3, s.era === 4 ? s.wall2 : s.stone);
    m.set(s.roof).box(-3.3, PAD_Y + 3.8, cz + 2.1, 3.3, PAD_Y + 4.05, 1.4);
    for (const side of [-1, 1]) obelisk(m, side * 3.85, 0.05, 0.82, gateH + 3.93, s.wall2);
    const base = hallTop - 0.97;
    for (let i = 0; i < 3; i++) {
      const width = 3.34 - i * 0.61;
      m.set(s.stone).block(0, base + i * 0.86, cz, width, 0.86, width);
      m.set(s.accent).block(0, base + i * 0.86 + 0.68, cz, width + 0.1, 0.18, width + 0.1);
    }
    m.set(COMMON.gold).frustum(0, cz, base + 2.58, base + 4.03, 1.95, 1.95, 0.08, 0.08);
    return;
  }
  // England: a church with a tower and spire.
  const nave = s.era === 1 ? s.wall : s.era === 4 ? s.wall : s.stone;
  const roofKind = s.era === 1 ? 'thatch' : 'slate';
  hall(m, s, -0.9, -0.7, 4.0, 6.2, s.era === 1 ? 2.6 : 3.6, { roof: roofKind, ridgeX: false, door: false, wall: nave, ov: s.era === 1 ? 0.5 : 0.3, rise: s.era === 1 ? 2.6 : 2.4 });
  // Chancel at the back.
  hall(m, s, -0.9, -3.6, 2.8, 1.1, s.era === 1 ? 2.0 : 2.8, { roof: roofKind, ridgeX: false, door: false, windows: false, wall: nave, ov: 0.25, rise: 1.6, body: false });
  // Tower and spire by the west door.
  const tw = s.era === 1 ? 1.8 : 2.2;
  const towerH = s.era === 1 ? 4.4 : 6.4;
  spireTower(m, s, 2.4, 2.3, tw, towerH, s.era === 1 ? 3.5 : 5.6, s.era === 1 ? s.timber : nave, s.era === 1 ? s.roof : COMMON.slateEdge);
  const towerTop = PAD_Y + towerH + 0.15;
  m.set(COMMON.gold).block(2.4, towerTop - 0.28, 2.3, tw + 0.24, 0.15, tw + 0.24);
  if (s.era >= 3) onFace(m, 2.4, 2.3, tw, tw, 0, () => clockFace(m, 0, PAD_Y + 4.6, 0.5));
  m.set(s.door).box(-1.5, PAD_Y + plinthOf(s), 2.38, -0.3, PAD_Y + 2.2, 2.46);
  roseWindow(m, -0.9, PAD_Y + (s.era === 1 ? 3.2 : 3.87), 2.4);
  for (const side of [-1, 1]) {
    const x = -0.9 + side * 0.87;
    m.set(s.stone).block(x, PAD_Y, 2.55, 0.29, 2.1, 0.53);
    m.set(COMMON.slateEdge).beam([x + side * 0.23, PAD_Y + 2.07, 2.65], [-0.9, PAD_Y + 2.78, 2.65], 0.24);
  }
  // Churchyard.
  for (const [x, z] of [
    [2.6, -1.6],
    [3.4, -2.4],
    [2.4, -3.2],
    [3.6, -0.6],
  ] as const) m.set(s.stone).block(x, PAD_Y - 0.1, z, 0.45, 0.75, 0.14);
  if (s.era === 1) {
    for (let i = 0; i < 3; i++) standingStone(m, -3.6 + i * 0.4, 3.0 - i * 1.0, 0.6, 2.0 + i * 0.3, 0.45, i * 0.6, s.stone);
  } else {
    yardTree(m, -3.5, 3.4, 2.8, COMMON.leafDark, s.timber);
  }
  fence(m, s, [-hw + 0.3, hd - 0.3, 0.8, hd - 0.3], s.era >= 3 ? 'stone' : 'rail', 0.8);
  banner(m, s, 2.4 - tw / 2 + 0.2, 2.3 + tw / 2 - 0.2, towerTop, 2.4, 1.2, 0.8, 'flag', 1);
}
