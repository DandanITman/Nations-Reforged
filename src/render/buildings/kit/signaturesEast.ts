// Signature building models (play-test round 10b), part two: Japan's Hayauma Relay Station and Egypt's
// Pi-Ramesses Royal Stables and Granary. Part one (England, Rome, the shared notes) is signatures.ts.
// Each keeps its own nation's materials whoever holds it; the front faces +z; no hearths.

import type { RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { column, obelisk, palm, pylon } from './forms';
import { banner, curvedRoof, flatRoof, gableRoof, hall, onFace, pad, PAD_Y, patch, plinthOf } from './parts';
import { fence, hayBale, sack, trough } from './props';
import { brazier } from './signatures';
import { COMMON, mix, styleOf, tone, type Style } from './style';

/** Horse coats: bay, black, grey and chestnut. */
const COATS: readonly RGB[] = [
  [0.28, 0.16, 0.08],
  [0.11, 0.09, 0.08],
  [0.55, 0.53, 0.5],
  [0.36, 0.17, 0.07],
];

/** A standing horse facing local +z (turned by `rot`), on the prop layer: about 1.9 m nose to tail. */
export function horse(m: Mesher, x: number, z: number, rot: number, coat: RGB, saddle: RGB | null = null): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.push().move(x, 0, z).turn(rot);
  const y = PAD_Y;
  m.set(coat);
  for (const sx of [-0.15, 0.15]) for (const sz of [-0.5, 0.48]) m.block(sx, y, sz, 0.11, 0.86, 0.11);
  m.box(-0.21, y + 0.8, -0.66, 0.21, y + 1.24, 0.6);
  m.beam([0, y + 1.08, 0.48], [0, y + 1.58, 0.84], 0.24);
  m.box(-0.1, y + 1.4, 0.76, 0.1, y + 1.64, 1.16);
  m.set(tone(coat, 0.6)).beam([0, y + 1.18, -0.64], [0, y + 0.66, -0.82], 0.1);
  if (saddle !== null) m.set(saddle).box(-0.24, y + 1.18, -0.2, 0.24, y + 1.3, 0.22);
  m.pop();
  m.layer = l;
}

// ---------------------------------------------------------------------------------------------
// Hayauma Relay Station (Japan, 14 x 12): a post station (shukueki). The main hall (honjin) at the
// back, a long stable block (umaya) with horses looking out down the right side, a fire lookout tower
// (hinomi yagura) with its bell and a signal fire basket at the front left, a roofed gate in the front
// fence with nobori either side, and saddled post horses tied at a hitching rail in the yard. Era 1
// thatch, 2 and 3 tiled roofs (3 with stone lanterns and gilt ridge fish), 4 a steel lookout, a
// telegraph pole and a red post box.
// ---------------------------------------------------------------------------------------------

/** Where the lookout's signal fire burns (model space): it burns while Swift Relay runs. */
const TOWER_X = -4.9;
const TOWER_Z = 2.8;
const PLATFORM = PAD_Y + 7.2;
export const RELAY_FIRE: readonly [number, number, number] = [TOWER_X, PLATFORM + 1.25, TOWER_Z + 0.35];

