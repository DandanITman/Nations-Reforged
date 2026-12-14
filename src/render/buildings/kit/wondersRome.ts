// Roman wonders (GDD 5.9, docs/TECH.md 26.6): the Pantheon (the rotunda with its lead dome, the
// pedimented granite porch and the obelisk fountain on the piazza), the Theodosian Walls (moat,
// breastwork, outer and inner walls with their towers and the Golden Gate, the city behind), St.
// Peter's Basilica (the facade with its statues, Michelangelo's ribbed dome and Bernini's colonnades
// round the piazza and its obelisk) and the Colosseum, the Great Wonder (four storeys of arcades round
// the cavea and the arena, the owner's velarium over the back half).

import type { Mesher } from './Mesher';
import { SAND, steps } from './monuments';
import { banner, FOUNDATION, hall, pad, PAD_Y, patch, tileRoof } from './parts';
import { battlements, clockFace, column, domeOnDrum, obelisk } from './forms';
import { lookFor, rndFor, towerAt, wallRun, water } from './fortParts';
import { cypress, pedimentPorch } from './rome';
import { COMMON, tone, type Style } from './style';
import { lin } from '../../world/palette';

const TRAVERTINE = lin(0xdcd2b8);
const MARBLE = lin(0xece6d6);
const GRANITE = lin(0x9b9189);
const LEAD_BLUE = lin(0x7d8a93);
const SHADOW = lin(0x2e2a26);

// ---------------------------------------------------------------------------------------------
// Pantheon (16 x 18, era 2).
// ---------------------------------------------------------------------------------------------

export function pantheon(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.3, 2.4, hw - 0.3, hd - 0.1, COMMON.paving);
  // The rotunda: a brick drum faced in stucco, two cornices, stepped rings and the lead dome with
  // its oculus.
  const rz = -3.4;
  const R = 5.2;
  const n = 20;
  m.set(tone(s.stone, 0.92)).cyl(0, rz, FOUNDATION, PAD_Y + 0.6, R + 0.15, R + 0.15, n);
  m.set(s.stone).cyl(0, rz, PAD_Y + 0.6, PAD_Y + 7.0, R, R, n, false);
  m.body(-R * 0.85, rz - R * 0.85, R * 0.85, rz + R * 0.85, PAD_Y + 7.0);
  m.set(s.trim);
  m.cyl(0, rz, PAD_Y + 3.5, PAD_Y + 3.75, R + 0.1, R + 0.1, n, false);
  m.cyl(0, rz, PAD_Y + 7.0, PAD_Y + 7.35, R + 0.15, R + 0.15, n);
  m.set(tone(s.stone, 0.95)).cyl(0, rz, PAD_Y + 7.35, PAD_Y + 7.9, R - 0.15, R - 0.15, n);
  m.cyl(0, rz, PAD_Y + 7.9, PAD_Y + 8.35, R - 0.5, R - 0.5, n);
  m.set(COMMON.lead).dome(0, rz, PAD_Y + 8.35, R - 0.6, 3.5, n, 4);
  m.set(SHADOW).cyl(0, rz, PAD_Y + 11.55, PAD_Y + 11.9, 0.95, 0.95, 10);
  // Niches round the sides and back of the drum.
  m.set(tone(s.stone, 0.62));
  for (let i = 0; i < 10; i++) {
    const a = 1.0 + (i / 9) * (Math.PI * 2 - 2.0);
    for (const y of [PAD_Y + 1.3, PAD_Y + 4.4]) m.tbox(Math.sin(a) * (R - 0.02), y, rz + Math.cos(a) * (R - 0.02), 0.8, 1.6, 0.14, a);
  }
  // The block between the drum and the porch, with its own pediment, and the bronze doors.
  const zf = 2.6;
  m.set(s.stone).box(-3.4, FOUNDATION, rz + R - 1.2, 3.4, PAD_Y + 8.6, zf);
  m.body(-3.4, rz + R - 1.2, 3.4, zf, PAD_Y + 8.6);
  tileRoof(m, s, 0, (rz + R - 1.2 + zf) / 2, 6.8, zf - (rz + R - 1.2), PAD_Y + 8.6, 1.1, 0.1, false, s.trim);
  m.set(tone(COMMON.olive, 0.85)).box(-1.0, PAD_Y + 0.6, zf, 1.0, PAD_Y + 4.6, zf + 0.06);
  // The porch: eight granite columns on the front, two more rows behind, the inscribed frieze.
  m.set(tone(s.stone, 0.92)).box(-4.6, FOUNDATION, zf, 4.6, PAD_Y + 0.6, 7.0);
  for (const z of [5.0, 3.6]) for (const x of [-4.0, -1.35, 1.35, 4.0]) column(m, s, x, z, PAD_Y + 0.6, 6.0, 0.32, GRANITE);
  pedimentPorch(m, s, -4.0, 4.0, 6.5, zf, PAD_Y + 0.6, 6.0, 8, 0.32, 1.9, GRANITE);
  m.set(tone(s.stone, 0.95)).box(-4.5, PAD_Y + 6.6, zf, 4.5, PAD_Y + 7.0, 6.95);
  m.set(tone(s.stone, 0.7)).box(-2.4, PAD_Y + 6.68, 6.95, 2.4, PAD_Y + 6.9, 6.99);
  steps(m, tone(s.stone, 1.04), -3.6, 3.6, 7.0, 7.9, PAD_Y, PAD_Y + 0.6, 4);
  // The obelisk fountain on the piazza, cypresses behind, the owner's vexilla on the square.
  m.set(s.stone).cyl(4.9, 8.0, PAD_Y - 0.1, PAD_Y + 0.5, 0.75, 0.75, 10);
  m.set(COMMON.water).cyl(4.9, 8.0, PAD_Y + 0.4, PAD_Y + 0.52, 0.63, 0.63, 10);
  obelisk(m, 4.9, 8.0, 0.26, 5.0, tone(COMMON.paving, 1.06));
  for (const sx of [-1, 1]) cypress(m, sx * 6.9, -7.9, 5.2);
  banner(m, s, -6.4, 7.8, PAD_Y, 7.0, 1.3, 1.1, 'flag', 1);
  banner(m, s, 6.6, 3.0, PAD_Y, 7.0, 1.3, 1.1, 'flag', -1);
}

