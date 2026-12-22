// English wonders (GDD 5.9, docs/TECH.md 26.6): Stonehenge (the sarsen circle with its lintels, the
// trilithon horseshoe, bluestones, bank and ditch, the heel stone and the avenue), the Tower of London
// (the White Tower with its four cupola turrets inside a towered curtain wall), the Crystal Palace (a
// stepped glass hall with an arched transept, flags and fountains) and the Palace of Westminster with
// the Victoria Tower and the clock tower, the Great Wonder.

import type { Mesher } from './Mesher';
import { GLASS_PALE, gothicWindow, HONEY, IRON_WHITE, pinnacle, ringBand, ringBank, steps, trilithon } from './monuments';
import { banner, FOUNDATION, gableRoof, hall, pad, PAD_Y, patch } from './parts';
import { battlements, clockFace, standingStone, yardTree } from './forms';
import { cannon, lookFor, ringRect, rndFor, towerAt } from './fortParts';
import { COMMON, mix, tone, type Style } from './style';
import { lin, type RGB } from '../../world/palette';

const SARSEN = lin(0x9d988b);
const BLUESTONE = lin(0x6c7581);
const WHITE_STONE = lin(0xe8e3d6);

// ---------------------------------------------------------------------------------------------
// Stonehenge (18 x 18, era 1).
// ---------------------------------------------------------------------------------------------

export function stonehenge(m: Mesher, s: Style, w: number, d: number): void {
  const hd = d / 2;
  const cz = -0.4;
  // A round lawn out to the bank, open to the avenue at the front.
  const lawn = mix(s.ground, COMMON.lawn, 0.75);
  m.set(lawn).cyl(0, cz, FOUNDATION, PAD_Y, 8.5, 8.45, 36);
  m.box(-2.5, FOUNDATION, 6, 2.5, PAD_Y - 0.01, hd - 0.05);
  // Bank and ditch, open to the avenue at the front.
  ringBank(m, tone(COMMON.lawn, 0.92), 0, cz, 7.5, 8.45, PAD_Y, 0.5, 36, 0, 0.3);
  ringBand(m, mix(COMMON.lawn, COMMON.soilDark, 0.4), 0, cz, 6.9, 7.5, PAD_Y + 0.015, 36);
  m.set(tone(COMMON.lawn, 0.9));
  for (const sx of [-1, 1]) m.box(sx * 2.2 - 0.35, PAD_Y - 0.2, 7.4, sx * 2.2 + 0.35, PAD_Y + 0.35, hd - 0.1);
  standingStone(m, 1.0, 7.9, 0.95, 2.5, 0.8, 0.35, SARSEN);
  // The sarsen circle: uprights joined by a ring of lintels, two fallen.
  const n = 16;
  const r = 5.0;
  const at = (i: number): [number, number, number] => {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    return [Math.sin(a) * r, cz + Math.cos(a) * r, a];
  };
  const fallen = (i: number): boolean => i === 4 || i === 11;
  for (let i = 0; i < n; i++) {
    const [x, z, a] = at(i);
    if (fallen(i)) {
      m.set(tone(SARSEN, 0.94)).tbox(Math.sin(a + 0.15) * (r + 1.3), PAD_Y - 0.15, cz + Math.cos(a + 0.15) * (r + 1.3), 0.95, 0.55, 3.6, a + 0.5);
      continue;
    }
    m.push().move(x, 0, z).turn(a);
    m.set(tone(SARSEN, 0.95 + 0.05 * (i % 3))).frustum(0, 0, PAD_Y - 0.4, PAD_Y + 4.0, 1.0, 0.65, 0.86, 0.58);
    m.pop();
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (fallen(i) || fallen(j) || i === 7) continue;
    const [ax, az] = at(i);
    const [bx, bz] = at(j);
    const len = Math.hypot(bx - ax, bz - az);
    m.set(tone(SARSEN, 1.04)).tbox((ax + bx) / 2, PAD_Y + 3.98, (az + bz) / 2, 0.62, 0.42, len + 0.45, Math.atan2(bx - ax, bz - az));
  }
  {
    const [x, z, a] = at(7);
    m.set(tone(SARSEN, 0.9)).tbox(Math.sin(a) * (r + 1.0), PAD_Y - 0.1, cz + Math.cos(a) * (r + 1.0), 0.62, 0.42, 2.3, a + Math.PI / 2 + 0.3);
    void x;
    void z;
  }
  // The bluestone circle and horseshoe.
  for (let i = 0; i < 22; i++) {
    if (i % 7 === 3) continue;
    const a = ((i + 0.3) / 22) * Math.PI * 2;
    standingStone(m, Math.sin(a) * 4.0, cz + Math.cos(a) * 4.0, 0.42, 1.5 + 0.2 * (i % 3), 0.34, a, BLUESTONE);
  }
  for (let i = 0; i < 11; i++) {
    const a = Math.PI - 1.55 + (i / 10) * 3.1;
    standingStone(m, Math.sin(a) * 1.75, cz + Math.cos(a) * 1.75, 0.36, 1.7 + 0.15 * (i % 2), 0.3, a, tone(BLUESTONE, 1.06));
  }
  // The trilithon horseshoe, open to the avenue, the great trilithon at the back.
  const tri: [number, number][] = [
    [Math.PI, 6.4],
    [Math.PI - 0.82, 5.6],
    [Math.PI + 0.82, 5.6],
    [Math.PI - 1.62, 4.8],
    [Math.PI + 1.62, 4.8],
  ];
  for (const [a, h] of tri) trilithon(m, tone(SARSEN, 1.02), Math.sin(a) * 2.95, cz + Math.cos(a) * 2.95, a, 0.85, h, 0.32);
  m.set(tone(SARSEN, 0.85)).tbox(0, PAD_Y - 0.05, cz - 1.0, 2.1, 0.3, 0.7, 0.1);
  // Station stones and the owner's pennants by the avenue.
  for (const a of [0.8, 3.95]) standingStone(m, Math.sin(a) * 6.3, cz + Math.cos(a) * 6.3, 0.6, 1.4, 0.5, a, SARSEN);
  for (const sx of [-1, 1]) banner(m, s, sx * 3.0, 8.2, PAD_Y, 5.4, 1.1, 0.75, 'flag', sx > 0 ? -1 : 1);
}