export function relayStation(m: Mesher, so: Style, w: number, d: number): void {
  const s = styleOf('japan', so.era);
  const e = s.era;
  const hw = w / 2;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.gravel, 0.25));
  const gravel = mix(COMMON.gravel, COMMON.white, e === 1 ? 0 : 0.25);
  patch(m, -1.0, -1.0, 1.0, hd - 0.3, gravel);
  patch(m, -1.0, -1.4, 2.6, 2.4, mix(gravel, s.ground, 0.4));
  const kind = s.roofKind;
  // The main hall, with an engawa veranda along its front.
  hall(m, s, -2.6, -3.3, 6.6, 3.6, e >= 3 ? 3.0 : 2.7, { roof: kind, ov: kind === 'thatch' ? 0.5 : 0.55, gables: true, doorW: 1.8, doorX: 1.2 });
  const deck = PAD_Y + plinthOf(s) - 0.05;
  m.set(s.wood).box(-5.9, deck - 0.1, -1.5, 0.7, deck + 0.05, -0.9);
  m.set(s.timber);
  for (let i = 0; i < 5; i++) m.block(-5.8 + i * 1.6, PAD_Y - 0.2, -0.95, 0.12, deck - PAD_Y + 0.15, 0.12);
  // The stable block down the right side, its stalls open to the yard.
  stableBlock(m, s, 4.9, -1.6, 2.6, 7.4);
  trough(m, s, 3.0, -2.8, 1.8, Math.PI / 2);
  hayBale(m, 3.1, 3.0, 0.2, e === 1);
  hayBale(m, 2.9, 4.0, -0.3, false);
  // The fire lookout tower.
  lookout(m, s);
  // The hitching rail and two saddled post horses.
  m.set(s.timber);
  for (const x of [-0.3, 1.2, 2.7]) m.block(x, PAD_Y - 0.2, 0.45, 0.14, 1.25, 0.14);
  m.box(-0.35, PAD_Y + 0.85, 0.4, 2.75, PAD_Y + 0.95, 0.5);
  horse(m, 0.45, 1.65, Math.PI, COATS[0]!, e >= 2 ? s.accent : s.cloth);
  horse(m, 1.95, 1.75, Math.PI + 0.12, COATS[e % 2 === 0 ? 1 : 3]!, e >= 2 ? s.accent : s.cloth);
  // The front fence, the roofed gate and the nobori.
  const fz = hd - 0.9;
  const fk = e === 1 ? 'wattle' : e === 4 ? 'wire' : 'rail';
  fence(m, s, [-hw + 0.3, fz, -1.3, fz], fk, 1.1);
  fence(m, s, [1.3, fz, hw - 0.3, fz], fk, 1.1);
  fence(m, s, [-hw + 0.3, fz, -hw + 0.3, 1.0], fk, 1.1);
  gate(m, s, fz);
  for (const [x, dir] of [
    [-6.2, 1],
    [-2.6, -1],
    [2.6, 1],
    [6.2, -1],
  ] as const) banner(m, s, x, hd - 0.4, PAD_Y, 5.2, 0.7, 2.6, 'nobori', dir);
  if (e >= 2 && e <= 3) {
    for (const x of [-1.7, 1.7]) toro(m, s, x, 3.6);
  }
  if (e === 4) {
    // A telegraph pole by the gate, and a red post box.
    m.set(s.timber).cyl(5.6, 4.4, PAD_Y - 0.2, PAD_Y + 6.8, 0.12, 0.09, 6, true);
    m.box(4.9, PAD_Y + 6.2, 4.36, 6.3, PAD_Y + 6.32, 4.44);
    m.set(COMMON.white);
    for (const x of [5.0, 5.35, 5.85, 6.2]) m.cyl(x, 4.4, PAD_Y + 6.32, PAD_Y + 6.5, 0.05, 0.04, 5, true);
    m.set(COMMON.vermilion).cyl(-1.8, 4.2, PAD_Y, PAD_Y + 1.25, 0.24, 0.24, 8, true);
    m.set(COMMON.black).box(-1.95, PAD_Y + 0.95, 4.42, -1.65, PAD_Y + 1.0, 4.46);
  }
}