// ---------------------------------------------------------------------------------------------
// Theodosian Walls (24 x 14, era 2).
// ---------------------------------------------------------------------------------------------

export function theodosianWalls(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  const l = lookFor(s);
  const rnd = rndFor(s, 53);
  const X = hw - 0.5;
  // The moat with its bridge, the breastwork behind it.
  water(m, -X, 4.85, X, 6.6);
  m.set(tone(s.stone, 0.9)).box(-1.1, PAD_Y - 0.4, 4.7, 1.1, PAD_Y + 0.12, 6.8);
  m.set(l.face);
  for (const sx of [-1, 1]) {
    const x0 = sx < 0 ? -X : 1.2;
    const x1 = sx < 0 ? -1.2 : X;
    m.box(x0, FOUNDATION, 3.9, x1, PAD_Y + 1.5, 4.5);
    battlements(m, l.cap, x0, 3.9, x1, 4.5, PAD_Y + 1.5, 0.32);
  }
  patch(m, -X, -1.6, X, 3.9, tone(COMMON.lawn, 0.9));
  patch(m, -1.1, -1.6, 1.1, hd - 0.1, COMMON.dirt);
  // The outer wall with its small towers and gate.
  const zo = 2.0;
  wallRun(m, l, -X, zo, -1.5, zo, 1.2, 4.4, 0, -100, rnd);
  wallRun(m, l, 1.5, zo, X, zo, 1.2, 4.4, 0, -100, rnd);
  for (const x of [-10.5, -5.6, 5.6, 10.5]) towerAt(m, l, x, zo, 2.2, 6.4, 0, -100, rnd);
  m.set(l.face).box(-1.5, FOUNDATION, zo - 0.7, 1.5, PAD_Y + 5.0, zo + 0.7);
  battlements(m, l.cap, -1.5, zo - 0.7, 1.5, zo + 0.7, PAD_Y + 5.0, 0.4);
  m.set(COMMON.brick).box(-1.52, PAD_Y + 2.7, zo + 0.7, 1.52, PAD_Y + 3.0, zo + 0.72);
  m.set(SHADOW);
  m.box(-0.8, PAD_Y, zo + 0.7, 0.8, PAD_Y + 2.3, zo + 0.73);
  m.box(-0.5, PAD_Y + 2.3, zo + 0.7, 0.5, PAD_Y + 2.6, zo + 0.73);
  // The inner wall: taller, with great square towers.
  const zi = -2.6;
  wallRun(m, l, -X, zi, -5.0, zi, 1.8, 7.0, 0, -100, rnd);
  wallRun(m, l, 5.0, zi, X, zi, 1.8, 7.0, 0, -100, rnd);
  for (const x of [-8.6, 8.6]) towerAt(m, l, x, zi, 3.0, 10.0, 0, -100, rnd);
  // The Golden Gate: a white marble triple arch between two marble towers, gilded doors in the
  // middle, a gilded statue group on top.
  for (const sx of [-1, 1]) {
    const x = sx * 3.3;
    m.set(MARBLE).box(x - 1.7, FOUNDATION, zi - 1.7, x + 1.7, PAD_Y + 10.4, zi + 1.7);
    m.body(x - 1.7, zi - 1.7, x + 1.7, zi + 1.7, PAD_Y + 10.4);
    m.set(tone(MARBLE, 0.94)).box(x - 1.82, PAD_Y + 10.0, zi - 1.82, x + 1.82, PAD_Y + 10.4, zi + 1.82);
    battlements(m, MARBLE, x - 1.8, zi - 1.8, x + 1.8, zi + 1.8, PAD_Y + 10.4, 0.45);
    m.set(SHADOW);
    m.box(x - 0.55, PAD_Y, zi + 1.7, x + 0.55, PAD_Y + 2.8, zi + 1.73);
    m.box(x - 0.35, PAD_Y + 2.8, zi + 1.7, x + 0.35, PAD_Y + 3.15, zi + 1.73);
    for (const u of [-0.75, 0.75]) {
      m.box(x + u - 0.24, PAD_Y + 7.0, zi + 1.7, x + u + 0.24, PAD_Y + 8.0, zi + 1.73);
      m.box(x + u - 0.14, PAD_Y + 8.0, zi + 1.7, x + u + 0.14, PAD_Y + 8.18, zi + 1.73);
    }
    banner(m, s, x, zi, PAD_Y + 10.4, 3.0, 1.1, 0.8, 'flag', sx > 0 ? -1 : 1);
  }
  m.set(MARBLE).box(-1.6, FOUNDATION, zi - 1.4, 1.6, PAD_Y + 8.0, zi + 1.3);
  m.set(tone(MARBLE, 0.94)).box(-1.7, PAD_Y + 5.6, zi + 1.3, 1.7, PAD_Y + 5.95, zi + 1.4);
  battlements(m, MARBLE, -1.6, zi - 1.4, 1.6, zi + 1.3, PAD_Y + 8.0, 0.4);
  m.set(COMMON.gold);
  m.box(-1.0, PAD_Y, zi + 1.3, 1.0, PAD_Y + 4.2, zi + 1.35);
  m.box(-0.7, PAD_Y + 4.2, zi + 1.3, 0.7, PAD_Y + 4.7, zi + 1.35);
  m.box(-0.4, PAD_Y + 4.7, zi + 1.3, 0.4, PAD_Y + 4.95, zi + 1.35);
  m.block(0, PAD_Y + 8.0, zi, 1.3, 0.7, 0.7);
  m.block(0, PAD_Y + 8.7, zi, 0.4, 0.6, 0.4);
  // The city behind the walls: tile-roofed houses, a domed church and cypresses.
  for (const [x, z, bw, h] of [
    [-9.6, -5.4, 3.2, 2.6],
    [-5.6, -5.5, 2.8, 3.2],
    [4.3, -5.4, 2.6, 2.8],
  ] as const) {
    hall(m, s, x, z, bw, 1.9, h, { roof: 'tile', ridgeX: true, doorW: 0.7, windows: true });
  }
  m.set(s.stone).box(7.6, FOUNDATION, -6.6, 10.6, PAD_Y + 3.2, -4.6);
  domeOnDrum(m, s, 9.1, -5.6, 0.95, PAD_Y + 3.2, 0.8, COMMON.lead, 10);
  cypress(m, -1.6, -5.4, 3.6);
  cypress(m, 1.7, -6.2, 3.2);
}