// ---------------------------------------------------------------------------------------------
// Tower of London (20 x 20, era 2).
// ---------------------------------------------------------------------------------------------

/** A cupola turret on the White Tower: square (or round) from y0 to y1, a lead cupola and a vane. */
function cupolaTurret(m: Mesher, x: number, z: number, y0: number, y1: number, round: boolean): void {
  if (round) m.set(WHITE_STONE).cyl(x, z, y0, y1, 0.95, 0.95, 10, true);
  else m.set(WHITE_STONE).box(x - 0.75, y0, z - 0.75, x + 0.75, y1, z + 0.75);
  m.set(tone(WHITE_STONE, 0.9)).cyl(x, z, y1, y1 + 0.3, 0.9, 0.9, 8);
  m.set(COMMON.lead).dome(x, z, y1 + 0.3, 0.82, 1.2, 8, 3);
  m.set(COMMON.gold).cyl(x, z, y1 + 1.45, y1 + 2.1, 0.05, 0.03, 4);
  m.tbox(x + 0.18, y1 + 1.85, z, 0.36, 0.2, 0.03, 0.4);
}

export function towerOfLondon(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.lawn, 0.5));
  patch(m, -7.6, -7.6, 7.6, 7.6, tone(COMMON.lawn, 0.95));
  // The inner curtain with its towers and the gate.
  const l = lookFor(s);
  const rnd = rndFor(s, 41);
  const h = 8.3;
  ringRect(m, l, h, h, 1.3, 5.0, { tower: { S: 2.6, H: 7.0 }, gate: { W: 2.6, D: 2.8, H: 6.4 } }, rnd);
  towerAt(m, l, -h, 0, 2.4, 6.4, 0, 0, rnd);
  towerAt(m, l, h, 0, 2.4, 6.4, 0, 0, rnd);
  towerAt(m, l, 0, -h, 2.4, 6.4, 0, 0, rnd);
  // The White Tower: whitewashed walls with pilasters, battlements and four cupola turrets.
  const cz = -0.9;
  const top = PAD_Y + 12.0;
  m.set(tone(WHITE_STONE, 0.88)).box(-4.6, FOUNDATION, cz - 4.0, 4.6, PAD_Y + 0.6, cz + 4.0);
  m.set(WHITE_STONE).box(-4.4, PAD_Y + 0.6, cz - 3.8, 4.4, top, cz + 3.8);
  m.body(-4.4, cz - 3.8, 4.4, cz + 3.8, top);
  m.set(tone(WHITE_STONE, 0.94));
  for (const u of [-3.3, -1.1, 1.1, 3.3]) {
    m.box(u - 0.17, PAD_Y + 0.6, cz + 3.8, u + 0.17, top - 0.1, cz + 3.92);
    m.box(u - 0.17, PAD_Y + 0.6, cz - 3.92, u + 0.17, top - 0.1, cz - 3.8);
  }
  for (const u of [-2.0, 0, 2.0]) {
    m.box(4.4, PAD_Y + 0.6, cz + u - 0.17, 4.52, top - 0.1, cz + u + 0.17);
    m.box(-4.52, PAD_Y + 0.6, cz + u - 0.17, -4.4, top - 0.1, cz + u + 0.17);
  }
  m.set(COMMON.black);
  for (const y of [3.4, 6.4, 9.4]) {
    for (const u of [-2.2, 0, 2.2]) {
      m.box(u - 0.22, PAD_Y + y, cz + 3.79, u + 0.22, PAD_Y + y + 0.9, cz + 3.86);
      m.box(u - 0.22, PAD_Y + y, cz - 3.86, u + 0.22, PAD_Y + y + 0.9, cz - 3.79);
    }
    for (const u of [-1.0, 1.0]) {
      m.box(4.39, PAD_Y + y, cz + u - 0.22, 4.46, PAD_Y + y + 0.9, cz + u + 0.22);
      m.box(-4.46, PAD_Y + y, cz + u - 0.22, -4.39, PAD_Y + y + 0.9, cz + u + 0.22);
    }
  }
  battlements(m, WHITE_STONE, -4.4, cz - 3.8, 4.4, cz + 3.8, top, 0.45);
  m.set(COMMON.lead).box(-4.1, top - 0.2, cz - 3.5, 4.1, top + 0.05, cz + 3.5);
  cupolaTurret(m, -4.1, cz + 3.5, top - 0.4, top + 2.4, false);
  cupolaTurret(m, 4.1, cz + 3.5, top - 0.4, top + 2.4, false);
  cupolaTurret(m, -4.1, cz - 3.5, top - 0.4, top + 2.4, false);
  cupolaTurret(m, 4.1, cz - 3.5, PAD_Y + 0.6, top + 2.4, true);
  // The forebuilding and its stair on the front.
  m.set(tone(WHITE_STONE, 0.95)).box(1.8, FOUNDATION, cz + 3.8, 3.4, PAD_Y + 5.2, cz + 5.2);
  battlements(m, WHITE_STONE, 1.8, cz + 3.8, 3.4, cz + 5.2, PAD_Y + 5.2, 0.35);
  steps(m, s.wood, 0.4, 1.8, cz + 3.9, cz + 5.6, PAD_Y, PAD_Y + 2.2, 6);
  m.set(COMMON.black).box(2.2, PAD_Y + 2.2, cz + 5.18, 3.0, PAD_Y + 3.8, cz + 5.25);
  // The royal standard in the owner's colour.
  banner(m, s, -1.4, cz, top, 6.0, 2.8, 1.8, 'flag', 1);
  // The Queen's House and the chapel on the green, and two old guns by the gate.
  hall(m, s, -5.5, 5.3, 3.2, 2.2, 3.0, { roof: 'slate', doorW: 0.9 });
  hall(m, s, 5.6, 5.3, 3.2, 2.0, 2.8, { roof: 'slate', wall: s.stone, frame: false, doorW: 0.9 });
  m.set(s.stone).block(6.9, PAD_Y, 5.3, 0.9, 5.0, 0.9);
  m.set(COMMON.slate).cyl(6.9, 5.3, PAD_Y + 5.0, PAD_Y + 6.6, 0.64, 0, 4, false, false, Math.PI / 4);
  for (const sx of [-1, 1]) cannon(m, s, sx * 2.0, 6.6, PAD_Y, 0);
  yardTree(m, -6.2, -6.4, 3.6, COMMON.leafDark, s.timber);
}