/** The stable block: walls, a roof along z, stalls on its left (-x) face with horses looking out. */
function stableBlock(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number): void {
  const kind = s.roofKind;
  hall(m, s, cx, cz, w, d, 2.4, { roof: kind, ov: 0.42, rise: kind === 'thatch' ? w * 0.55 : w * 0.42, door: false, windows: false, ridgeX: false, gables: true });
  const y0 = PAD_Y + plinthOf(s);
  onFace(m, cx, cz, w, d, 3, (half) => {
    const n = 5;
    const step = (half * 2) / n;
    for (let i = 0; i < n; i++) {
      const u = -half + step * (i + 0.5);
      m.set(s.glass).box(u - 0.55, y0, -0.02, u + 0.55, y0 + 1.75, 0.03);
      m.set(s.wood).box(u - 0.55, y0, 0.0, u + 0.55, y0 + 0.95, 0.07);
      m.set(s.timber).box(u - 0.62, y0, -0.02, u - 0.52, y0 + 1.9, 0.08);
      m.box(u + 0.52, y0, -0.02, u + 0.62, y0 + 1.9, 0.08);
      if (i % 2 === 1 || i === 4) {
        const l = m.layer;
        m.layer = Layer.Prop;
        m.set(COATS[i % COATS.length]!).beam([u, y0 + 1.1, 0.0], [u, y0 + 1.5, 0.45], 0.3);
        m.beam([u, y0 + 1.5, 0.45], [u, y0 + 1.15, 0.85], 0.22);
        m.layer = l;
      }
    }
  });
}

/** The fire lookout: four legs with cross braces, a railed platform, a fire bell and the signal fire basket. */
function lookout(m: Mesher, s: Style): void {
  const e = s.era;
  const leg = e === 4 ? s.metal : s.timber;
  const x = TOWER_X;
  const z = TOWER_Z;
  const a = 0.85;
  const b = 0.6;
  m.set(leg);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) m.beam([x + sx * a, PAD_Y - 0.3, z + sz * a], [x + sx * b, PLATFORM, z + sz * b], e === 4 ? 0.14 : 0.22);
  m.body(x - a, z - a, x + a, z + a, PLATFORM);
  // Cross braces on two faces and rings at two heights.
  for (const t of [0.33, 0.66]) {
    const r = a + (b - a) * t;
    const y = PAD_Y + (PLATFORM - PAD_Y) * t;
    m.box(x - r, y - 0.06, z - r, x + r, y + 0.06, z - r + 0.1);
    m.box(x - r, y - 0.06, z + r - 0.1, x + r, y + 0.06, z + r);
    m.box(x - r, y - 0.06, z - r, x - r + 0.1, y + 0.06, z + r);
    m.box(x + r - 0.1, y - 0.06, z - r, x + r, y + 0.06, z + r);
  }
  m.beam([x - a, PAD_Y + 0.4, z - a], [x + b, PLATFORM - 0.4, z - b], 0.09);
  m.beam([x + a, PAD_Y + 0.4, z - a], [x - b, PLATFORM - 0.4, z - b], 0.09);
  m.beam([x - a, PAD_Y + 0.4, z + a], [x + b, PLATFORM - 0.4, z + b], 0.09);
  m.beam([x + a, PAD_Y + 0.4, z + a], [x - b, PLATFORM - 0.4, z + b], 0.09);
  // A ladder up the front.
  m.set(s.wood);
  m.beam([x - 0.25, PAD_Y, z + a + 0.45], [x - 0.25, PLATFORM, z + b + 0.05], 0.07);
  m.beam([x + 0.25, PAD_Y, z + a + 0.45], [x + 0.25, PLATFORM, z + b + 0.05], 0.07);
  // The platform and its railing.
  m.set(s.wood).block(x, PLATFORM, z, 2.0, 0.16, 2.0);
  m.set(leg);
  for (const [sx, sz] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const) m.block(x + sx * 0.92, PLATFORM + 0.16, z + sz * 0.92, 0.1, 0.85, 0.1);
  m.box(x - 1.0, PLATFORM + 0.9, z - 1.0, x + 1.0, PLATFORM + 1.0, z - 0.9);
  m.box(x - 1.0, PLATFORM + 0.9, z + 0.9, x + 1.0, PLATFORM + 1.0, z + 1.0);
  m.box(x - 1.0, PLATFORM + 0.9, z - 0.9, x - 0.9, PLATFORM + 1.0, z + 0.9);
  m.box(x + 0.9, PLATFORM + 0.9, z - 0.9, x + 1.0, PLATFORM + 1.0, z + 0.9);
  // The fire bell under a little roof at the back.
  m.set(s.timber);
  for (const sx of [-1, 1]) m.block(x + sx * 0.6, PLATFORM + 0.16, z - 0.6, 0.1, 1.9, 0.1);
  m.box(x - 0.7, PLATFORM + 1.95, z - 0.66, x + 0.7, PLATFORM + 2.05, z - 0.54);
  m.set(tone(COMMON.olive, 0.85)).cyl(x, z - 0.6, PLATFORM + 1.25, PLATFORM + 1.9, 0.24, 0.16, 8, true, true);
  if (e === 1) gableRoof(m, x, z - 0.6, 1.6, 0.7, PLATFORM + 2.05, 0.45, 0.15, true, s.roof, s.roofEdge, s.timber, 0.2, 0, 'thatch');
  else m.set(s.roof).slab([x - 0.95, PLATFORM + 2.0, z - 0.1], [x + 0.95, PLATFORM + 2.0, z - 0.1], [x + 0.95, PLATFORM + 2.4, z - 1.05], [x - 0.95, PLATFORM + 2.4, z - 1.05], 0.1, [0, 1, 1]);
  // The signal fire basket on its iron stand at the front of the platform.
  const [fx, fy, fz] = RELAY_FIRE;
  brazier(m, s, fx, fz, PLATFORM + 0.16, fy, 0.42);
  // A nobori on the platform corner.
  banner(m, s, x + 0.92, z + 0.92, PLATFORM + 0.16, 3.0, 0.55, 1.6, 'nobori', 1);
}

