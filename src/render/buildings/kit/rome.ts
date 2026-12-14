// Roman building models and forms (the 4th nation): terracotta tile roofs, stucco on a stone plinth,
// columns and marble pediments. Era 1 the early Republic (tufa, timber columns, Etruscan temples), 2
// Imperial Rome (the forum, a Maison Carree temple, the Library of Celsus, the domus), 3 Renaissance and
// Baroque Rome (the Campidoglio, a Baroque church with an obelisk, ochre palazzi with green shutters), 4
// modern Rome (EUR travertine: the square Colosseum, a domed church, rationalist porticoes). Models face
// +z and stay inside their w by d footprint, like the rest of the kit (docs/TECH.md 22.4).

import { Layer, type Mesher } from './Mesher';
import { banner, door, facade, FOUNDATION, hall, hearth, onFace, pad, PAD_Y, patch, plinthOf, tileRoof, wallTopOf, windowAt } from './parts';
import { column, domeOnDrum, obelisk, yardTree } from './forms';
import { steps } from './monuments';
import { crate, fence, logPile, sack } from './props';
import { COMMON, tone, type Style } from './style';
import type { RGB } from '../../world/palette';

// ---------------------------------------------------------------------------------------------
// Forms.
// ---------------------------------------------------------------------------------------------

/** An Italian cypress (prop layer): a short trunk and a slender dark spindle `h` tall. */
export function cypress(m: Mesher, x: number, z: number, h: number): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  const r = Math.min(0.45, h * 0.11);
  m.set([0.3, 0.21, 0.13]).cyl(x, z, PAD_Y - 0.1, PAD_Y + 0.5, 0.1, 0.08, 5, false);
  m.set(tone(COMMON.leafDark, 0.82)).cyl(x, z, PAD_Y + 0.35, PAD_Y + h * 0.45, r * 0.7, r, 6, false, true);
  m.set(tone(COMMON.leafDark, 0.9)).cyl(x, z, PAD_Y + h * 0.45, PAD_Y + h, r, 0.03, 6, false);
  m.layer = l;
}

/** A terracotta amphora standing at (x, z), about 0.85 m tall (prop layer). */
export function amphora(m: Mesher, x: number, z: number, k = 1): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(COMMON.amphora);
  m.cyl(x, z, PAD_Y, PAD_Y + 0.18 * k, 0.04 * k, 0.17 * k, 6, false);
  m.cyl(x, z, PAD_Y + 0.18 * k, PAD_Y + 0.6 * k, 0.17 * k, 0.15 * k, 6, false);
  m.set(tone(COMMON.amphora, 0.9)).cyl(x, z, PAD_Y + 0.6 * k, PAD_Y + 0.85 * k, 0.07 * k, 0.05 * k, 6);
  m.layer = l;
}

/** A podium of dressed stone (temples, porticoes) on its foundation, with a cornice. Returns its top. */
export function podium(m: Mesher, col: RGB, cx: number, cz: number, w: number, d: number, h: number): number {
  const top = PAD_Y + h;
  m.set(col).box(cx - w / 2, FOUNDATION, cz - d / 2, cx + w / 2, top, cz + d / 2);
  m.set(tone(col, 1.05)).box(cx - w / 2 - 0.08, top - 0.18, cz - d / 2 - 0.08, cx + w / 2 + 0.08, top, cz + d / 2 + 0.08);
  return top;
}

/** Columns from x0 to x1 (n of them, ends included) at z, from y0, `h` tall, with an entablature on top. */
export function colonnade(m: Mesher, s: Style, x0: number, x1: number, z: number, y0: number, h: number, n: number, r: number, col: RGB, beam = true): void {
  for (let i = 0; i < n; i++) column(m, s, x0 + ((x1 - x0) * i) / Math.max(1, n - 1), z, y0, h, r, col);
  if (beam) m.set(col).box(x0 - r * 1.3, y0 + h, z - r * 1.3, x1 + r * 1.3, y0 + h + 0.35, z + r * 1.3);
}

/**
 * A lean-to portico roof along x from x0 to x1: from the column line at zc (eave height y0) up to a
 * wall at zw (height y1), in tile.
 */
function leanTo(m: Mesher, s: Style, x0: number, x1: number, zc: number, y0: number, zw: number, y1: number): void {
  const out = zc > zw ? 1 : -1;
  m.set(s.roof).slab([x0, y0, zc + out * 0.25], [x1, y0, zc + out * 0.25], [x1, y1, zw], [x0, y1, zw], 0.1, [0, 1, out]);
  m.set(s.roofEdge).box(x0, y0 - 0.12, zc + out * 0.2, x1, y0 + 0.02, zc + out * 0.32);
}

