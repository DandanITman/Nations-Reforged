// The evolving landmark (GDD 12.2, docs/TECH.md 26.6): one model per holder age, in the holder's
// nation flavour. Age 1 a stone circle (also the neutral side's), 2 a hill temple (a shrine with a
// torii, a columned shrine with an obelisk, or a Romano-British temple), 3 a castle (a keep inside a
// towered ring), 4 a star fort with bastions and guns, 5 an observatory (a domed tower with its
// telescope, an armillary sphere and a hall). Every age flies the holder's colour. 14 by 14 m.

import type { NationId } from '../../../data/nations';
import { lin } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { at, cannon, flag, gateAt, lookFor, ringRect, rndFor, towerHere, wallRun } from './fortParts';
import { battlements, column, domeOnDrum, ishigaki, obelisk, standingStone, torii, yardTree } from './forms';
import { chigiRidge, CYPRESS, ringBand, ringBank, steps } from './monuments';
import { banner, curvedRoof, facade, FOUNDATION, gableRoof, hall, pad, PAD_Y, patch } from './parts';
import { COMMON, mix, styleOf, tone, type Style } from './style';

const MEGALITH = lin(0x8f8a80);
const BRASS = lin(0xb08d3c);
const DOME_WHITE = lin(0xe4e2dc);

export function landmark(m: Mesher, nation: NationId, age: number, w: number, d: number): void {
  switch (age) {
    case 1:
      stoneCircle(m, styleOf(nation, 1), w, d);
      return;
    case 2:
      hillTemple(m, styleOf(nation, 1), w, d);
      return;
    case 3:
      castle(m, styleOf(nation, 2), w, d);
      return;
    case 4:
      starFort(m, styleOf(nation, 3), w, d);
      return;
    default:
      observatory(m, styleOf(nation, 3), w, d);
  }
}

// ---------------------------------------------------------------------------------------------
// Age 1: stone circle.
// ---------------------------------------------------------------------------------------------

function stoneCircle(m: Mesher, s: Style, w: number, d: number): void {
  // A round lawn out to the bank: a square pad would show its corners on the grass.
  m.set(mix(s.ground, COMMON.lawn, 0.6)).cyl(0, 0, FOUNDATION, PAD_Y, Math.min(w, d) / 2 - 0.1, Math.min(w, d) / 2 - 0.15, 28);
  ringBank(m, tone(COMMON.lawn, 0.9), 0, 0, 5.7, 6.7, PAD_Y, 0.42, 28, 0, 0.35);
  ringBand(m, mix(COMMON.lawn, COMMON.soil, 0.35), 0, 0, 5.3, 5.7, PAD_Y + 0.012, 28);
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI * 2;
    const h = 2.5 + ((i * 37) % 5) * 0.22;
    standingStone(m, Math.sin(a) * 4.2, Math.cos(a) * 4.2, 1.0, h, 0.6, a, tone(MEGALITH, 0.94 + 0.04 * (i % 3)));
  }
  // The altar stone and a fire pit.
  m.set(tone(MEGALITH, 0.88)).tbox(0, PAD_Y - 0.1, -0.9, 1.9, 0.55, 0.9, 0.2);
  m.set(COMMON.ash).cyl(0, 1.2, PAD_Y - 0.05, PAD_Y + 0.08, 0.7, 0.65, 8);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    m.set(tone(MEGALITH, 0.9)).block(Math.sin(a) * 0.8, PAD_Y - 0.05, 1.2 + Math.cos(a) * 0.8, 0.3, 0.25, 0.3);
  }
  banner(m, s, 1.7, 6.0, PAD_Y, 4.4, 1.0, 0.7, 'flag', 1);
  banner(m, s, -1.7, 6.0, PAD_Y, 4.4, 1.0, 0.7, 'flag', -1);
}

// ---------------------------------------------------------------------------------------------
// Age 2: hill temple.
// ---------------------------------------------------------------------------------------------