/** The roofed gate (yakuimon) in the front fence at z. */
function gate(m: Mesher, s: Style, z: number): void {
  const e = s.era;
  m.set(s.timber);
  for (const sx of [-1, 1]) m.block(sx * 1.2, PAD_Y - 0.2, z, 0.26, 2.9, 0.26);
  m.box(-1.45, PAD_Y + 2.35, z - 0.14, 1.45, PAD_Y + 2.6, z + 0.14);
  if (e === 1) gableRoof(m, 0, z, 3.0, 0.9, PAD_Y + 2.6, 0.7, 0.25, true, s.roof, s.roofEdge, s.timber, 0.25, 0, 'thatch');
  else curvedRoof(m, s, 0, z, 2.8, 0.7, PAD_Y + 2.6, 0.55, 0.3, false, false, s.wall);
  // The station's sign board on the left post.
  m.set(s.wood).box(-1.5, PAD_Y + 1.1, z + 0.14, -0.95, PAD_Y + 2.1, z + 0.2);
  m.set(COMMON.black).box(-1.27, PAD_Y + 1.25, z + 0.2, -1.18, PAD_Y + 1.95, z + 0.22);
}

/** A stone lantern (toro). */
function toro(m: Mesher, s: Style, x: number, z: number): void {
  m.set(s.stone);
  m.block(x, PAD_Y - 0.1, z, 0.55, 0.25, 0.55);
  m.cyl(x, z, PAD_Y + 0.15, PAD_Y + 0.95, 0.12, 0.1, 6, false);
  m.block(x, PAD_Y + 0.95, z, 0.5, 0.12, 0.5);
  m.set(tone(s.stone, 0.85)).block(x, PAD_Y + 1.07, z, 0.36, 0.34, 0.36);
  m.set(COMMON.vermilion).block(x, PAD_Y + 1.15, z, 0.38, 0.16, 0.2);
  m.set(s.stone).cyl(x, z, PAD_Y + 1.41, PAD_Y + 1.75, 0.45, 0.04, 6, false, true);
}

// ---------------------------------------------------------------------------------------------
// Pi-Ramesses Royal Stables and Granary (Egypt, 16 x 14): a mudbrick courtyard behind a stone pylon
// gate. A columned stable portico along the back (painted columns, horses looking out of the stalls),
// a row of beehive granaries down the right side, two chariots in the yard (one with its pair yoked),
// a pair of obelisks inside the gate, palms and a water basin. Era 1 mud walls and palm-log roofs, 2
// plastered walls with stepped merlons, 3 whitewash with teal trim, 4 the same as a kept monument.
// ---------------------------------------------------------------------------------------------