/** A bronze equestrian statue on a pedestal at (x, z), facing +z turned by `rot`. */
export function equestrian(m: Mesher, s: Style, x: number, z: number, rot: number, bronze: RGB = tone(COMMON.olive, 0.9)): void {
  m.push().move(x, 0, z).turn(rot);
  m.set(s.stone).box(-0.55, PAD_Y - 0.2, -0.95, 0.55, PAD_Y + 1.5, 0.95);
  m.set(s.trim).box(-0.65, PAD_Y + 1.5, -1.05, 0.65, PAD_Y + 1.65, 1.05);
  const y = PAD_Y + 1.65;
  m.set(bronze);
  // Horse: legs, barrel, neck and head; the rider on its back with a raised arm.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(sx * 0.18, y, sz * 0.5, 0.12, 0.75, 0.12);
  m.box(-0.24, y + 0.7, -0.68, 0.24, y + 1.15, 0.6);
  m.beam([0, y + 1.0, 0.5], [0, y + 1.55, 0.85], 0.22);
  m.box(-0.1, y + 1.4, 0.8, 0.1, y + 1.62, 1.12);
  m.box(-0.17, y + 1.15, -0.2, 0.17, y + 1.85, 0.12);
  m.block(0, y + 1.85, -0.04, 0.2, 0.24, 0.2);
  m.beam([0.15, y + 1.7, 0.0], [0.42, y + 2.05, 0.25], 0.08);
  m.pop();
}

/** A legion's aquila: a pole with a gold eagle on a wreath, standing at (x, z). */
export function aquila(m: Mesher, s: Style, x: number, z: number, h = 4.2): void {
  const top = PAD_Y + h;
  m.set(s.timber).cyl(x, z, PAD_Y, top, 0.06, 0.05, 6);
  m.set(s.accent2);
  m.rod([x, top - 0.75, z - 0.04], [x, top - 0.75, z + 0.04], 0.26, 8, false);
  m.box(x - 0.35, top - 0.12, z - 0.03, x + 0.35, top + 0.02, z + 0.03);
  m.set(COMMON.gold).block(x, top - 0.12, z, 0.16, 0.42, 0.16);
  m.box(x - 0.55, top + 0.15, z - 0.03, x - 0.08, top + 0.42, z + 0.03);
  m.box(x + 0.08, top + 0.15, z - 0.03, x + 0.55, top + 0.42, z + 0.03);
  m.player(1).box(x - 0.28, top - 1.55, z - 0.02, x + 0.28, top - 1.05, z + 0.02);
}

/** An altar: a stone block with a cornice and a fire ledge, at (x, z). */
function altar(m: Mesher, s: Style, x: number, z: number): void {
  m.set(s.stone).block(x, PAD_Y - 0.1, z, 0.9, 0.95, 0.6);
  m.set(s.trim).block(x, PAD_Y + 0.85, z, 1.05, 0.14, 0.72);
  m.set(COMMON.ash).block(x, PAD_Y + 0.99, z, 0.5, 0.06, 0.32);
}

/** A round fountain basin at (x, z) with a spout. */
function fountain(m: Mesher, s: Style, x: number, z: number, r: number): void {
  m.set(s.stone).cyl(x, z, PAD_Y - 0.1, PAD_Y + 0.5, r, r, 10);
  m.set(COMMON.water).cyl(x, z, PAD_Y + 0.4, PAD_Y + 0.52, r - 0.12, r - 0.12, 10);
  m.set(s.stone).cyl(x, z, PAD_Y + 0.4, PAD_Y + 1.25, 0.12, 0.2, 6);
  m.set(s.trim).cyl(x, z, PAD_Y + 1.25, PAD_Y + 1.4, 0.38, 0.3, 8);
}

/** A tholos: a ring of columns under a conical tile roof (the macellum's pavilion), at (x, z). */
export function tholos(m: Mesher, s: Style, x: number, z: number, r: number, h: number): void {
  m.set(s.stone).cyl(x, z, PAD_Y - 0.2, PAD_Y + 0.3, r + 0.35, r + 0.35, 10);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    column(m, s, x + Math.sin(a) * r, z + Math.cos(a) * r, PAD_Y + 0.3, h, 0.13, s.trim);
  }
  const y = PAD_Y + 0.3 + h;
  m.set(s.trim).cyl(x, z, y, y + 0.3, r + 0.25, r + 0.25, n, false, true);
  m.set(s.roof).cyl(x, z, y + 0.3, y + 1.25, r + 0.4, 0, n, false, true);
  m.set(COMMON.gold).cyl(x, z, y + 1.15, y + 1.5, 0.08, 0, 5);
}