// ---------------------------------------------------------------------------------------------
// St. Peter's Basilica (22 x 22, era 3).
// ---------------------------------------------------------------------------------------------

/** Bernini's colonnade arm on side sx of the piazza centred at (0, cz): four rows of columns in plan. */
function berniniArm(m: Mesher, s: Style, sx: number, cz: number): void {
  const R0 = 6.2;
  const R1 = 7.2;
  const n = 13;
  const span = 0.8;
  const h = 3.3;
  const pt = (t: number, r: number): [number, number] => [sx * r * Math.cos(t), cz + r * Math.sin(t)];
  for (let i = 0; i < n; i++) {
    const t = -span + (2 * span * i) / (n - 1);
    for (const r of [R0, R1]) {
      const [x, z] = pt(t, r);
      column(m, s, x, z, PAD_Y, h, 0.17, TRAVERTINE);
    }
  }
  // The entablature and roof over each bay, statues on the outer edge.
  for (let i = 0; i < n - 1; i++) {
    const ta = -span + (2 * span * i) / (n - 1);
    const tb = -span + (2 * span * (i + 1)) / (n - 1);
    const [ax, az] = pt(ta, (R0 + R1) / 2);
    const [bx, bz] = pt(tb, (R0 + R1) / 2);
    const len = Math.hypot(bx - ax, bz - az) * (R1 + 0.4) / ((R0 + R1) / 2) + 0.06;
    const rot = Math.atan2(-(bz - az), bx - ax);
    m.set(tone(TRAVERTINE, 0.97)).tbox((ax + bx) / 2, PAD_Y + h, (az + bz) / 2, len, 0.55, R1 - R0 + 0.7, rot);
    if (i % 2 === 0) {
      const [sxp, szp] = pt(ta, R1);
      m.set(TRAVERTINE).block(sxp, PAD_Y + h + 0.55, szp, 0.2, 0.6, 0.2);
    }
  }
}