/** Pylon gate: centre z and the depth of its towers. */
const PYLON_Z = 5.8;

export function royalStables(m: Mesher, so: Style, w: number, d: number): void {
  const s = styleOf('egypt', so.era);
  const e = s.era;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.straw2, e === 4 ? 0.05 : 0.2));
  patch(m, -1.0, -2.6, 1.0, hd - 0.3, mix(s.stone, s.ground, 0.3));
  enclosure(m, s);
  pylon(m, s, 0, PYLON_Z, 6.4, 1.8, 5.4, 1.8);
  for (const sx of [-1, 1]) obelisk(m, sx * 1.75, 3.7, 0.42, e === 1 ? 3.6 : 4.6, e === 1 ? s.wall2 : s.stone);
  portico(m, s);
  // Granaries: beehive silos down the right side.
  for (const [x, z] of [
    [5.9, -5.2],
    [5.9, -2.9],
    [5.9, -0.6],
    [3.65, -5.2],
    [3.65, -2.9],
  ] as const) silo(m, s, x, z, 1.05);
  // Grain sacks waiting by the silos.
  for (const [x, z, r] of [
    [4.2, -0.9, 0.2],
    [4.6, -0.5, -0.4],
    [4.3, -0.2, 0.9],
  ] as const) sack(m, x, z, r, mix(COMMON.canvas, s.ground, 0.25));
  // The chariots: one yoked to its pair, one standing with its pole on the ground.
  chariot(m, s, -3.2, 1.4, Math.PI / 2);
  horse(m, -0.95, 1.05, Math.PI / 2, COATS[e === 3 ? 2 : 0]!, s.accent);
  horse(m, -0.95, 1.75, Math.PI / 2, COATS[e === 3 ? 0 : 3]!, s.accent);
  chariot(m, s, -5.5, 3.3, 0.35);
  // Palms and the water basin.
  palm(m, -5.8, 4.7, 5.4, 0.5, 1.3);
  palm(m, 5.8, 4.6, 5.0, 0.6, 4.1);
  if (e !== 4) palm(m, 2.3, 1.9, 4.2, 0.4, 2.2);
  basin(m, s, 1.4, -1.0, 2.6, 1.4);
  trough(m, s, -6.2, -2.0, 1.8, Math.PI / 2);
  hayBale(m, -4.6, -2.2, 0.1, false);
  hayBale(m, -3.6, -2.0, -0.2, e === 1);
}

/** The courtyard wall: mudbrick (plastered from era 2) with a rounded coping, open at the pylon. */
function enclosure(m: Mesher, s: Style): void {
  const e = s.era;
  const WX = 7.6;
  const WZ = 6.6;
  const T = 0.6;
  const H = PAD_Y + 2.5;
  const col = e === 1 ? s.wall : e === 4 ? s.wall2 : mix(s.wall, s.ground, 0.2);
  const cap = tone(col, 1.06);
  const runs: [number, number, number, number][] = [
    [-WX, -WZ, WX, -WZ],
    [-WX, -WZ, -WX, WZ],
    [WX, -WZ, WX, WZ],
    [-WX, WZ, -3.15, WZ],
    [3.15, WZ, WX, WZ],
  ];
  for (const [ax, az, bx, bz] of runs) {
    const x0 = Math.min(ax, bx) - (az === bz ? 0 : T / 2);
    const x1 = Math.max(ax, bx) + (az === bz ? 0 : T / 2);
    const z0 = Math.min(az, bz) - (az === bz ? T / 2 : 0);
    const z1 = Math.max(az, bz) + (az === bz ? T / 2 : 0);
    m.set(col).box(x0, PAD_Y - 0.3, z0, x1, H, z1);
    // Rounded coping: a narrower course on top (stepped merlons in era 2).
    m.set(cap).box(x0 + (az === bz ? 0 : 0.08), H, z0 + (az === bz ? 0.08 : 0), x1 - (az === bz ? 0 : 0.08), H + 0.18, z1 - (az === bz ? 0.08 : 0));
    if (e === 2) battlementRun(m, cap, ax, az, bx, bz, H + 0.18);
  }
}