/**
 * A temple front on a building's +z face: a pediment of `rise` over columns from x0 to x1 at z
 * (n columns), standing on y0 and `h` tall, its tile roof running back to zBack.
 */
export function pedimentPorch(m: Mesher, s: Style, x0: number, x1: number, z: number, zBack: number, y0: number, h: number, n: number, r: number, rise: number, col: RGB): number {
  colonnade(m, s, x0, x1, z, y0, h, n, r, col, false);
  const w = x1 - x0 + r * 3;
  const cx = (x0 + x1) / 2;
  const zf = z + r * 1.4;
  m.set(col).box(cx - w / 2, y0 + h, zBack, cx + w / 2, y0 + h + 0.4, zf);
  return tileRoof(m, s, cx, (zf + zBack) / 2, w, zf - zBack, y0 + h + 0.4, rise, 0.18, false, s.trim);
}

// ---------------------------------------------------------------------------------------------
// Temple: a domed sanctuary with timber or marble portico (eras 1 and 2), a Baroque church with
// an obelisk fountain (3), a domed travertine church (4).
// ---------------------------------------------------------------------------------------------

/** A green bronze dome with a gilded rim, visible above the tile roofs from every angle. */
function sanctuary(m: Mesher, s: Style, z: number, y: number, radius: number): void {
  const drum = 1.62;
  const bronze: RGB = s.era === 1 ? [0.125, 0.245, 0.185] : [0.063, 0.263, 0.22];
  domeOnDrum(m, s, 0, z, radius, y, drum, bronze, 16);
  m.set(COMMON.gold).cyl(0, z, y + drum - 0.06, y + drum + 0.09, radius + 0.12, radius + 0.12, 16);
}