// ---------------------------------------------------------------------------------------------
// Crystal Palace (24 x 14, era 3).
// ---------------------------------------------------------------------------------------------

/** A glass box with white iron mullions every `step` m and transoms. */
function glassBox(m: Mesher, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, step: number): void {
  m.set(GLASS_PALE).box(x0, y0, z0, x1, y1, z1);
  m.set(IRON_WHITE);
  const nx = Math.max(1, Math.round((x1 - x0) / step));
  for (let k = 0; k <= nx; k++) {
    const x = x0 + ((x1 - x0) * k) / nx;
    m.box(x - 0.05, y0, z1 - 0.01, x + 0.05, y1, z1 + 0.06);
    m.box(x - 0.05, y0, z0 - 0.06, x + 0.05, y1, z0 + 0.01);
  }
  const nz = Math.max(1, Math.round((z1 - z0) / step));
  for (let k = 0; k <= nz; k++) {
    const z = z0 + ((z1 - z0) * k) / nz;
    m.box(x1 - 0.01, y0, z - 0.05, x1 + 0.06, y1, z + 0.05);
    m.box(x0 - 0.06, y0, z - 0.05, x0 + 0.01, y1, z + 0.05);
  }
  for (const f of [0.5, 1]) {
    const y = y0 + (y1 - y0) * f;
    m.box(x0 - 0.07, y - 0.12, z0 - 0.07, x1 + 0.07, y, z0 + 0.02);
    m.box(x0 - 0.07, y - 0.12, z1 - 0.02, x1 + 0.07, y, z1 + 0.07);
    m.box(x0 - 0.07, y - 0.12, z0, x0 + 0.02, y, z1);
    m.box(x1 - 0.02, y - 0.12, z0, x1 + 0.07, y, z1);
  }
}