function hillTemple(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.lawn, 0.4));
  // The hill: an earth mound with a grassy top and a stone stair up the front.
  const hy = 2.4;
  const top = PAD_Y + hy;
  m.set(mix(COMMON.soil, COMMON.lawn, 0.5)).frustum(0, -0.6, PAD_Y - 0.6, top - 0.15, 12.8, 11.4, 8.8, 7.4);
  m.set(tone(COMMON.lawn, 0.95)).frustum(0, -0.6, top - 0.15, top, 8.8, 7.4, 8.4, 7.0);
  steps(m, tone(s.stone, 1.04), -1.0, 1.0, 2.6, 6.0, PAD_Y, top, 8);
  m.body(-4.4, -4.3, 4.4, 3.1, top);
  m.push().move(0, hy, -1.0);
  if (s.nation === 'japan') {
    // A thatched shrine on posts with chigi, the owner's nobori beside it.
    const sw = 4.2;
    const sd = 2.8;
    m.set(tone(CYPRESS, 0.86));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(sx * (sw / 2), sz * (sd / 2), PAD_Y - 0.2, PAD_Y + 0.9, 0.12, 0.12, 6, false);
    m.set(tone(CYPRESS, 0.9)).box(-sw / 2 - 0.3, PAD_Y + 0.75, -sd / 2 - 0.3, sw / 2 + 0.3, PAD_Y + 0.9, sd / 2 + 0.3);
    m.set(CYPRESS).box(-sw / 2, PAD_Y + 0.9, -sd / 2, sw / 2, PAD_Y + 2.9, sd / 2);
    m.set(COMMON.black).box(-0.5, PAD_Y + 0.9, sd / 2 - 0.01, 0.5, PAD_Y + 2.5, sd / 2 + 0.05);
    const rt = gableRoof(m, 0, 0, sw, sd, PAD_Y + 2.9, 2.2, 0.55, true, s.roof, s.roofEdge, CYPRESS, 0.38, 0, 'thatch');
    chigiRidge(m, CYPRESS, COMMON.gold, sw / 2 + 0.35, 0, rt - 0.1, 4, 0.7);
    banner(m, s, 3.1, 1.6, PAD_Y, 5.0, 0.8, 2.6, 'nobori', 1);
    m.pop();
    torii(m, 0, 6.3, 2.6, 3.6);
    return;
  }
  if (s.nation === 'egypt') {
    // A columned shrine of limestone with a cavetto cornice, and an obelisk on the hilltop.
    const col = tone(s.stone, 1.05);
    m.set(tone(col, 0.9)).box(-2.6, PAD_Y - 0.3, -2.0, 2.6, PAD_Y + 0.4, 2.2);
    m.set(col).box(-2.2, PAD_Y + 0.4, -1.8, 2.2, PAD_Y + 3.6, 0.6);
    for (const x of [-1.8, -0.6, 0.6, 1.8]) column(m, s, x, 1.6, PAD_Y + 0.4, 3.2, 0.2, col);
    m.set(tone(col, 0.94)).box(-2.4, PAD_Y + 3.6, -2.0, 2.4, PAD_Y + 4.0, 2.0);
    m.set(tone(col, 0.88)).frustum(0, 0, PAD_Y + 4.0, PAD_Y + 4.35, 4.8, 4.0, 5.2, 4.4);
    m.set(s.accent).box(-2.2, PAD_Y + 3.1, 0.6, 2.2, PAD_Y + 3.35, 0.65);
    m.set(COMMON.black).box(-0.5, PAD_Y + 0.4, 0.58, 0.5, PAD_Y + 2.4, 0.64);
    obelisk(m, 3.3, -2.2, 0.42, 5.2, col);
    banner(m, s, -3.2, 1.8, PAD_Y, 5.2, 1.0, 0.65, 'flag', 1);
    m.pop();
    return;
  }
  // A Romano-British temple: a square cella in a colonnade under a tiled gable with a pediment.
  const col = lin(0xd9d2c2);
  const tile = lin(0xa4573c);
  m.set(tone(col, 0.9)).box(-2.9, PAD_Y - 0.3, -2.6, 2.9, PAD_Y + 0.5, 2.6);
  m.set(col).box(-1.7, PAD_Y + 0.5, -1.7, 1.7, PAD_Y + 3.6, 1.2);
  for (let i = 0; i < 5; i++) {
    const x = -2.4 + i * 1.2;
    column(m, s, x, 2.15, PAD_Y + 0.5, 3.0, 0.17, col);
    column(m, s, x, -2.15, PAD_Y + 0.5, 3.0, 0.17, col);
  }
  for (const z of [-0.7, 0.7]) for (const sx of [-1, 1]) column(m, s, sx * 2.4, z, PAD_Y + 0.5, 3.0, 0.17, col);
  m.set(tone(col, 0.95)).box(-2.7, PAD_Y + 3.5, -2.4, 2.7, PAD_Y + 3.85, 2.4);
  gableRoof(m, 0, 0, 5.4, 4.8, PAD_Y + 3.85, 1.4, 0.2, false, tile, tone(tile, 0.8), col, 0.12, 4, 'slate');
  m.set(COMMON.black).box(-0.45, PAD_Y + 0.5, 1.19, 0.45, PAD_Y + 2.5, 1.25);
  m.pop();
  banner(m, s, 3.6, 2.6, PAD_Y + hy, 5.2, 1.1, 0.75, 'flag', -1);
  yardTree(m, -5.6, 5.8, 2.8, COMMON.leaf, s.timber);
}