export function romeTemple(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  if (s.era === 1) {
    const top = podium(m, s.stone, 0, -0.6, 6.4, 7.0, 1.0);
    steps(m, tone(s.stone, 1.05), -1.6, 1.6, 2.9, 4.3, PAD_Y, top, 4);
    m.set(s.wall).box(-2.4, top, -3.9, 2.4, top + 2.8, -0.1);
    facade(m, s, 0, -2.0, 4.8, 3.8, top, top + 2.8, { windows: false, storeys: 1, doorW: 1.2 });
    m.body(-3.2, -4.1, 3.2, 2.9, top + 2.8);
    for (const x of [-2.5, -0.9, 0.9, 2.5]) column(m, s, x, 2.3, top, 2.8, 0.26, s.timber);
    m.set(s.timber).box(-2.85, top + 2.8, -4.1, 2.85, top + 3.15, 2.65);
    const rt = tileRoof(m, s, 0, -0.72, 5.7, 6.75, top + 3.15, 1.3, 0.4, false, s.trim);
    sanctuary(m, s, -1.75, top + 3.15, 1.91);
    // Terracotta acroteria on the ridge ends.
    m.set(COMMON.amphora);
    m.block(0, rt - 0.2, 2.75, 0.3, 0.55, 0.25);
    m.block(0, rt - 0.2, -4.2, 0.3, 0.55, 0.25);
    altar(m, s, 3.2, 3.6);
    banner(m, s, -3.8, 3.9, PAD_Y, 4.8, 1.0, 0.7, 'flag', 1);
    return;
  }
  if (s.era === 2) {
    patch(m, -hw + 0.3, 2.6, hw - 0.3, hd - 0.1, COMMON.paving);
    const top = podium(m, s.stone, 0, -0.85, 6.0, 6.9, 1.5);
    steps(m, tone(s.stone, 1.05), -2.0, 2.0, 2.6, 4.35, PAD_Y, top, 6);
    // The cella behind a deep porch, ringed by marble columns.
    m.set(s.stone).box(-2.2, top, -4.0, 2.2, top + 4.0, 0.3);
    facade(m, s, 0, -1.85, 4.4, 4.3, top, top + 4.0, { windows: false, storeys: 1, doorW: 1.4, wall: s.stone });
    m.body(-3.0, -4.3, 3.0, 2.6, top + 4.0);
    for (let i = 0; i < 6; i++) column(m, s, -2.5 + i, 2.15, top, 4.0, 0.2, s.trim);
    for (const sx of [-1, 1]) for (const z of [1.1, 0.0, -1.1, -2.2, -3.3]) column(m, s, sx * 2.5, z, top, 4.0, 0.2, s.trim);
    m.set(s.trim).box(-2.75, top + 4.0, -4.05, 2.75, top + 4.55, 2.45);
    const rt = tileRoof(m, s, 0, -0.8, 5.5, 6.5, top + 4.55, 1.1, 0.25, false, s.trim);
    sanctuary(m, s, -1.55, top + 4.55, 2.24);
    m.set(COMMON.gold);
    m.block(0, rt - 0.2, 2.5, 0.3, 0.45, 0.2);
    for (const sx of [-1, 1]) m.block(sx * 2.75, top + 4.55, 2.5, 0.25, 0.4, 0.2);
    altar(m, s, 3.6, 3.6);
    cypress(m, -3.85, -3.9, 4.2);
    cypress(m, 3.85, -3.9, 4.0);
    banner(m, s, -3.8, 3.9, PAD_Y, 5.4, 1.0, 0.7, 'flag', 1);
    return;
  }
  if (s.era === 3) {
    patch(m, -hw + 0.3, 2.0, hw - 0.3, hd - 0.1, COMMON.paving);
    // A Baroque church: a tile-roofed nave behind a two-storey travertine front (pilasters, a broken
    // pediment over the door, volutes down to the lower storey) and a lead dome on a drum behind.
    const cz = -1.6;
    hall(m, s, 0, cz, 4.4, 5.4, 5.2, { roof: 'tile', ridgeX: false, ov: 0.15, windows: false, door: false, wall: s.wall2 });
    sanctuary(m, s, cz - 0.53, wallTopOf(s, 5.2), 2.02);
    const fz = cz + 2.7;
    const y0 = PAD_Y + plinthOf(s);
    m.set(s.stone).box(-2.9, FOUNDATION, fz, 2.9, y0 + 4.2, fz + 0.5);
    m.set(s.trim).box(-3.0, y0 + 4.2, fz - 0.05, 3.0, y0 + 4.55, fz + 0.6);
    m.set(s.stone).box(-1.6, y0 + 4.55, fz, 1.6, y0 + 7.3, fz + 0.45);
    m.set(s.trim);
    for (const x of [-2.6, -1.4, 1.4, 2.6]) m.box(x - 0.17, y0, fz + 0.5, x + 0.17, y0 + 4.2, fz + 0.62);
    for (const x of [-1.35, 1.35]) m.box(x - 0.14, y0 + 4.55, fz + 0.45, x + 0.14, y0 + 7.3, fz + 0.56);
    // Volutes: quarter slopes from the upper storey out to the lower cornice.
    for (const sx of [-1, 1]) m.beam([sx * 1.7, y0 + 6.1, fz + 0.22], [sx * 2.75, y0 + 4.6, fz + 0.22], 0.36);
    // The pediment on top and the broken pediment over the door.
    m.set(s.trim).box(-1.75, y0 + 7.3, fz - 0.05, 1.75, y0 + 7.55, fz + 0.55);
    m.tri([-1.75, y0 + 7.55, fz + 0.55], [1.75, y0 + 7.55, fz + 0.55], [0, y0 + 8.45, fz + 0.55], [0, 0, 1]);
    m.box(-1.6, y0 + 7.55, fz, 1.6, y0 + 8.0, fz + 0.5);
    m.set(COMMON.gold).box(-0.05, y0 + 8.4, fz + 0.2, 0.05, y0 + 9.0, fz + 0.3);
    m.box(-0.2, y0 + 8.75, fz + 0.2, 0.2, y0 + 8.83, fz + 0.3);
    m.set(s.door).box(-0.6, y0, fz + 0.5, 0.6, y0 + 2.6, fz + 0.56);
    m.set(s.trim);
    for (const sx of [-1, 1]) m.slab([sx * 0.2, y0 + 3.3, fz + 0.6], [sx * 0.95, y0 + 2.75, fz + 0.6], [sx * 0.95, y0 + 2.75, fz + 0.75], [sx * 0.2, y0 + 3.3, fz + 0.75], 0.12, [0, 1, 0]);
    m.set(s.glass).box(-0.45, y0 + 5.2, fz + 0.45, 0.45, y0 + 6.5, fz + 0.5);
    steps(m, tone(s.stone, 1.04), -1.6, 1.6, fz + 0.5, fz + 1.3, PAD_Y, y0, 3);
    // The obelisk fountain on the piazza.
    m.set(s.stone).cyl(3.55, 3.6, PAD_Y - 0.1, PAD_Y + 0.45, 0.82, 0.82, 10);
    m.set(COMMON.water).cyl(3.55, 3.6, PAD_Y + 0.35, PAD_Y + 0.47, 0.7, 0.7, 10);
    obelisk(m, 3.55, 3.6, 0.28, 4.4, tone(COMMON.paving, 1.06));
    banner(m, s, -3.9, 3.9, PAD_Y, 5.6, 1.0, 0.7, 'flag', 1);
    return;
  }
  // Era 4: a square travertine church with a white dome on a drum and a pillared porch.
  patch(m, -hw + 0.3, 2.0, hw - 0.3, hd - 0.1, COMMON.paving);
  const cz = -1.25;
  const top = hall(m, s, 0, cz, 6.4, 5.8, 5.2, { roof: 'flat', ov: 0.1, windows: false, door: false });
  for (const f of [0, 1, 2, 3] as const) {
    onFace(m, 0, cz, 6.4, 5.8, f, () => {
      m.set(s.glass);
      for (const u of f === 0 ? [-2.2, 2.2] : [-1.6, 0, 1.6]) m.box(u - 0.18, PAD_Y + 1.6, -0.02, u + 0.18, PAD_Y + 4.6, 0.04);
    });
  }
  sanctuary(m, s, cz, top - 0.2, 2.2);
  const y0 = PAD_Y + plinthOf(s);
  m.set(s.door).box(-0.8, y0, cz + 2.88, 0.8, y0 + 3.2, cz + 2.96);
  m.set(s.trim);
  for (const x of [-2.6, -0.9, 0.9, 2.6]) m.block(x, PAD_Y, 2.7, 0.45, y0 - PAD_Y + 4.3, 0.45);
  m.box(-3.05, y0 + 4.3, cz + 2.8, 3.05, y0 + 4.75, 3.1);
  steps(m, tone(s.stone, 1.04), -2.0, 2.0, 3.1, 4.3, PAD_Y, y0, 3);
  banner(m, s, -3.9, 3.9, PAD_Y, 6.0, 1.2, 0.8, 'flag', 1);
}