/** Stepped merlons along a wall run (Egypt, era 2). */
function battlementRun(m: Mesher, col: RGB, ax: number, az: number, bx: number, bz: number, y: number): void {
  m.set(col);
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.floor(len / 0.9));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    m.block(ax + (bx - ax) * f, y, az + (bz - az) * f, 0.28, 0.28, 0.28);
  }
}

/** The stable portico along the back: stalls with horses looking out behind a row of painted columns. */
function portico(m: Mesher, s: Style): void {
  const e = s.era;
  const x0 = -7.0;
  const x1 = 2.4;
  const zb = -6.2;
  const zw = -3.9;
  const h = 3.0;
  const col = e === 1 ? s.wall : s.wall2;
  m.set(col).box(x0, PAD_Y - 0.3, zb, x1, PAD_Y + h, zw);
  m.body(x0, zb, x1, zw, PAD_Y + h);
  // Painted band under the roof line.
  m.set(e === 3 ? s.trim : s.accent).box(x0, PAD_Y + h - 0.45, zw - 0.02, x1, PAD_Y + h - 0.25, zw + 0.03);
  // Stalls with horses looking out.
  const n = 6;
  const step = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const u = x0 + step * (i + 0.5);
    m.set(s.door).box(u - 0.55, PAD_Y, zw - 0.02, u + 0.55, PAD_Y + 1.9, zw + 0.03);
    m.set(e === 1 ? s.timber : s.accent2).box(u - 0.62, PAD_Y + 1.9, zw - 0.02, u + 0.62, PAD_Y + 2.05, zw + 0.06);
    if (i % 2 === 0 || i === n - 1) {
      const l = m.layer;
      m.layer = Layer.Prop;
      m.set(COATS[(i + e) % COATS.length]!).beam([u, PAD_Y + 1.15, zw], [u, PAD_Y + 1.55, zw + 0.45], 0.3);
      m.beam([u, PAD_Y + 1.55, zw + 0.45], [u, PAD_Y + 1.2, zw + 0.85], 0.22);
      m.layer = l;
    }
  }
  // The columns and the roof over them.
  const cz = -3.0;
  const cn = 7;
  const colCol = e === 1 ? tone(s.wall2, 0.95) : e === 3 ? s.wall : s.stone;
  for (let i = 0; i < cn; i++) {
    const x = x0 + 0.4 + ((x1 - x0 - 0.8) * i) / (cn - 1);
    column(m, s, x, cz, PAD_Y, h, 0.2, colCol);
    if (e === 2 || e === 4) {
      // Painted bands on the shafts.
      m.set(s.accent).cyl(x, cz, PAD_Y + 1.2, PAD_Y + 1.35, 0.205, 0.2, 8, false);
      m.set(s.accent2).cyl(x, cz, PAD_Y + 1.6, PAD_Y + 1.7, 0.2, 0.195, 8, false);
    }
  }
  flatRoof(m, s, (x0 + x1) / 2, (zb + cz - 0.35) / 2, x1 - x0, cz - 0.35 - zb + 0.3, PAD_Y + h, 0.08);
  // A royal standard on the portico roof.
  banner(m, s, x0 + 0.6, zb + 0.6, PAD_Y + h + 0.6, 3.6, 1.4, 0.9, 'flag', 1);
}