/** Ridge-and-furrow glazing over a flat roof strip: alternating bands along z. */
function furrows(m: Mesher, x0: number, x1: number, z0: number, z1: number, y: number): void {
  const n = Math.max(2, Math.round((z1 - z0) / 0.6));
  for (let k = 0; k < n; k++) {
    const za = z0 + ((z1 - z0) * k) / n;
    const zb = z0 + ((z1 - z0) * (k + 1)) / n;
    m.set(k % 2 === 0 ? GLASS_PALE : tone(GLASS_PALE, 0.86)).box(x0, y - 0.05, za, x1, y + (k % 2 === 0 ? 0.18 : 0.06), zb);
  }
}

export function crystalPalace(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.lawn, 0.8));
  patch(m, -11.6, 4.7, 11.6, d / 2 - 0.1, COMMON.paving);
  const X = 11.3;
  // Three stepped tiers of the nave.
  glassBox(m, -X, PAD_Y - 0.2, -4.2, X, PAD_Y + 4.0, 4.2, 1.2);
  m.body(-X, -4.2, X, 4.2, PAD_Y + 4.0);
  furrows(m, -X, X, -4.2, -2.9, PAD_Y + 4.0);
  furrows(m, -X, X, 2.9, 4.2, PAD_Y + 4.0);
  glassBox(m, -X, PAD_Y + 4.0, -2.9, X, PAD_Y + 7.0, 2.9, 1.2);
  furrows(m, -X, X, -2.9, -1.5, PAD_Y + 7.0);
  furrows(m, -X, X, 1.5, 2.9, PAD_Y + 7.0);
  glassBox(m, -X, PAD_Y + 7.0, -1.5, X, PAD_Y + 9.0, 1.5, 1.2);
  gableRoof(m, 0, 0, 2 * X, 3.0, PAD_Y + 9.0, 1.0, 0.15, true, GLASS_PALE, IRON_WHITE, GLASS_PALE, 0.06, 30, 'metal');
  // The arched transept across the middle.
  const R = 2.7;
  const Z = 4.9;
  const vy = PAD_Y + 9.0;
  glassBox(m, -R, PAD_Y - 0.2, -Z, R, vy, Z, 1.0);
  const segs = 8;
  for (let k = 0; k < segs; k++) {
    const t0 = (k / segs) * Math.PI;
    const t1 = ((k + 1) / segs) * Math.PI;
    const ax = Math.cos(t0) * R;
    const ay = vy + Math.sin(t0) * R;
    const bx = Math.cos(t1) * R;
    const by = vy + Math.sin(t1) * R;
    const mid = (t0 + t1) / 2;
    m.set(k % 2 === 0 ? GLASS_PALE : tone(GLASS_PALE, 0.92)).quad([ax, ay, -Z], [bx, by, -Z], [bx, by, Z], [ax, ay, Z], [Math.cos(mid), Math.sin(mid), 0]);
    m.set(IRON_WHITE).beam([ax, ay + 0.04, -Z], [ax, ay + 0.04, Z], 0.09);
    for (const ez of [-Z, Z]) {
      // The arched end: a glazed fan with radial bars.
      m.set(tone(GLASS_PALE, 1.05)).tri([0, vy, ez], [ax, ay, ez], [bx, by, ez], [0, 0, ez]);
      m.set(IRON_WHITE).beam([0, vy, ez + Math.sign(ez) * 0.04], [ax, ay, ez + Math.sign(ez) * 0.04], 0.07);
    }
  }
  m.set(IRON_WHITE);
  for (let k = 0; k <= 8; k++) {
    const z = -Z + (2 * Z * k) / 8;
    for (let j = 0; j < segs; j++) {
      const t0 = (j / segs) * Math.PI;
      const t1 = ((j + 1) / segs) * Math.PI;
      m.beam([Math.cos(t0) * (R + 0.04), vy + Math.sin(t0) * (R + 0.04), z], [Math.cos(t1) * (R + 0.04), vy + Math.sin(t1) * (R + 0.04), z], 0.08);
    }
  }
  m.set(COMMON.black).box(-1.0, PAD_Y, Z - 0.02, 1.0, PAD_Y + 2.8, Z + 0.08);
  // Flags in the owner's colour along the ridge and on the transept.
  for (const x of [-10.2, -7.4, -4.6, 4.6, 7.4, 10.2]) banner(m, s, x, 0, PAD_Y + 10.0, 1.8, 0.8, 0.5, 'pennant', x > 0 ? -1 : 1);
  for (const z of [-Z + 0.3, Z - 0.3]) banner(m, s, 0, z, vy + R - 0.05, 2.4, 1.5, 0.95, 'flag', 1);
  // Fountains on the terrace.
  for (const sx of [-1, 1]) {
    const fx = sx * 6.6;
    const fz = 5.8;
    m.set(s.stone).cyl(fx, fz, PAD_Y - 0.2, PAD_Y + 0.45, 0.95, 0.95, 10, false);
    m.set(COMMON.water).cyl(fx, fz, PAD_Y + 0.3, PAD_Y + 0.4, 0.82, 0.82, 10);
    m.set(s.stone).cyl(fx, fz, PAD_Y + 0.4, PAD_Y + 1.2, 0.14, 0.14, 6);
    m.set(lin(0xdcecf0)).cyl(fx, fz, PAD_Y + 1.2, PAD_Y + 2.6, 0.09, 0.03, 6);
    m.set(lin(0xbcd8e0)).cyl(fx, fz, PAD_Y + 1.5, PAD_Y + 2.3, 0.55, 0.05, 8, false);
  }
}