// ---------------------------------------------------------------------------------------------
// Library: a tile-roofed hall with a porch (era 1), the two-storey columned front of the Library of
// Celsus (eras 2 and 3, a cupola in era 3), a rationalist hall behind a pillared portico (era 4).
// ---------------------------------------------------------------------------------------------

export function romeLibrary(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  if (s.era === 1) {
    const cz = -1.4;
    hall(m, s, 0, cz, 6.0, 4.2, 3.0, { ridgeX: false, doorW: 1.2 });
    const y0 = PAD_Y + plinthOf(s);
    for (const x of [-1.2, 1.2]) column(m, s, x, 1.55, y0, 2.6, 0.18, s.timber);
    m.set(s.timber).box(-1.5, y0 + 2.6, 0.7, 1.5, y0 + 2.85, 1.85);
    tileRoof(m, s, 0, 1.28, 3.0, 1.15, y0 + 2.85, 0.6, 0.2, false, s.wall);
    // Scroll chests in the yard and the store of scrolls under a shelter.
    crate(m, s, 2.8, PAD_Y, 2.6, 0.6, 0.2);
    crate(m, s, 3.4, PAD_Y, 2.2, 0.5, -0.3);
    amphora(m, -2.9, 2.4);
    banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 5.0, 1.0, 0.7, 'flag', 1);
    return;
  }
  if (s.era === 4) {
    patch(m, -2.0, 2.3, 2.0, hd - 0.1, COMMON.paving);
    const cz = -1.6;
    hall(m, s, 0, cz, 7.2, 4.8, 6.0, { roof: 'flat', ov: 0.1, doorW: 1.6 });
    const y0 = PAD_Y + plinthOf(s);
    m.set(s.trim);
    for (const x of [-3.3, -2.0, -0.7, 0.7, 2.0, 3.3]) m.block(x, PAD_Y, 1.8, 0.4, y0 - PAD_Y + 5.0, 0.4);
    m.box(-3.6, y0 + 5.0, cz + 2.35, 3.6, y0 + 5.4, 2.2);
    steps(m, tone(s.stone, 1.04), -1.8, 1.8, 2.2, 3.0, PAD_Y, y0, 3);
    // Minerva on her plinth.
    m.set(s.stone).block(3.4, PAD_Y - 0.2, 3.5, 0.8, 1.2, 0.8);
    m.set(s.trim).block(3.4, PAD_Y + 1.0, 3.5, 0.34, 1.6, 0.34);
    banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 6.0, 1.4, 0.9, 'flag', 1);
    return;
  }
  // The Library of Celsus: a hall behind a two-storey front of columns, steps up to it.
  const cz = -1.7;
  const top = hall(m, s, 0, cz, 7.0, 4.6, 5.2, { ridgeX: true, rise: 1.2, ov: 0.3, storeys: 2, door: false });
  const y0 = PAD_Y + 0.6;
  m.set(s.stone).box(-3.6, FOUNDATION, cz + 2.3, 3.6, y0, 2.2);
  steps(m, tone(s.stone, 1.05), -2.0, 2.0, 2.2, 3.4, PAD_Y, y0, 4);
  onFace(m, 0, cz, 7.0, 4.6, 0, () => {
    door(m, s, 0, y0, 2.4, 1.4);
    for (const u of [-1.9, 1.9]) door(m, s, u, y0, 1.9, 0.9);
  });
  for (const x of [-2.85, -0.95, 0.95, 2.85]) column(m, s, x, 1.7, y0, 2.7, 0.2, s.trim);
  m.set(s.trim).box(-3.4, y0 + 2.7, cz + 2.3, 3.4, y0 + 3.05, 2.05);
  for (const x of [-2.85, -0.95, 0.95, 2.85]) column(m, s, x, 1.6, y0 + 3.05, 2.0, 0.16, s.trim);
  m.set(s.trim).box(-3.4, y0 + 5.05, cz + 2.3, 3.4, y0 + 5.35, 1.95);
  // A small pediment over the middle bay.
  m.set(s.trim).tri([-1.4, y0 + 5.35, 1.95], [1.4, y0 + 5.35, 1.95], [0, y0 + 6.1, 1.95], [0, 0, 1]);
  m.set(s.roof);
  m.slab([-1.55, y0 + 5.3, 2.05], [-1.55, y0 + 5.3, cz + 2.3], [0, y0 + 6.15, cz + 2.3], [0, y0 + 6.15, 2.05], 0.08, [-1, 1, 0]);
  m.slab([1.55, y0 + 5.3, 2.05], [1.55, y0 + 5.3, cz + 2.3], [0, y0 + 6.15, cz + 2.3], [0, y0 + 6.15, 2.05], 0.08, [1, 1, 0]);
  if (s.era === 3) domeOnDrum(m, s, 0, cz, 1.1, top - 0.5, 0.6, COMMON.lead, 10);
  banner(m, s, -hw + 0.4, hd - 0.4, PAD_Y, 5.6, 1.2, 0.8, 'flag', 1);
}