// ---------------------------------------------------------------------------------------------
// Age 3: castle.
// ---------------------------------------------------------------------------------------------

function castle(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, s.ground);
  const l = lookFor(s);
  const rnd = rndFor(s, 53);
  const h = 5.0;
  ringRect(m, l, h, h, 1.1, 4.2, { tower: { S: 2.2, H: 6.0 }, gate: { W: 2.2, D: 2.4, H: 5.2 } }, rnd);
  if (s.nation === 'japan') {
    // A two-roofed keep on a stone base.
    ishigaki(m, s, 0, -1.2, 5.8, 5.2, 5.0, 4.4, 2.0);
    const y0 = PAD_Y + 2.0;
    m.set(s.wall).box(-2.3, y0, -3.1, 2.3, y0 + 2.6, 0.7);
    m.body(-2.3, -3.1, 2.3, 0.7, y0 + 2.6);
    facade(m, s, 0, -1.2, 4.6, 3.8, y0, y0 + 2.6, { door: true, storeys: 1, doorW: 1.0 });
    curvedRoof(m, s, 0, -1.2, 4.6, 3.8, y0 + 2.6, 1.3, 0.6, false, true, s.wall);
    const y1 = y0 + 2.6 + 0.6;
    m.set(s.wall).box(-1.5, y1 - 0.3, -2.4, 1.5, y1 + 2.0, 0.0);
    facade(m, s, 0, -1.2, 3.0, 2.4, y1, y1 + 2.0, { door: false, storeys: 1 });
    curvedRoof(m, s, 0, -1.2, 3.0, 2.4, y1 + 2.0, 1.3, 0.5, true, false, s.wall);
    flag(m, s, 2.9, 2.4, PAD_Y, 7.0, 0.8, 2.8, -1);
    return;
  }
  if (s.nation === 'egypt') {
    // A citadel keep with stepped merlons and a domed hall beside it.
    m.set(tone(s.stone, 0.92)).box(-2.9, FOUNDATION, -3.9, 1.1, PAD_Y + 0.5, 0.1);
    m.set(s.wall).box(-2.7, PAD_Y + 0.5, -3.7, 0.9, PAD_Y + 8.4, -0.1);
    m.body(-2.7, -3.7, 0.9, -0.1, PAD_Y + 8.4);
    battlements(m, s.wall2, -2.7, -3.7, 0.9, -0.1, PAD_Y + 8.4, 0.45);
    m.set(COMMON.black);
    for (const y of [3.2, 6.0]) m.box(-1.1, PAD_Y + y, -0.12, -0.7, PAD_Y + y + 1.0, -0.06);
    const top = hall(m, s, 2.5, 0.9, 2.6, 2.6, 3.2, { roof: 'flat', ov: 0.1 });
    domeOnDrum(m, s, 2.5, 0.9, 1.0, top - 0.2, 0.5, s.wall2, 10);
    flag(m, s, -0.9, -1.9, PAD_Y + 8.4, 3.2, 1.3, 0.85, 1);
    return;
  }
  // A Norman keep with corner turrets.
  m.set(tone(s.stone, 0.92)).box(-2.9, FOUNDATION, -3.9, 2.9, PAD_Y + 0.5, 1.5);
  m.set(s.stone).box(-2.7, PAD_Y + 0.5, -3.7, 2.7, PAD_Y + 8.6, 1.3);
  m.body(-2.7, -3.7, 2.7, 1.3, PAD_Y + 8.6);
  battlements(m, s.stone, -2.7, -3.7, 2.7, 1.3, PAD_Y + 8.6, 0.45);
  m.set(tone(s.stone, 0.9));
  for (const sx of [-1, 1]) {
    for (const sz of [-3.7, 1.3]) {
      m.block(sx * 2.55, PAD_Y + 0.5, sz, 0.75, 9.4, 0.75);
      battlements(m, s.stone, sx * 2.55 - 0.38, sz - 0.38, sx * 2.55 + 0.38, sz + 0.38, PAD_Y + 9.9, 0.25);
    }
  }
  m.set(s.glass);
  for (const y of [3.6, 6.4]) for (const u of [-1.2, 1.2]) m.box(u - 0.18, PAD_Y + y, 1.29, u + 0.18, PAD_Y + y + 0.9, 1.36);
  m.set(s.door).box(-0.5, PAD_Y + 0.5, 1.28, 0.5, PAD_Y + 2.6, 1.36);
  flag(m, s, 0, -1.2, PAD_Y + 8.6, 3.4, 1.6, 1.0, 1);
}