export function stPeters(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.3, -1.6, hw - 0.3, hd - 0.1, COMMON.paving);
  // The piazza: an oval band, the obelisk and two fountains, the colonnades round it.
  const pz = 5.2;
  m.set(tone(COMMON.paving, 0.86));
  for (let i = 0; i < 24; i++) {
    const a0 = (i / 24) * Math.PI * 2;
    const a1 = ((i + 1) / 24) * Math.PI * 2;
    const P = (a: number, k: number): [number, number, number] => [Math.sin(a) * 4.9 * k, PAD_Y + 0.05, pz + Math.cos(a) * 3.9 * k];
    m.quad(P(a0, 1), P(a1, 1), P(a1, 0.9), P(a0, 0.9), [0, 1, 0]);
  }
  obelisk(m, 0, pz, 0.3, 6.4, tone(COMMON.paving, 1.04));
  for (const sx of [-1, 1]) {
    m.set(TRAVERTINE).cyl(sx * 3.1, pz, PAD_Y - 0.1, PAD_Y + 0.45, 0.7, 0.7, 10);
    m.set(COMMON.water).cyl(sx * 3.1, pz, PAD_Y + 0.35, PAD_Y + 0.47, 0.58, 0.58, 10);
    m.set(TRAVERTINE).cyl(sx * 3.1, pz, PAD_Y + 0.4, PAD_Y + 1.3, 0.12, 0.2, 6);
    m.cyl(sx * 3.1, pz, PAD_Y + 1.3, PAD_Y + 1.45, 0.4, 0.3, 8);
    berniniArm(m, s, sx, pz);
  }
  // The nave and the transept with their apses, under tile roofs.
  m.set(TRAVERTINE).box(-3.6, FOUNDATION, -10.6, 3.6, PAD_Y + 9.0, -2.8);
  m.body(-3.6, -9.8, 3.6, -2.8, PAD_Y + 9.0);
  tileRoof(m, s, 0, -6.7, 7.2, 7.8, PAD_Y + 9.0, 1.6, 0.2, false, TRAVERTINE);
  m.set(tone(TRAVERTINE, 0.97)).box(-7.4, FOUNDATION, -9.2, 7.4, PAD_Y + 8.4, -4.8);
  m.body(-7.4, -9.2, 7.4, -4.8, PAD_Y + 8.4);
  tileRoof(m, s, 0, -7.0, 14.8, 4.4, PAD_Y + 8.4, 1.3, 0.2, true, TRAVERTINE);
  for (const sx of [-1, 1]) {
    m.set(tone(TRAVERTINE, 0.97)).cyl(sx * 7.4, -7.0, FOUNDATION, PAD_Y + 8.4, 2.0, 2.0, 10);
    m.set(COMMON.lead).dome(sx * 7.4, -7.0, PAD_Y + 8.4, 2.0, 1.1, 10, 2);
    // The two small cupolas behind the transept.
    m.set(TRAVERTINE).box(sx * 4.6 - 1.0, FOUNDATION, -10.8, sx * 4.6 + 1.0, PAD_Y + 8.4, -9.2);
    domeOnDrum(m, s, sx * 4.6, -10.0, 0.75, PAD_Y + 8.4, 0.9, LEAD_BLUE, 8);
  }
  // Michelangelo's dome: a square base over the crossing, a drum ringed by paired columns, the ribbed
  // dome and its lantern.
  const dz = -7.0;
  m.set(TRAVERTINE).box(-3.4, PAD_Y + 8.4, dz - 3.4, 3.4, PAD_Y + 11.0, dz + 3.4);
  m.body(-3.0, dz - 2.8, 3.0, dz + 3.0, PAD_Y + 11.0);
  const R = 3.1;
  const n = 16;
  m.set(tone(TRAVERTINE, 0.96)).cyl(0, dz, PAD_Y + 11.0, PAD_Y + 13.8, R, R, n, false);
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    m.set(TRAVERTINE).cyl(Math.sin(a) * (R + 0.15), dz + Math.cos(a) * (R + 0.15), PAD_Y + 11.0, PAD_Y + 13.6, 0.14, 0.14, 5, false);
    const b = (i / n) * Math.PI * 2;
    m.set(SHADOW).tbox(Math.sin(b) * (R - 0.02), PAD_Y + 11.7, dz + Math.cos(b) * (R - 0.02), 0.45, 1.3, 0.12, b);
  }
  m.set(TRAVERTINE).cyl(0, dz, PAD_Y + 13.6, PAD_Y + 13.95, R + 0.35, R + 0.35, n);
  m.set(tone(TRAVERTINE, 0.94)).cyl(0, dz, PAD_Y + 13.95, PAD_Y + 14.5, R, R, n, false);
  const y0 = PAD_Y + 14.5;
  const dh = 4.8;
  m.set(LEAD_BLUE).dome(0, dz, y0, R, dh, n, 4);
  m.set(TRAVERTINE);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    for (let k = 0; k < 4; k++) {
      const t0 = (k / 4) * (Math.PI / 2);
      const t1 = ((k + 1) / 4) * (Math.PI / 2);
      const r0 = Math.cos(t0) * R * 1.01;
      const r1 = Math.cos(t1) * R * 1.01 + 0.08;
      m.beam([Math.sin(a) * r0, y0 + Math.sin(t0) * dh, dz + Math.cos(a) * r0], [Math.sin(a) * r1, y0 + Math.sin(t1) * dh, dz + Math.cos(a) * r1], 0.14);
    }
  }
  const top = y0 + dh;
  m.set(TRAVERTINE).cyl(0, dz, top - 0.3, top + 1.2, 0.7, 0.65, 8);
  m.set(LEAD_BLUE).cyl(0, dz, top + 1.2, top + 2.0, 0.75, 0, 8);
  m.set(COMMON.gold).block(0, top + 1.95, dz, 0.24, 0.24, 0.24);
  m.box(-0.04, top + 2.15, dz - 0.04, 0.04, top + 2.75, dz + 0.04);
  m.box(-0.2, top + 2.5, dz - 0.04, 0.2, top + 2.58, dz + 0.04);
  // The facade: a giant order, the attic with statues and clocks, the pedimented centre with the
  // benediction loggia and the owner's drape, steps down to the piazza.
  m.set(tone(TRAVERTINE, 0.95)).box(-6.6, FOUNDATION, -2.8, 6.6, PAD_Y + 0.6, 0.2);
  steps(m, tone(TRAVERTINE, 1.03), -5.0, 5.0, 0.2, 1.4, PAD_Y, PAD_Y + 0.6, 4);
  m.set(TRAVERTINE).box(-6.2, PAD_Y + 0.6, -2.8, 6.2, PAD_Y + 8.4, -1.4);
  m.box(-2.9, PAD_Y + 0.6, -1.4, 2.9, PAD_Y + 8.4, -0.7);
  m.body(-6.2, -2.8, 6.2, -0.7, PAD_Y + 10.5);
  m.set(tone(TRAVERTINE, 0.92)).box(-6.3, PAD_Y + 8.4, -2.85, 6.3, PAD_Y + 9.0, -1.3);
  m.box(-3.0, PAD_Y + 8.4, -1.4, 3.0, PAD_Y + 9.0, -0.6);
  tileRoof(m, s, 0, -1.1, 6.0, 1.0, PAD_Y + 9.0, 1.2, 0.05, false, TRAVERTINE);
  m.set(tone(TRAVERTINE, 1.03)).box(-6.2, PAD_Y + 9.0, -2.8, 6.2, PAD_Y + 10.3, -1.6);
  m.set(tone(TRAVERTINE, 0.92)).box(-6.3, PAD_Y + 10.3, -2.85, 6.3, PAD_Y + 10.5, -1.5);
  m.set(TRAVERTINE);
  for (let i = 0; i < 13; i++) m.block(-5.8 + (11.6 * i) / 12, PAD_Y + 10.5, -1.75, 0.24, 0.85, 0.24);
  for (const x of [-0.9, 0.9, -2.6, 2.6]) column(m, s, x, -0.4, PAD_Y + 0.6, 7.8, 0.3, TRAVERTINE);
  for (const x of [-3.9, -5.6, 3.9, 5.6]) column(m, s, x, -1.15, PAD_Y + 0.6, 7.8, 0.3, TRAVERTINE);
  m.set(SHADOW);
  for (const x of [0, -1.75, 1.75]) {
    m.box(x - 0.45, PAD_Y + 0.6, -0.7, x + 0.45, PAD_Y + 3.4, -0.66);
    m.box(x - 0.28, PAD_Y + 3.4, -0.7, x + 0.28, PAD_Y + 3.7, -0.66);
  }
  for (const x of [-4.75, 4.75]) m.box(x - 0.4, PAD_Y + 0.6, -1.4, x + 0.4, PAD_Y + 3.2, -1.36);
  for (const x of [-4.75, -1.75, 1.75, 4.75]) m.box(x - 0.3, PAD_Y + 5.2, x < -3 || x > 3 ? -1.4 : -0.7, x + 0.3, PAD_Y + 6.6, (x < -3 || x > 3 ? -1.4 : -0.7) + 0.04);
  m.box(-0.6, PAD_Y + 5.0, -0.7, 0.6, PAD_Y + 7.0, -0.66);
  m.player(1).box(-0.75, PAD_Y + 4.1, -0.68, 0.75, PAD_Y + 5.0, -0.6);
  for (const sx of [-1, 1]) {
    m.push().move(sx * 5.2, 0, -1.6);
    clockFace(m, 0, PAD_Y + 9.65, 0.42);
    m.pop();
    banner(m, s, sx * 9.4, 9.8, PAD_Y, 6.4, 1.2, 0.9, 'flag', sx > 0 ? -1 : 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Colosseum (28 x 24, the Great Wonder, art era 2).
// ---------------------------------------------------------------------------------------------

export function colosseum(m: Mesher, s: Style, w: number, d: number): void {
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, s.ground);
  patch(m, -hw + 0.3, -hd + 0.3, hw - 0.3, hd - 0.3, COMMON.paving);
  const rx = 13.2;
  const rz = 10.9;
  const n = 36;
  const T = 0.9;
  const ST = 3.1;
  const y0 = PAD_Y + 0.35;
  const ya = y0 + 3 * ST;
  const yt = ya + 2.55;
  const P = (a: number, off: number): [number, number] => [Math.sin(a) * (rx - off), Math.cos(a) * (rz - off)];
  const ang = (i: number): number => ((i - 0.5) / n) * Math.PI * 2;
  // The outer wall: three storeys of arcades framed by half columns and cornices, the attic with its
  // small windows and the masts that hold the velarium.
  for (let i = 0; i < n; i++) {
    const [ax, az] = P(ang(i), 0);
    const [bx, bz] = P(ang(i + 1), 0);
    const len = Math.hypot(bx - ax, bz - az);
    const L = len / 2 + 0.05;
    m.push().move((ax + bx) / 2, 0, (az + bz) / 2).turn(Math.atan2(-(bz - az), bx - ax));
    m.set(tone(TRAVERTINE, 0.9)).box(-L, FOUNDATION, -T - 0.2, L, y0, 0.35);
    const main = i === 0 || i === n / 2;
    for (let k = 0; k < 3; k++) {
      const yk = y0 + k * ST;
      m.set(TRAVERTINE).box(-L, yk, -T, L, yk + ST - 0.3, 0);
      const aw = len * 0.31;
      const ah = k === 0 ? ST * 0.68 : ST * 0.6;
      m.set(SHADOW);
      m.box(-aw, yk, 0, aw, yk + ah, 0.03);
      m.box(-aw * 0.62, yk + ah, 0, aw * 0.62, yk + ah + 0.28, 0.03);
      m.set(tone(TRAVERTINE, 0.96)).box(-L - 0.02, yk, 0, -L + 0.26, yk + ST - 0.3, 0.16);
      m.set(tone(TRAVERTINE, 1.05)).box(-L - 0.06, yk + ST - 0.3, -T, L + 0.06, yk + ST, 0.22);
    }
    m.set(TRAVERTINE).box(-L, ya, -T, L, ya + 2.3, 0);
    m.set(tone(TRAVERTINE, 1.05)).box(-L - 0.06, ya + 2.3, -T - 0.1, L + 0.06, yt, 0.15);
    if (i % 2 === 0) {
      m.set(SHADOW).box(-0.3, ya + 0.8, 0, 0.3, ya + 1.35, 0.03);
      m.set(s.timber).box(-0.06, yt, -0.1, 0.06, yt + 1.1, 0.02);
    }
    if (main) {
      // The main entrances on the long axis: a projecting gable over the arch.
      m.set(tone(TRAVERTINE, 1.02)).box(-L + 0.1, y0, 0, L - 0.1, y0 + ST - 0.3, 0.45);
      m.set(SHADOW).box(-len * 0.3, y0, 0.45, len * 0.3, y0 + ST * 0.68, 0.48);
      m.set(tone(TRAVERTINE, 1.05)).tri([-L, y0 + ST - 0.3, 0.46], [L, y0 + ST - 0.3, 0.46], [0, y0 + ST + 0.4, 0.46], [0, 0, 1]);
    }
    m.pop();
  }
  // The cavea: the podium round the arena, two tiers of seats with a riser between, the sand.
  const yp = PAD_Y + 1.8;
  const yf = PAD_Y + 0.3;
  for (let i = 0; i < n; i++) {
    const a0 = ang(i);
    const a1 = ang(i + 1);
    const am = (a0 + a1) / 2;
    const inward: [number, number, number] = [-Math.sin(am), 1.2, -Math.cos(am)];
    const v = (a: number, off: number, y: number): [number, number, number] => {
      const [x, z] = P(a, off);
      return [x, y, z];
    };
    m.set(tone(TRAVERTINE, 0.8)).quad(v(a0, 6.6, yf), v(a1, 6.6, yf), v(a1, 6.6, yp), v(a0, 6.6, yp), [-Math.sin(am), 0, -Math.cos(am)]);
    const bands: [number, number, number, number][] = [
      [6.6, yp, 5.0, PAD_Y + 3.9],
      [5.0, PAD_Y + 3.9, 3.5, PAD_Y + 5.8],
      [3.3, PAD_Y + 6.6, 2.1, PAD_Y + 8.2],
      [2.1, PAD_Y + 8.2, T, ya - 0.2],
    ];
    bands.forEach(([o0, h0, o1, h1], k) => {
      m.set(tone(TRAVERTINE, k % 2 === 0 ? 0.86 : 0.78)).quad(v(a0, o0, h0), v(a1, o0, h0), v(a1, o1, h1), v(a0, o1, h1), inward);
    });
    m.set(tone(TRAVERTINE, 0.72)).quad(v(a0, 3.5, PAD_Y + 5.8), v(a1, 3.5, PAD_Y + 5.8), v(a1, 3.3, PAD_Y + 6.6), v(a0, 3.3, PAD_Y + 6.6), inward);
    m.set(SAND).tri([0, yf, 0], v(a0, 6.6, yf), v(a1, 6.6, yf), [0, 1, 0]);
    // The owner's velarium over the back half, from the masts down towards the arena.
    if (Math.cos(am) < -0.15) {
      m.player(i % 2 === 0 ? 1 : 0.86).panel(v(a0, T - 0.05, yt + 0.9), v(a1, T - 0.05, yt + 0.9), v(a1, 3.4, yt - 0.3), v(a0, 3.4, yt - 0.3), inward);
    }
  }
  m.body(-rx + 0.6, -rz + 0.6, rx - 0.6, rz - 0.6, yt);
  // Banners over the main entrance.
  for (const sx of [-1, 1]) banner(m, s, sx * 2.2, rz - 0.45, yt, 3.2, 1.0, 0.9, 'flag', sx > 0 ? -1 : 1);
}