// ---------------------------------------------------------------------------------------------
// House: a tufa hut with a tile roof (era 1), a domus with a Pompeian red dado and a walled garden
// (2), a two-storey ochre house with green shutters and a balcony (3), a palazzina with balconies (4).
// ---------------------------------------------------------------------------------------------

export function romeHouse(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  const bw = s.era === 4 ? 3.7 : 3.5;
  const bd = 2.5;
  const cz = -0.3;
  const h = s.era === 1 ? 1.9 : s.era === 2 ? 2.4 : s.era === 3 ? 4.0 : 4.6;
  const doorX = s.era === 2 ? 0 : -0.6;
  const top = hall(m, s, 0, cz, bw, bd, h, { roof: 'tile', ridgeX: true, ov: 0.3, rise: s.era === 1 ? 0.85 : 0.8, doorW: 0.8, doorX, windows: s.era >= 2, storeys: h > 3.5 ? 2 : 1 });
  hearth(m, s, 'tile', bw / 2 - 0.5, cz, wallTopOf(s, h), top);
  const front = cz + bd / 2;
  const fz = hd - 0.25;
  if (s.era <= 2) {
    const y0 = PAD_Y + plinthOf(s);
    m.push().move(0, y0, front);
    windowAt(m, s, 1.03, 1.12, 0.56, 0.59);
    if (s.era === 2) windowAt(m, s, -1.03, 1.12, 0.56, 0.59);
    m.set(s.stone).block(doorX, -plinthOf(s), 0.23, 1.16, plinthOf(s) * 0.55, 0.36);
    m.pop();
  }
  if (s.era === 1) {
    patch(m, doorX - 0.4, front, doorX + 0.4, hd - 0.05, COMMON.dirt);
    fence(m, s, [-hw + 0.25, front + 0.1, -hw + 0.25, fz, doorX - 0.5, fz], 'wattle', 0.7);
    fence(m, s, [doorX + 0.5, fz, hw - 0.25, fz, hw - 0.25, front + 0.1], 'wattle', 0.7);
    amphora(m, 1.3, front + 0.4);
    logPile(m, s, -hw + 0.55, cz - 0.2, 1.4, 2, Math.PI / 2, 0.12);
    // A blanket of the owner's wool drying over the fence.
    m.player(1).box(0.6, PAD_Y + 0.3, fz - 0.05, 1.5, PAD_Y + 0.78, fz + 0.05);
    return;
  }
  patch(m, doorX - 0.4, front, doorX + 0.4, hd - 0.05, COMMON.paving);
  if (s.era === 2) {
    // A walled garden in front with a cypress and amphorae.
    fence(m, s, [-hw + 0.25, front + 0.1, -hw + 0.25, fz, doorX - 0.55, fz], 'stone', 0.55);
    fence(m, s, [doorX + 0.55, fz, hw - 0.25, fz, hw - 0.25, front + 0.1], 'stone', 0.55);
    cypress(m, -1.6, front + 0.45, 2.6);
    amphora(m, 1.3, front + 0.4);
    amphora(m, 1.7, front + 0.5, 0.85);
    return;
  }
  // A balcony on the upper floor of the front: a slab on brackets and a rail.
  const by = wallTopOf(s, h * 0.5) + 0.05;
  const bx = 0.75;
  m.set(s.stone).box(bx - 0.75, by, front, bx + 0.75, by + 0.12, front + 0.5);
  m.set(s.era === 4 ? s.metal : COMMON.black);
  m.box(bx - 0.75, by + 0.12, front + 0.44, bx + 0.75, by + 0.85, front + 0.5);
  m.box(bx - 0.75, by + 0.85, front + 0.02, bx + 0.75, by + 0.92, front + 0.5);
  // A cloth of the owner's colour hung over the rail.
  m.player(1).box(bx - 0.4, by + 0.3, front + 0.5, bx + 0.4, by + 0.9, front + 0.54);
  if (s.era === 4) {
    m.set(s.stone).box(-1.55 - 0.6, by, front, -1.55 + 0.6, by + 0.12, front + 0.5);
    m.set(s.metal).box(-1.55 - 0.6, by + 0.12, front + 0.44, -1.55 + 0.6, by + 0.85, front + 0.5);
  }
  // A lemon tree in a terracotta pot by the door and a low garden wall.
  m.set(COMMON.amphora).cyl(1.5, hd - 0.5, PAD_Y, PAD_Y + 0.4, 0.22, 0.28, 8);
  yardTree(m, 1.5, hd - 0.5, 1.5, COMMON.leaf, s.timber);
  fence(m, s, [-hw + 0.25, fz, doorX - 0.5, fz], 'stone', 0.5);
  sack(m, -1.6, hd - 0.5, 0.3, COMMON.canvas);
}