// ---------------------------------------------------------------------------------------------
// Palace of Westminster (26 x 16, the Great Wonder).
// ---------------------------------------------------------------------------------------------

/** Gothic window rows on the face plane z = fz (facing +z when `out` is 1, -z when -1). */
function windowRow(m: Mesher, s: Style, trim: RGB, x0: number, x1: number, fz: number, out: 1 | -1, bays: number, ys: readonly number[]): void {
  m.push().move(0, 0, fz).turn(out > 0 ? 0 : Math.PI);
  const step = (x1 - x0) / bays;
  for (let k = 0; k < bays; k++) {
    const u = (x0 + (k + 0.5) * step) * out;
    for (const y of ys) gothicWindow(m, s.glass, trim, u, y, 0.5, 1.5);
  }
  m.pop();
}

export function westminster(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.4, 3.6, hw - 0.4, hd - 0.1, COMMON.paving);
  const stone = HONEY;
  const trim = tone(HONEY, 0.86);
  // The long river front with buttresses, pinnacles and two rows of Gothic windows.
  const x0 = -9.3;
  const x1 = 8.4;
  const z0 = -4.4;
  const z1 = 2.8;
  const top = PAD_Y + 7.0;
  m.set(tone(stone, 0.9)).box(x0 - 0.15, FOUNDATION, z0 - 0.15, x1 + 0.15, PAD_Y + 0.5, z1 + 0.15);
  m.set(stone).box(x0, PAD_Y + 0.5, z0, x1, top, z1);
  m.body(x0, z0, x1, z1, top);
  const bays = 11;
  const step = (x1 - x0) / bays;
  for (let k = 0; k <= bays; k++) {
    const x = x0 + k * step;
    m.set(trim).box(x - 0.16, PAD_Y + 0.5, z1, x + 0.16, top + 0.3, z1 + 0.22);
    pinnacle(m, trim, x, z1 + 0.11, top + 0.3, 1.5, 0.16);
    m.set(trim).box(x - 0.16, PAD_Y + 0.5, z0 - 0.22, x + 0.16, top + 0.3, z0);
  }
  windowRow(m, s, trim, x0, x1, z1, 1, bays, [PAD_Y + 1.4, PAD_Y + 4.3]);
  windowRow(m, s, trim, x0, x1, z0, -1, bays, [PAD_Y + 4.3]);
  m.set(trim);
  m.box(x0, top, z1 - 0.12, x1, top + 0.35, z1 + 0.06);
  m.box(x0, top, z0 - 0.06, x1, top + 0.35, z0 + 0.12);
  gableRoof(m, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, top, 2.6, 0.15, true, COMMON.slate, COMMON.slateEdge, stone, 0.12, 6, 'slate');
  // Iron cresting along the ridge.
  m.set(COMMON.black).box(x0 + 0.2, top + 2.7, -0.83, x1 - 0.2, top + 2.95, -0.77);
  for (let k = 0; k < 18; k++) m.block(x0 + 0.6 + k * ((x1 - x0 - 1.2) / 17), top + 2.9, -0.8, 0.05, 0.35, 0.05);
  // St Stephen's porch in the middle of the front.
  m.set(stone).box(-1.3, PAD_Y, z1, 1.3, PAD_Y + 5.6, z1 + 1.1);
  m.set(COMMON.black).box(-0.7, PAD_Y, z1 + 1.08, 0.7, PAD_Y + 2.8, z1 + 1.14);
  m.tri([-0.7, PAD_Y + 2.8, z1 + 1.14], [0.7, PAD_Y + 2.8, z1 + 1.14], [0, PAD_Y + 3.8, z1 + 1.14], [0, 0, 1]);
  for (const sx of [-1, 1]) pinnacle(m, trim, sx * 1.2, z1 + 1.0, PAD_Y + 5.6, 2.0, 0.2);
  // The wing to the clock tower.
  m.set(stone).box(x1, PAD_Y, 0.2, 10.0, PAD_Y + 6.0, 2.8);
  m.set(COMMON.lead).box(x1, PAD_Y + 6.0, 0.25, 10.0, PAD_Y + 6.2, 2.75);
  // The central tower: an octagonal lantern and spire over the ridge.
  const cx = -0.45;
  const ccz = -0.8;
  m.set(stone).cyl(cx, ccz, top + 1.2, top + 5.0, 1.25, 1.2, 8, false, false, Math.PI / 8);
  m.set(s.glass);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i / 8) * Math.PI * 2 + Math.PI / 8;
    m.tbox(cx + Math.sin(a) * 1.17, top + 2.4, ccz + Math.cos(a) * 1.17, 0.36, 1.6, 0.1, a);
  }
  m.set(COMMON.slate).cyl(cx, ccz, top + 5.0, top + 8.8, 1.3, 0.05, 8, false, false, Math.PI / 8);
  m.set(COMMON.gold).cyl(cx, ccz, top + 8.6, top + 9.3, 0.08, 0, 4);
  // The Victoria Tower, flying the owner's great flag.
  const vx = -10.9;
  const vz = -0.8;
  const vh = PAD_Y + 20.0;
  m.set(tone(stone, 0.9)).box(vx - 1.85, FOUNDATION, vz - 1.85, vx + 1.85, PAD_Y + 0.6, vz + 1.85);
  m.set(stone).box(vx - 1.7, PAD_Y + 0.6, vz - 1.7, vx + 1.7, vh, vz + 1.7);
  m.body(vx - 1.7, vz - 1.7, vx + 1.7, vz + 1.7, vh);
  m.set(trim);
  for (const u of [-0.6, 0.6]) {
    m.box(vx + u - 0.08, PAD_Y + 3.0, vz + 1.7, vx + u + 0.08, vh - 1.0, vz + 1.78);
    m.box(vx + u - 0.08, PAD_Y + 3.0, vz - 1.78, vx + u + 0.08, vh - 1.0, vz - 1.7);
    m.box(vx + 1.7, PAD_Y + 3.0, vz + u - 0.08, vx + 1.78, vh - 1.0, vz + u + 0.08);
    m.box(vx - 1.78, PAD_Y + 3.0, vz + u - 0.08, vx - 1.7, vh - 1.0, vz + u + 0.08);
  }
  m.set(COMMON.black).box(vx - 0.8, PAD_Y + 0.6, vz + 1.68, vx + 0.8, PAD_Y + 4.0, vz + 1.76);
  m.tri([vx - 0.8, PAD_Y + 4.0, vz + 1.76], [vx + 0.8, PAD_Y + 4.0, vz + 1.76], [vx, PAD_Y + 5.2, vz + 1.76], [0, 0, 1]);
  m.push().move(vx, 0, vz + 1.7);
  for (const u of [-0.95, 0.95]) gothicWindow(m, s.glass, trim, u, PAD_Y + 12.0, 0.42, 3.6);
  m.pop();
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const tx = vx + sx * 1.55;
      const tz = vz + sz * 1.55;
      m.set(trim).cyl(tx, tz, PAD_Y + 0.6, vh + 1.2, 0.42, 0.4, 8);
      m.set(tone(trim, 0.95)).cyl(tx, tz, vh + 1.2, vh + 2.6, 0.44, 0, 8, false);
    }
  }
  m.set(trim).box(vx - 1.75, vh, vz - 1.75, vx + 1.75, vh + 0.45, vz + 1.75);
  banner(m, s, vx, vz, vh + 0.45, 4.4, 2.6, 1.6, 'flag', 1);
  // The clock tower: shaft, four clock faces, the belfry and the gilded spire.
  const ex = 11.0;
  const ez = 1.4;
  m.set(tone(stone, 0.9)).box(ex - 1.35, FOUNDATION, ez - 1.35, ex + 1.35, PAD_Y + 0.5, ez + 1.35);
  m.set(stone).box(ex - 1.2, PAD_Y + 0.5, ez - 1.2, ex + 1.2, PAD_Y + 14.0, ez + 1.2);
  m.body(ex - 1.2, ez - 1.2, ex + 1.2, ez + 1.2, PAD_Y + 14.0);
  m.set(trim);
  for (const u of [-0.5, 0.5]) {
    m.box(ex + u - 0.07, PAD_Y + 1.0, ez + 1.2, ex + u + 0.07, PAD_Y + 13.6, ez + 1.27);
    m.box(ex + 1.2, PAD_Y + 1.0, ez + u - 0.07, ex + 1.27, PAD_Y + 13.6, ez + u + 0.07);
    m.box(ex - 1.27, PAD_Y + 1.0, ez + u - 0.07, ex - 1.2, PAD_Y + 13.6, ez + u + 0.07);
  }
  m.set(stone).box(ex - 1.4, PAD_Y + 14.0, ez - 1.4, ex + 1.4, PAD_Y + 16.8, ez + 1.4);
  m.set(COMMON.gold).box(ex - 1.45, PAD_Y + 16.6, ez - 1.45, ex + 1.45, PAD_Y + 16.8, ez + 1.45);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    m.push().move(ex + Math.sin(a) * 1.4, 0, ez + Math.cos(a) * 1.4).turn(a);
    clockFace(m, 0, PAD_Y + 15.4, 0.95);
    m.pop();
  }
  m.set(COMMON.black).box(ex - 1.0, PAD_Y + 16.8, ez - 1.0, ex + 1.0, PAD_Y + 18.4, ez + 1.0);
  m.set(stone);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(ex + sx * 1.1, PAD_Y + 16.8, ez + sz * 1.1, 0.42, 1.8, 0.42);
  m.box(ex - 1.35, PAD_Y + 18.6, ez - 1.35, ex + 1.35, PAD_Y + 18.9, ez + 1.35);
  m.set(COMMON.slate).cyl(ex, ez, PAD_Y + 18.9, PAD_Y + 22.6, 1.35 * Math.SQRT2, 0.3, 4, false, false, Math.PI / 4);
  m.set(COMMON.gold).cyl(ex, ez, PAD_Y + 20.4, PAD_Y + 20.6, 0.85 * Math.SQRT2, 0.8 * Math.SQRT2, 4, false, false, Math.PI / 4);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pinnacle(m, trim, ex + sx * 1.15, ez + sz * 1.15, PAD_Y + 18.9, 1.7, 0.15);
  m.set(COMMON.gold).cyl(ex, ez, PAD_Y + 22.6, PAD_Y + 23.4, 0.35, 0.25, 6);
  m.cyl(ex, ez, PAD_Y + 23.4, PAD_Y + 24.6, 0.22, 0, 6, false);
  // Railings along the front.
  m.set(COMMON.black);
  m.box(-hw + 0.4, PAD_Y, hd - 0.38, -1.3, PAD_Y + 0.9, hd - 0.3);
  m.box(1.3, PAD_Y, hd - 0.38, hw - 0.4, PAD_Y + 0.9, hd - 0.3);
  for (const sx of [-1, 1]) m.set(stone).block(sx * 1.3, PAD_Y, hd - 0.34, 0.4, 1.6, 0.4);
}