// ---------------------------------------------------------------------------------------------
// Age 4: star fort.
// ---------------------------------------------------------------------------------------------

function starFort(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, mix(s.ground, COMMON.lawn, 0.4));
  const l = lookFor(s);
  const rnd = rndFor(s, 59);
  const h = 4.4;
  const T = 2.2;
  const H = 2.8;
  wallRun(m, l, -h, h, -1.9, h, T, H, 0, 0, rnd);
  wallRun(m, l, 1.9, h, h, h, T, H, 0, 0, rnd);
  wallRun(m, l, h, h, h, -h, T, H, 0, 0, rnd);
  wallRun(m, l, h, -h, -h, -h, T, H, 0, 0, rnd);
  wallRun(m, l, -h, -h, -h, h, T, H, 0, 0, rnd);
  gateAt(m, l, 0, h, 0, 3.6, 2.6, H, T, 0.2, rnd);
  // Arrowhead bastions on the corners.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) at(m, sx * (h + 0.2), 0, sz * (h + 0.2), Math.atan2(sx, sz), () => towerHere(m, l, 2.9, 3.2, rnd));
  }
  // The magazine and barracks in the square, and a tall flagstaff.
  patch(m, -3.0, -3.0, 3.0, 3.0, tone(s.ground, 1.05));
  hall(m, s, -0.9, -1.2, 3.4, 2.2, 2.4, { roof: 'slate', doorW: 0.8 });
  m.set(s.stone).box(1.4, PAD_Y, 0.6, 2.8, PAD_Y + 1.6, 2.0);
  m.set(tone(s.stone, 0.85)).frustum(2.1, 1.3, PAD_Y + 1.6, PAD_Y + 2.3, 1.6, 1.6, 0.2, 1.6);
  banner(m, s, 1.9, -1.9, PAD_Y, 9.0, 2.0, 1.3, 'flag', -1);
  // A pair of guns on the parade ground.
  for (const x of [-2.4, -0.9]) cannon(m, s, x, 1.4, PAD_Y, 0);
}

// ---------------------------------------------------------------------------------------------
// Age 5: observatory.
// ---------------------------------------------------------------------------------------------