// ---------------------------------------------------------------------------------------------
// Market: the macellum (tabernae behind a portico, a tholos in the middle of the square).
// ---------------------------------------------------------------------------------------------

/** A portico in front of the market's shop row (back wall face at zw, `h` high). */
export function marketPortico(m: Mesher, s: Style, zw: number, h: number): void {
  const zc = zw + 1.0;
  // The lean-to meets the shop wall under its eaves.
  const ch = Math.min(h - 0.6, 3.0);
  colonnade(m, s, -3.6, 3.6, zc, PAD_Y, ch, 5, 0.17, s.trim);
  leanTo(m, s, -3.95, 3.95, zc, PAD_Y + ch + 0.35, zw, PAD_Y + ch + 0.95);
}

// ---------------------------------------------------------------------------------------------
// University: an arched gateway with a pediment (a flat portal in era 4), a fountain and cypresses
// in the court, a colonnade along the back wing.
// ---------------------------------------------------------------------------------------------

export function romeUniversityCourt(m: Mesher, s: Style, gz: number, h: number, backFace: number): void {
  const gh = s.era === 4 ? 4.0 : 3.5;
  const gc = s.era === 1 ? s.wall : s.stone;
  const y = PAD_Y + gh + 0.6;
  m.set(gc);
  for (const sx of [-1, 1]) m.box(sx < 0 ? -1.95 : 1.2, PAD_Y - 0.3, gz - 0.45, sx < 0 ? -1.2 : 1.95, y, gz + 0.45);
  m.box(-1.2, PAD_Y + gh - 0.9, gz - 0.45, 1.2, y, gz + 0.45);
  m.body(-1.95, gz - 0.45, 1.95, gz + 0.45, y);
  if (s.era <= 3) {
    // Corbels at the top of the passage suggest the arch; a keystone, a pediment.
    m.set(tone(gc, 0.94));
    for (const sx of [-1, 1]) {
      m.box(sx * 1.2, PAD_Y + gh - 1.45, gz - 0.45, sx * 0.72, PAD_Y + gh - 0.9, gz + 0.45);
      m.box(sx * 0.72, PAD_Y + gh - 1.1, gz - 0.45, sx * 0.4, PAD_Y + gh - 0.9, gz + 0.45);
    }
    m.set(s.trim).box(-0.22, PAD_Y + gh - 1.05, gz + 0.4, 0.22, PAD_Y + gh - 0.55, gz + 0.5);
    m.box(-2.05, y - 0.2, gz - 0.5, 2.05, y, gz + 0.5);
    m.tri([-2.05, y, gz + 0.5], [2.05, y, gz + 0.5], [0, y + 0.85, gz + 0.5], [0, 0, 1]);
    m.tri([-2.05, y, gz - 0.5], [2.05, y, gz - 0.5], [0, y + 0.85, gz - 0.5], [0, 0, -1]);
    m.set(s.roof);
    m.slab([-2.2, y - 0.05, gz + 0.62], [-2.2, y - 0.05, gz - 0.62], [0, y + 0.92, gz - 0.62], [0, y + 0.92, gz + 0.62], 0.1, [-1, 1, 0]);
    m.slab([2.2, y - 0.05, gz + 0.62], [2.2, y - 0.05, gz - 0.62], [0, y + 0.92, gz - 0.62], [0, y + 0.92, gz + 0.62], 0.1, [1, 1, 0]);
    // The colonnade along the back wing.
    const ch = Math.min(h - 0.7, 2.8);
    colonnade(m, s, -1.65, 1.65, backFace + 0.6, PAD_Y, ch, 4, 0.15, s.trim);
    leanTo(m, s, -1.9, 1.9, backFace + 0.6, PAD_Y + ch + 0.35, backFace, PAD_Y + ch + 0.8);
  } else {
    m.set(s.trim).box(-2.05, y - 0.35, gz - 0.5, 2.05, y, gz + 0.5);
  }
  fountain(m, s, 0, 0.4, 0.85);
  cypress(m, -1.6, 2.7, 3.2);
  cypress(m, 1.6, 2.7, 3.0);
  banner(m, s, 2.0, gz - 0.6, PAD_Y, 4.8, 1.1, 0.7, 'flag', 1);
}