/** A beehive granary: a stone footing, a round drum and a dome, a hatch near the top, a door and a ladder. */
function silo(m: Mesher, s: Style, x: number, z: number, r: number): void {
  const e = s.era;
  const wash = e === 1 ? s.wall : e === 3 ? s.wall : mix(s.wall2, COMMON.white, 0.35);
  m.set(tone(s.stone, 0.92)).cyl(x, z, PAD_Y - 0.3, PAD_Y + 0.3, r + 0.12, r + 0.12, 10, true);
  m.set(wash).cyl(x, z, PAD_Y + 0.3, PAD_Y + 1.6, r, r * 0.97, 10, false);
  m.dome(x, z, PAD_Y + 1.6, r * 0.97, 1.6, 10, 3);
  m.body(x - r, z - r, x + r, z + r, PAD_Y + 1.6);
  m.set(s.door).box(x - 0.3, PAD_Y + 0.3, z + r - 0.08, x + 0.3, PAD_Y + 1.1, z + r + 0.02);
  m.set(COMMON.black).block(x, PAD_Y + 2.75, z + 0.3, 0.32, 0.28, 0.3);
  // A ladder up the side to the filling hatch.
  m.set(s.timber);
  m.beam([x - 0.2, PAD_Y, z + r + 0.55], [x - 0.15, PAD_Y + 2.6, z + 0.55], 0.06);
  m.beam([x + 0.2, PAD_Y, z + r + 0.55], [x + 0.15, PAD_Y + 2.6, z + 0.55], 0.06);
  if (e === 2) m.set(s.accent2).cyl(x, z, PAD_Y + 1.45, PAD_Y + 1.6, r * 0.98, r * 0.97, 10, false);
}

/** An Egyptian war chariot facing local +z (turned by `rot`): six-spoked wheels, a light car, the pole and yoke. */
function chariot(m: Mesher, s: Style, x: number, z: number, rot: number): void {
  const l = m.layer;
  m.layer = Layer.Prop;
  m.push().move(x, 0, z).turn(rot);
  const y = PAD_Y;
  const wr = 0.5;
  for (const sx of [-1, 1]) {
    const wx = sx * 0.72;
    m.set(s.wood).rod([wx - 0.05, y + wr, -0.2], [wx + 0.05, y + wr, -0.2], wr, 10, false);
    m.set(s.timber);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      m.beam([wx + sx * 0.07, y + wr + Math.cos(a) * wr * 0.9, -0.2 + Math.sin(a) * wr * 0.9], [wx + sx * 0.07, y + wr - Math.cos(a) * wr * 0.9, -0.2 - Math.sin(a) * wr * 0.9], 0.05);
    }
  }
  m.set(s.timber).rod([-0.75, y + wr, -0.2], [0.75, y + wr, -0.2], 0.05, 5, false);
  // The car: a floor, a painted breastwork and low sides, open at the back.
  m.set(s.wood).box(-0.5, y + wr + 0.02, -0.4, 0.5, y + wr + 0.1, 0.22);
  m.set(s.accent).box(-0.5, y + wr + 0.1, 0.16, 0.5, y + wr + 0.85, 0.24);
  m.set(COMMON.gold).box(-0.52, y + wr + 0.8, 0.15, 0.52, y + wr + 0.88, 0.26);
  m.set(s.wood);
  for (const sx of [-1, 1]) m.box(sx * 0.5 - 0.03, y + wr + 0.1, -0.35, sx * 0.5 + 0.03, y + wr + 0.6, 0.2);
  // The pole and yoke.
  m.set(s.timber).beam([0, y + wr + 0.05, 0.2], [0, y + 1.0, 2.3], 0.08);
  m.box(-0.62, y + 0.96, 2.18, 0.62, y + 1.04, 2.28);
  m.pop();
  m.layer = l;
}

/** A raised stone water basin with its rim, centred at (x, z). */
function basin(m: Mesher, s: Style, x: number, z: number, w: number, d: number): void {
  m.set(s.stone).box(x - w / 2, PAD_Y - 0.2, z - d / 2, x + w / 2, PAD_Y + 0.4, z + d / 2);
  m.set(COMMON.water).box(x - w / 2 + 0.15, PAD_Y + 0.3, z - d / 2 + 0.15, x + w / 2 - 0.15, PAD_Y + 0.42, z + d / 2 - 0.15);
  m.set(COMMON.palmLeaf);
  for (const [px, pz] of [
    [-0.7, -0.2],
    [0.6, 0.25],
  ] as const) m.cyl(x + px, z + pz, PAD_Y + 0.42, PAD_Y + 0.45, 0.22, 0.22, 6, true);
}