/** A ring of beams of radius r round (cx, cy, cz) in the plane spanned by unit axes u and v. */
function hoop(m: Mesher, cx: number, cy: number, cz: number, r: number, u: P3, v: P3, n: number, t: number): void {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const p = (a: number): P3 => [cx + (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * r, cy + (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * r, cz + (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * r];
    m.beam(p(a0), p(a1), t);
  }
}

function observatory(m: Mesher, s: Style, w: number, d: number): void {
  pad(m, w, d, s.ground);
  // The terrace and its stair.
  const ty = PAD_Y + 0.8;
  m.set(tone(s.stone, 0.95)).box(-6.2, FOUNDATION, -5.8, 6.2, ty, 4.4);
  m.set(tone(s.stone, 1.02)).box(-6.3, ty - 0.12, -5.9, 6.3, ty, 4.5);
  steps(m, s.stone, -1.2, 1.2, 4.4, 6.0, PAD_Y, ty, 4);
  m.body(-6.2, -5.8, 6.2, 4.4, ty);
  // The domed tower with its shutter slit and telescope.
  const tx = 2.4;
  const tz = -1.6;
  const r = 2.1;
  m.push().move(0, ty - PAD_Y, 0);
  m.set(s.nation === 'england' ? s.wall : s.wall2).cyl(tx, tz, PAD_Y - 0.1, PAD_Y + 4.6, r, r, 12, false);
  m.body(tx - r, tz - r, tx + r, tz + r, PAD_Y + 4.6);
  m.set(s.trim).cyl(tx, tz, PAD_Y + 4.6, PAD_Y + 4.85, r + 0.12, r + 0.12, 12);
  m.set(s.glass);
  for (let i = 0; i < 4; i++) {
    const a = 0.4 + i * 1.57;
    m.tbox(tx + Math.sin(a) * (r - 0.02), PAD_Y + 2.2, tz + Math.cos(a) * (r - 0.02), 0.5, 1.2, 0.1, a);
  }
  m.set(s.door).box(tx - 0.5, PAD_Y, tz + r - 0.12, tx + 0.5, PAD_Y + 2.1, tz + r + 0.06);
  m.set(DOME_WHITE).dome(tx, tz, PAD_Y + 4.85, r * 1.02, r * 0.95, 12, 4);
  // The slit: a dark band over the dome toward the front-left, and the brass telescope through it.
  m.set(COMMON.black);
  const sa = -0.6;
  for (let k = 0; k < 4; k++) {
    const t0 = (k / 4) * (Math.PI / 2);
    const t1 = ((k + 1) / 4) * (Math.PI / 2);
    const p = (t: number, side: number): P3 => {
      const rr = Math.cos(t) * r * 1.04;
      const off = side * 0.28;
      return [tx + Math.sin(sa) * rr + Math.cos(sa) * off, PAD_Y + 4.85 + Math.sin(t) * r * 0.97, tz + Math.cos(sa) * rr - Math.sin(sa) * off];
    };
    m.quad(p(t0, -1), p(t0, 1), p(t1, 1), p(t1, -1), [Math.sin(sa) * Math.cos((t0 + t1) / 2), Math.sin((t0 + t1) / 2), Math.cos(sa) * Math.cos((t0 + t1) / 2)]);
  }
  m.set(BRASS).rod([tx, PAD_Y + 5.2, tz], [tx + Math.sin(sa) * 2.6, PAD_Y + 7.4, tz + Math.cos(sa) * 2.6], 0.2, 8);
  m.set(tone(BRASS, 0.8)).cyl(tx + Math.sin(sa) * 2.6, tz + Math.cos(sa) * 2.6, PAD_Y + 7.3, PAD_Y + 7.5, 0.26, 0.26, 8);
  m.pop();
  // The hall in the holder's own style.
  const hx = -3.0;
  const hz = -1.6;
  m.push().move(0, ty - PAD_Y, 0);
  let top: number;
  if (s.nation === 'japan') {
    m.set(s.wall).box(hx - 2.0, PAD_Y, hz - 1.7, hx + 2.0, PAD_Y + 3.2, hz + 1.7);
    m.body(hx - 2.0, hz - 1.7, hx + 2.0, hz + 1.7, PAD_Y + 3.2);
    facade(m, s, hx, hz, 4.0, 3.4, PAD_Y, PAD_Y + 3.2, { storeys: 1, doorW: 1.0 });
    top = curvedRoof(m, s, hx, hz, 4.0, 3.4, PAD_Y + 3.2, 1.6, 0.55, true, false, s.wall);
  } else {
    top = hall(m, s, hx, hz, 4.0, 3.4, 3.6, { roof: s.nation === 'egypt' ? 'flat' : 'slate', doorW: 1.0, ov: s.nation === 'egypt' ? 0.1 : 0.3 });
    if (s.nation === 'egypt') domeOnDrum(m, s, hx, hz, 1.0, top - 0.2, 0.5, COMMON.lead, 10);
  }
  banner(m, s, hx - 1.6, hz + 1.3, top - 0.3, 3.0, 1.3, 0.85, 'flag', 1);
  // The armillary sphere on its pedestal.
  const ax = -2.8;
  const az = 2.6;
  const ay = PAD_Y + 2.2;
  m.set(s.stone).cyl(ax, az, PAD_Y, PAD_Y + 1.1, 0.35, 0.28, 8);
  m.set(BRASS).cyl(ax, az, PAD_Y + 1.1, ay - 0.4, 0.08, 0.06, 6);
  hoop(m, ax, ay, az, 0.9, [1, 0, 0], [0, 1, 0], 14, 0.07);
  hoop(m, ax, ay, az, 0.9, [0, 0, 1], [0, 1, 0], 14, 0.07);
  hoop(m, ax, ay, az, 0.9, [1, 0, 0], [0, 0, 1], 14, 0.07);
  hoop(m, ax, ay, az, 0.9, [Math.cos(0.41), Math.sin(0.41), 0], [0, 0, 1], 14, 0.06);
  m.set(COMMON.gold).cyl(ax, az, ay - 0.18, ay + 0.18, 0.18, 0.18, 8, true, true);
  m.pop();
  yardTree(m, 5.9, 5.2, 3.0, COMMON.leaf, s.timber);
}