// ---------------------------------------------------------------------------------------------
// Barracks: the castra block. Contubernia doors along the barrack hall, an arched gate to the drill
// yard and the legion's eagle beside its vexillum.
// ---------------------------------------------------------------------------------------------

export function castra(m: Mesher, s: Style, hallZ: number, hallW: number, hallD: number, hd: number): void {
  const y0 = PAD_Y + plinthOf(s);
  if (s.era <= 2) {
    onFace(m, 0, hallZ, hallW, hallD, 0, () => {
      for (const u of [-4.0, -1.85, 1.85, 4.0]) door(m, s, u, y0, 1.8, 0.75);
    });
  }
  // The yard gate: two piers and a lintel with a tile cap (a timber gate in era 1).
  const gz = hd - 0.3;
  const pc = s.era === 1 ? s.timber : s.stone;
  m.set(pc);
  for (const sx of [-1, 1]) m.block(sx * 1.32, PAD_Y - 0.2, gz, 0.4, 2.9, 0.5);
  m.box(-1.55, PAD_Y + 2.4, gz - 0.25, 1.55, PAD_Y + 2.75, gz + 0.25);
  if (s.era >= 2) {
    m.set(s.roof).box(-1.65, PAD_Y + 2.75, gz - 0.32, 1.65, PAD_Y + 2.9, gz + 0.32);
    m.set(s.accent).box(-0.8, PAD_Y + 2.45, gz + 0.25, 0.8, PAD_Y + 2.7, gz + 0.29);
  }
  if (s.era <= 3) aquila(m, s, -0.6, hd - 1.3, 4.4);
}

// ---------------------------------------------------------------------------------------------
// Farm: a villa rustica touch, amphorae by the hut and an olive tree.
// ---------------------------------------------------------------------------------------------

export function villaTouch(m: Mesher, s: Style, hx: number, hz: number): void {
  amphora(m, hx + 1.85, hz + 1.35);
  amphora(m, hx + 2.2, hz + 0.95, 0.9);
  yardTree(m, -3.05, 3.2, 2.4, COMMON.olive, s.timber);
}
