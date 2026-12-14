// Signature building models (play-test round 10b, data/signatures.ts), part one: England's Royal Keep and
// Rome's Castra Praetoria. Japan's relay station and Egypt's royal stables are in signaturesEast.ts.
// Each is its own nation's building: whoever holds it, it keeps its nation's materials (the owner's colour
// still flies on its banners). They unlock in the Medieval age (art era 2); every era 1 to 4 has a look so
// tools and tables stay complete. The front faces +z; everything stays inside the footprint. No hearths
// (no smoke anchors). The power effects (render/effects/SignatureEffects.ts) light their fires at the
// spots exported here, in model space.

import { lin, type RGB } from '../../world/palette';
import { Layer, type Mesher } from './Mesher';
import { cannon, flag, tent, well } from './fortParts';
import { battlements, column } from './forms';
import { steps } from './monuments';
import { band, door, FOUNDATION, hall, onFace, pad, PAD_Y, patch, tileRoof, windowAt } from './parts';
import { barrel, cart, sack } from './props';
import { amphora } from './rome';
import { COMMON, mix, styleOf, tone, type Style } from './style';

/** Coals of a brazier (dull red), and pale Caen limestone of the keep's later eras. */
export const COALS = lin(0x6a2412);
const CAEN = lin(0xdcd4c1);

/** A run of merlons along (ax, az) to (bx, bz) standing on y, `size` wide, about `step` apart. */
export function merlons(m: Mesher, col: RGB, ax: number, az: number, bx: number, bz: number, y: number, size: number, step: number): void {
  m.set(col);
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.floor(len / step));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    m.block(ax + (bx - ax) * f, y, az + (bz - az) * f, size, size * 1.1, size);
  }
}

/** An axis-aligned wall run from (ax, az) to (bx, bz), `t` thick and up to height `top`. */
function run(m: Mesher, col: RGB, ax: number, az: number, bx: number, bz: number, t: number, top: number): void {
  m.set(col).box(Math.min(ax, bx) - (az === bz ? 0 : t / 2), FOUNDATION, Math.min(az, bz) - (az === bz ? t / 2 : 0), Math.max(ax, bx) + (az === bz ? 0 : t / 2), top, Math.max(az, bz) + (az === bz ? t / 2 : 0));
}

/** Pointed palisade tips along a wall run at height y (cheap four-sided cones). */
function stakeTips(m: Mesher, col: RGB, ax: number, az: number, bx: number, bz: number, y: number, step: number): void {
  m.set(col);
  const len = Math.hypot(bx - ax, bz - az);
  const n = Math.max(1, Math.round(len / step));
  for (let i = 0; i < n; i++) {
    const f = (i + 0.5) / n;
    m.cyl(ax + (bx - ax) * f, az + (bz - az) * f, y, y + 0.45, 0.2, 0, 4, false);
  }
}

/** An iron fire basket on three legs, its coals at `top`, standing on y0 at (x, z). */
export function brazier(m: Mesher, s: Style, x: number, z: number, y0: number, top: number, r = 0.6): void {
  m.set(s.metal);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.3;
    m.beam([x + Math.sin(a) * r, y0, z + Math.cos(a) * r], [x + Math.sin(a) * r * 0.45, top - 0.45, z + Math.cos(a) * r * 0.45], 0.08);
  }
  m.set(COMMON.black).cyl(x, z, top - 0.55, top, r * 0.55, r, 8, false, true);
  m.set(COALS).cyl(x, z, top - 0.12, top - 0.04, r * 0.92, r * 0.92, 8, true);
  m.set(COMMON.charred);
  m.rod([x - r * 0.7, top - 0.02, z - r * 0.3], [x + r * 0.7, top + 0.12, z + r * 0.3], 0.08, 5);
  m.rod([x - r * 0.3, top - 0.02, z + r * 0.7], [x + r * 0.3, top + 0.12, z - r * 0.7], 0.08, 5);
}

// ---------------------------------------------------------------------------------------------
// Royal Keep (England, 14 x 14): a tall square keep with corner turrets (one round, as the White
// Tower's), a forebuilding and stair, royal banners, and a beacon brazier on its roof, inside a small
// bailey with a gatehouse. Era 1 rubble stone with a timber palisade and hoardings, 2 pale Caen stone
// and crenellations, 3 lead ogee cupolas, larger windows and guns on the walls, 4 the same kept as a
// royal monument, with a flagstaff and a gravel parade.
// ---------------------------------------------------------------------------------------------

/** Keep body: centre z, half size, the roof (top of its walls) and the turret tops. */
const KEEP_Z = -1.2;
const KEEP_H = 3.5;
export const KEEP_TOP = PAD_Y + 12.4;
const TURRET_TOP = KEEP_TOP + 2.0;
/** Where the beacon's coals burn on the keep roof (model space). */
export const KEEP_BEACON: readonly [number, number, number] = [0, KEEP_TOP + 1.5, KEEP_Z];

export function royalKeep(m: Mesher, so: Style, w: number, d: number): void {
  const s = styleOf('england', so.era);
  const e = s.era;
  const hd = d / 2;
  const stone = e === 1 ? s.stone : e === 2 ? CAEN : mix(CAEN, s.stone, 0.4);
  pad(m, w, d, e === 4 ? mix(s.ground, COMMON.lawn, 0.6) : mix(s.ground, COMMON.lawn, 0.3));
  // The way from the gate to the keep's stair.
  patch(m, -1.0, 3.6, 1.0, hd - 0.4, mix(COMMON.gravel, s.ground, e === 4 ? 0.1 : 0.4));
  patch(m, 0.3, 2.9, 3.0, 4.2, mix(COMMON.gravel, s.ground, e === 4 ? 0.1 : 0.4));
  bailey(m, s, stone);
  keep(m, s, stone);
  // The yard: a well, a cart (era 1 and 2), barrels, and a lean-to smithy on the left wall.
  well(m, s, 4.5, 4.3, 0.7);
  if (e <= 2) cart(m, s, -4.2, 4.3, Math.PI / 2, e === 1 ? COMMON.hay : null);
  for (const [x, z] of [
    [4.9, -4.9],
    [5.4, -4.3],
    [4.8, -3.8],
  ] as const) barrel(m, s, x, z, 0.3, 0.85);
  const lean = e === 1 ? s.wall : e === 2 ? s.wall : tone(stone, 0.92);
  m.set(lean).box(-5.85, PAD_Y - 0.2, -3.4, -4.7, PAD_Y + 1.9, 0.2);
  m.body(-5.85, -3.4, -4.7, 0.2, PAD_Y + 1.9);
  m.set(e >= 3 ? COMMON.slate : s.roof).slab([-4.4, PAD_Y + 1.8, -3.6], [-4.4, PAD_Y + 1.8, 0.4], [-5.9, PAD_Y + 2.6, 0.4], [-5.9, PAD_Y + 2.6, -3.6], 0.12, [1, 1, 0]);
  m.set(s.door);
  for (const z of [-2.4, -0.8]) m.box(-4.72, PAD_Y, z - 0.45, -4.66, PAD_Y + 1.6, z + 0.45);
}

/** The bailey: a curtain wall with corner towers and a gatehouse of two drum towers at the front. */
function bailey(m: Mesher, s: Style, stone: RGB): void {
  const e = s.era;
  const B = 6.3;
  const T = 0.7;
  const H = e === 1 ? 2.6 : 3.0;
  const top = PAD_Y + H;
  const col = e === 1 ? s.timber : stone;
  const gx = 1.25;
  const runs: [number, number, number, number][] = [
    [-B, -B, B, -B],
    [-B, -B, -B, B],
    [B, -B, B, B],
    [-B, B, -gx, B],
    [gx, B, B, B],
  ];
  for (const [ax, az, bx, bz] of runs) {
    run(m, col, ax, az, bx, bz, T, top);
    if (e === 1) {
      stakeTips(m, s.timber, ax, az, bx, bz, top, 0.5);
    } else {
      // Merlons on the outer edge of the wall walk.
      const ox = ax === bx ? Math.sign(ax) * (T / 2 - 0.2) : 0;
      const oz = az === bz ? Math.sign(az) * (T / 2 - 0.2) : 0;
      merlons(m, tone(stone, 0.96), ax + ox, az + oz, bx + ox, bz + oz, top, 0.4, 0.95);
    }
  }
  if (e === 1) {
    // An earth bank at the foot of the palisade, inside.
    m.set(COMMON.soilLight);
    for (const [ax, az, bx, bz] of runs) {
      const ix = ax === bx ? -Math.sign(ax) * 0.6 : 0;
      const iz = az === bz ? -Math.sign(az) * 0.6 : 0;
      m.box(Math.min(ax, bx) + ix - (ax === bx ? 0.3 : 0), PAD_Y - 0.2, Math.min(az, bz) + iz - (az === bz ? 0.3 : 0), Math.max(ax, bx) + ix + (ax === bx ? 0.3 : 0), PAD_Y + 0.5, Math.max(az, bz) + iz + (az === bz ? 0.3 : 0));
    }
  }
  // Corner towers.
  const C = 6.15;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * C;
      const z = sz * C;
      if (e === 1) {
        m.set(s.timber).block(x, FOUNDATION, z, 1.5, top + 1.5 - FOUNDATION, 1.5);
        m.set(s.roof).cyl(x, z, top + 1.5, top + 2.6, 1.05, 0, 4, false, false, Math.PI / 4);
      } else {
        m.set(tone(stone, 0.94)).block(x, FOUNDATION, z, 1.6, top + 1.3 - FOUNDATION, 1.6);
        battlements(m, stone, x - 0.8, z - 0.8, x + 0.8, z + 0.8, top + 1.3, 0.34);
      }
    }
  }
  // The gatehouse: two towers and an arch over the way in, its doors standing open.
  for (const sx of [-1, 1]) {
    const x = sx * 1.9;
    if (e === 1) {
      m.set(s.timber).block(x, PAD_Y - 0.2, 6.0, 1.3, H + 1.9, 1.5);
      stakeTips(m, s.timber, x - 0.5, 6.7, x + 0.5, 6.7, top + 1.7, 0.5);
    } else {
      m.set(tone(stone, 0.97)).cyl(x, 6.0, FOUNDATION, top + 1.6, 0.9, 0.86, 10, true);
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * Math.PI * 2;
        m.set(stone).tbox(x + Math.sin(a) * 0.68, top + 1.6, 6.0 + Math.cos(a) * 0.68, 0.38, 0.42, 0.26, a);
      }
      m.set(COMMON.black);
      m.box(x - 0.08, PAD_Y + 2.0, 6.86, x + 0.08, PAD_Y + 2.9, 6.9);
    }
  }
  m.set(e === 1 ? s.timber : stone).box(-gx - 0.05, PAD_Y + 2.4, B - T / 2 - 0.25, gx + 0.05, top + 0.8, B + T / 2);
  if (e >= 2) merlons(m, stone, -gx, B + T / 2 - 0.2, gx, B + T / 2 - 0.2, top + 0.8, 0.36, 0.8);
  // The royal arms over the arch.
  m.player(0.9).box(-0.45, PAD_Y + 2.65, B + T / 2, 0.45, PAD_Y + 3.35, B + T / 2 + 0.04);
  m.set(COMMON.gold).box(-0.5, PAD_Y + 3.35, B + T / 2, 0.5, PAD_Y + 3.45, B + T / 2 + 0.05);
  m.set(s.door);
  m.tbox(-1.05, PAD_Y, B - T / 2 - 0.45, 1.0, 2.3, 0.1, 1.2);
  m.tbox(1.05, PAD_Y, B - T / 2 - 0.45, 1.0, 2.3, 0.1, -1.2);
  if (e >= 3) {
    // Guns on the wall walk either side of the gate.
    cannon(m, s, -3.8, 5.55, top - 0.2, 0);
    cannon(m, s, 3.8, 5.55, top - 0.2, 0);
  }
}

/** The keep: battered plinth, walls with pilasters and string courses, turrets, roof, beacon and banners. */
function keep(m: Mesher, s: Style, stone: RGB): void {
  const e = s.era;
  const K = KEEP_H;
  const z0 = KEEP_Z - K;
  const z1 = KEEP_Z + K;
  const y0 = PAD_Y + 1.0;
  m.set(tone(stone, 0.9)).frustum(0, KEEP_Z, FOUNDATION, y0, 2 * K + 0.7, 2 * K + 0.7, 2 * K + 0.25, 2 * K + 0.25);
  m.set(stone).box(-K, y0 - 0.05, z0, K, KEEP_TOP, z1);
  m.body(-K, z0, K, z1, KEEP_TOP);
  // Lead flats on the roof.
  m.set(COMMON.lead).box(-K + 0.3, KEEP_TOP, z0 + 0.3, K - 0.3, KEEP_TOP + 0.05, z1 - 0.3);
  // String courses.
  m.set(tone(stone, 0.88));
  for (const y of [PAD_Y + 5.0, PAD_Y + 8.8]) band(m, 0, KEEP_Z, 2 * K, 2 * K, y, y + 0.18, 0.06);
  // Pilasters, windows and slits on every face (the forebuilding covers the low front left).
  for (const f of [0, 1, 2, 3] as const) {
    onFace(m, 0, KEEP_Z, 2 * K, 2 * K, f, () => {
      m.set(tone(stone, 0.95));
      for (const u of [-1.2, 1.2]) m.box(u - 0.24, y0, -0.02, u + 0.24, KEEP_TOP - 0.3, 0.16);
      for (const u of [-2.4, 0, 2.4]) {
        m.set(COMMON.black);
        if (!(f === 0 && u < 0.6)) m.box(u - 0.1, PAD_Y + 2.6, -0.02, u + 0.1, PAD_Y + 3.6, 0.04);
        if (e >= 3) {
          windowAt(m, s, u, PAD_Y + 6.6, 0.7, 1.3);
          windowAt(m, s, u, PAD_Y + 10.4, 0.7, 1.3);
        } else if (e === 2) {
          // Paired round-headed lights.
          m.set(COMMON.black);
          for (const v of [-0.2, 0.2]) {
            m.box(u + v - 0.13, PAD_Y + 6.2, -0.02, u + v + 0.13, PAD_Y + 7.2, 0.04);
            m.box(u + v - 0.13, PAD_Y + 9.9, -0.02, u + v + 0.13, PAD_Y + 10.9, 0.04);
          }
          m.set(tone(stone, 0.85));
          m.box(u - 0.4, PAD_Y + 7.2, -0.02, u + 0.4, PAD_Y + 7.36, 0.06);
          m.box(u - 0.4, PAD_Y + 10.9, -0.02, u + 0.4, PAD_Y + 11.06, 0.06);
        } else {
          m.box(u - 0.1, PAD_Y + 6.4, -0.02, u + 0.1, PAD_Y + 7.3, 0.04);
          m.box(u - 0.1, PAD_Y + 10.0, -0.02, u + 0.1, PAD_Y + 10.9, 0.04);
        }
        // Only the centre opening has a clear view past the projecting turrets and royal standards.
        if (u === 0) m.arrowPort(e >= 3 ? 0.18 : e === 2 ? 0.2 : 0, PAD_Y + (e >= 3 ? 10.6 : e === 2 ? 10.4 : 10.45), e >= 3 ? 0.11 : 0.06);
      }
    });
  }
  // The forebuilding on the front left, and a stair up its right side to the first floor door.
  const fh = PAD_Y + 5.6;
  m.set(tone(stone, 0.95)).box(-2.4, FOUNDATION, z1 - 0.1, 0.4, fh, z1 + 1.5);
  m.body(-2.4, z1, 0.4, z1 + 1.5, fh);
  if (e >= 2) battlements(m, stone, -2.4, z1 - 0.1, 0.4, z1 + 1.5, fh, 0.36);
  else m.set(s.timber).box(-2.55, fh - 0.3, z1 - 0.1, 0.55, fh + 0.5, z1 + 1.65);
  onFace(m, -1.0, z1 + 0.7, 2.8, 1.6, 0, () => door(m, s, 0, PAD_Y, 1.9, 1.0));
  const n = 7;
  const sy = PAD_Y + 3.3;
  for (let i = 0; i < n; i++) {
    const x = 0.4 + (2.6 * (n - i)) / n;
    m.set(tone(stone, i % 2 === 0 ? 0.92 : 0.86)).box(0.4, PAD_Y - 0.2, z1 + 0.2, x, PAD_Y + ((sy - PAD_Y) * (i + 1)) / n, z1 + 1.3);
  }
  m.set(s.door).box(0.5, sy, z1 - 0.02, 1.4, sy + 1.9, z1 + 0.06);
  // Corner turrets: square, and the back right one round.
  for (const [x, z] of [
    [-K, z1],
    [K, z1],
    [-K, z0],
    [K, z0],
  ] as const) {
    const round = x > 0 && z < KEEP_Z && e >= 2;
    m.set(tone(stone, 0.97));
    if (round) m.cyl(x, z, y0, TURRET_TOP, 0.95, 0.92, 10, true);
    else m.block(x, y0, z, 1.6, TURRET_TOP - y0, 1.6);
    if (e === 1) {
      // Timber hoarding and a shingled cap.
      m.set(s.timber).block(x, TURRET_TOP - 0.6, z, 1.95, 0.75, 1.95);
      m.set(s.roof).cyl(x, z, TURRET_TOP + 0.15, TURRET_TOP + 1.6, 1.3, 0, 4, false, false, Math.PI / 4);
    } else if (e === 2) {
      if (round) {
        for (let i = 0; i < 6; i++) {
          const a = ((i + 0.5) / 6) * Math.PI * 2;
          m.set(stone).tbox(x + Math.sin(a) * 0.72, TURRET_TOP, z + Math.cos(a) * 0.72, 0.36, 0.4, 0.24, a);
        }
      } else battlements(m, stone, x - 0.8, z - 0.8, x + 0.8, z + 0.8, TURRET_TOP, 0.32);
    } else {
      // Lead ogee cupolas with gilded vanes.
      m.set(COMMON.lead).cyl(x, z, TURRET_TOP, TURRET_TOP + 0.35, 0.95, 1.0, 8, false);
      m.dome(x, z, TURRET_TOP + 0.35, 1.0, 1.2, 8, 3);
      m.cyl(x, z, TURRET_TOP + 1.45, TURRET_TOP + 2.2, 0.22, 0, 8, false);
      m.set(COMMON.gold).box(x - 0.03, TURRET_TOP + 2.1, z - 0.03, x + 0.03, TURRET_TOP + 2.8, z + 0.03);
      m.box(x - 0.3, TURRET_TOP + 2.55, z - 0.02, x + 0.05, TURRET_TOP + 2.75, z + 0.02);
    }
  }
  // The roof parapet: crenellated (timber hoarding in era 1).
  if (e === 1) {
    m.set(s.timber);
    m.box(-K - 0.3, KEEP_TOP - 0.5, z0 - 0.3, K + 0.3, KEEP_TOP + 0.8, z0 + 0.1);
    m.box(-K - 0.3, KEEP_TOP - 0.5, z1 - 0.1, K + 0.3, KEEP_TOP + 0.8, z1 + 0.3);
    m.box(-K - 0.3, KEEP_TOP - 0.5, z0 + 0.1, -K + 0.1, KEEP_TOP + 0.8, z1 - 0.1);
    m.box(K - 0.1, KEEP_TOP - 0.5, z0 + 0.1, K + 0.3, KEEP_TOP + 0.8, z1 - 0.1);
  } else {
    battlements(m, stone, -K, z0, K, z1, KEEP_TOP, 0.48);
  }
  // The beacon: an iron brazier on a stone pedestal in the middle of the roof.
  const [bx, by, bz] = KEEP_BEACON;
  m.set(tone(stone, 0.9)).block(bx, KEEP_TOP, bz, 1.2, 0.35, 1.2);
  brazier(m, s, bx, bz, KEEP_TOP + 0.35, by, 0.62);
  // The royal standard on the front left turret, and banners hung down the front face.
  flag(m, s, -K, z1, TURRET_TOP + (e >= 3 ? 1.2 : 0), e === 4 ? 4.4 : 3.6, 2.3, 1.45, 1);
  if (e === 4) flag(m, s, K, z1, TURRET_TOP + 1.2, 3.0, 1.6, 1.0, -1);
  const bTop = KEEP_TOP - 0.9;
  const bLow = PAD_Y + (e === 1 ? 8.0 : 6.8);
  const fz = z1 + 0.17;
  for (const u of [-1.9, 1.9]) {
    m.set(e === 1 ? s.timber : COMMON.gold).box(u - 0.62, bTop, fz - 0.05, u + 0.62, bTop + 0.1, fz + 0.05);
    m.sway = (_lx, ly) => 0.15 * Math.min(1, Math.max(0, (bTop - ly) / (bTop - bLow)));
    const strips = 3;
    for (let k = 0; k < strips; k++) {
      const ya = bTop - ((bTop - bLow) * k) / strips;
      const yb = bTop - ((bTop - bLow) * (k + 1)) / strips;
      m.player(k === strips - 1 ? 0.88 : 1).panel([u - 0.52, ya, fz], [u + 0.52, ya, fz], [u + 0.52, yb, fz], [u - 0.52, yb, fz], [0, 0, 1]);
    }
    m.set(e === 1 ? s.accent2 : COMMON.gold).panel([u - 0.52, bLow + 0.25, fz + 0.01], [u + 0.52, bLow + 0.25, fz + 0.01], [u + 0.52, bLow + 0.1, fz + 0.01], [u - 0.52, bLow + 0.1, fz + 0.01], [0, 0, 1]);
    m.sway = null;
  }
}

// ---------------------------------------------------------------------------------------------
// Castra Praetoria (Rome, 16 x 14): a walled legion camp. The porta praetoria at the front between two
// towers, corner towers, the via praetoria up to the principia (a columned headquarters on a podium),
// rows of barrack blocks (leather tents in era 1), and the legion's gilded eagle on a tall pole in
// front of the principia. Era 1 a turf rampart with a palisade, 2 stone walls with merlons and tile
// roofs, 3 brick with stone coping (the Renaissance camp), 4 travertine (rationalist Rome).
// ---------------------------------------------------------------------------------------------

/** The eagle on top of the aquila (model space): it glints when the legion musters. */
export const CASTRA_EAGLE: readonly [number, number, number] = [0, PAD_Y + 9.0, -1.15];
/** The porta praetoria's outer face (model z). */
export const CASTRA_GATE_Z = 6.6;

export function castraPraetoria(m: Mesher, so: Style, w: number, d: number): void {
  const s = styleOf('rome', so.era);
  const e = s.era;
  const hd = d / 2;
  pad(m, w, d, mix(s.ground, COMMON.dirt, e === 4 ? 0.1 : 0.3));
  const paving = e === 1 ? mix(COMMON.gravel, s.ground, 0.5) : mix(COMMON.paving, s.stone, 0.3);
  patch(m, -1.0, -2.0, 1.0, hd - 0.5, paving);
  patch(m, -6.7, -2.5, 6.7, -1.6, paving);
  camp(m, s);
  portaPraetoria(m, s);
  // Barrack blocks along the via (tents in era 1), and two more blocks at the back.
  for (const x of [-5.4, -3.2, 3.2, 5.4]) {
    if (e === 1) {
      for (const z of [3.7, 1.9, 0.1]) tent(m, x, z, 1.4, 1.5, 1.25, 0, mix(COMMON.canvas, s.wood, 0.45));
      continue;
    }
    barrackBlock(m, s, x, 1.9, 5.2, x > 0 ? 3 : 1);
  }
  for (const x of [-5.2, 5.2]) barrackBlock(m, s, x, -4.3, 2.8, x > 0 ? 3 : 1);
  principia(m, s);
  aquilaStandard(m, s);
  // Stores by the back blocks.
  amphora(m, -3.6, -3.4);
  amphora(m, -3.9, -3.0, 0.9);
  amphora(m, -3.4, -2.9, 0.95);
  sack(m, 3.6, -3.3, 0.3);
  sack(m, 3.9, -2.9, -0.2);
  if (e >= 3) barrel(m, s, 3.5, -4.2, 0.3, 0.8);
}

/** The camp wall: a turf rampart and palisade (era 1) or a wall, with corner towers. */
function camp(m: Mesher, s: Style): void {
  const e = s.era;
  const WX = 7.2;
  const WZ = 6.25;
  const T = 0.7;
  const H = e === 1 ? 2.4 : 3.0;
  const top = PAD_Y + H;
  const gx = 1.6;
  const col = e === 1 ? s.timber : e === 3 ? COMMON.brick : e === 4 ? s.wall : s.stone;
  const runs: [number, number, number, number][] = [
    [-WX, -WZ, WX, -WZ],
    [-WX, -WZ, -WX, WZ],
    [WX, -WZ, WX, WZ],
    [-WX, WZ, -gx, WZ],
    [gx, WZ, WX, WZ],
  ];
  for (const [ax, az, bx, bz] of runs) {
    run(m, col, ax, az, bx, bz, T, top);
    const ox = ax === bx ? Math.sign(ax) * (T / 2 - 0.2) : 0;
    const oz = az === bz ? Math.sign(az) * (T / 2 - 0.2) : 0;
    if (e === 1) {
      stakeTips(m, s.timber, ax, az, bx, bz, top, 0.55);
      // The turf rampart inside.
      const ix = ax === bx ? -Math.sign(ax) * 0.7 : 0;
      const iz = az === bz ? -Math.sign(az) * 0.7 : 0;
      m.set(tone(COMMON.lawn, 0.85)).box(Math.min(ax, bx) + ix - (ax === bx ? 0.35 : 0), PAD_Y - 0.2, Math.min(az, bz) + iz - (az === bz ? 0.35 : 0), Math.max(ax, bx) + ix + (ax === bx ? 0.35 : 0), PAD_Y + 0.9, Math.max(az, bz) + iz + (az === bz ? 0.35 : 0));
    } else if (e === 2) {
      merlons(m, tone(s.stone, 0.95), ax + ox, az + oz, bx + ox, bz + oz, top, 0.4, 1.0);
    } else {
      // Stone coping (era 3) or a travertine cornice (era 4).
      m.set(e === 3 ? s.stone : s.trim);
      m.box(Math.min(ax, bx) - (az === bz ? 0 : T / 2 + 0.05), top, Math.min(az, bz) - (az === bz ? T / 2 + 0.05 : 0), Math.max(ax, bx) + (az === bz ? 0 : T / 2 + 0.05), top + 0.18, Math.max(az, bz) + (az === bz ? T / 2 + 0.05 : 0));
    }
  }
  // Corner towers.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 6.95;
      const z = sz * 5.95;
      const tt = top + 1.6;
      if (e === 1) {
        // A timber tower: posts, a platform and a little tile roof.
        m.set(s.timber);
        for (const [px, pz] of [
          [-0.8, -0.8],
          [0.8, -0.8],
          [0.8, 0.8],
          [-0.8, 0.8],
        ] as const) m.block(x + px, PAD_Y - 0.3, z + pz, 0.2, tt - PAD_Y + 1.2, 0.2);
        m.set(s.wood).block(x, tt - 0.15, z, 1.9, 0.18, 1.9);
        m.set(s.timber).box(x - 0.95, tt, z - 0.95, x + 0.95, tt + 0.55, z + 0.95);
        m.set(s.roof).cyl(x, z, tt + 1.0, tt + 1.8, 1.3, 0, 4, false, true, Math.PI / 4);
        continue;
      }
      m.set(e === 3 ? tone(COMMON.brick, 0.95) : tone(col, 0.95)).block(x, FOUNDATION, z, 1.9, tt - FOUNDATION, 1.9);
      m.set(COMMON.black);
      m.box(x - 0.15, tt - 1.2, z + sz * 0.95 - 0.02, x + 0.15, tt - 0.5, z + sz * 0.95 + 0.02);
      if (e === 4) {
        m.set(s.trim).box(x - 1.0, tt, z - 1.0, x + 1.0, tt + 0.35, z + 1.0);
      } else {
        m.set(s.stone).box(x - 1.0, tt, z - 1.0, x + 1.0, tt + 0.12, z + 1.0);
        m.set(s.roof).cyl(x, z, tt + 0.12, tt + 1.2, 1.32, 0, 4, false, true, Math.PI / 4);
      }
    }
  }
}

/** The porta praetoria: two arched passages between two towers, a gallery over them and the vexilla. */
function portaPraetoria(m: Mesher, s: Style): void {
  const e = s.era;
  const zf = CASTRA_GATE_Z - 0.05;
  const zb = 5.4;
  const gt = PAD_Y + (e === 1 ? 3.6 : 4.2);
  const col = e === 1 ? s.timber : e === 3 ? COMMON.brick : e === 4 ? s.wall : s.stone;
  // The gate block with two passages (dark arches: a dark rod's caps show the round heads on both faces).
  m.set(col).box(-1.62, FOUNDATION, zb, 1.62, gt, zf);
  m.body(-1.62, zb, 1.62, zf, gt);
  m.set(COMMON.black);
  for (const u of [-0.72, 0.72]) {
    m.box(u - 0.5, PAD_Y - 0.02, zb - 0.02, u + 0.5, PAD_Y + 1.95, zf + 0.02);
    m.rod([u, PAD_Y + 1.95, zb - 0.03], [u, PAD_Y + 1.95, zf + 0.03], 0.5, 8);
  }
  if (e >= 2) {
    // Dressed stone arch rings and the dedication plaque.
    m.set(e === 3 ? s.stone : s.trim);
    for (const u of [-0.72, 0.72]) m.box(u - 0.62, PAD_Y + 2.45, zf, u + 0.62, PAD_Y + 2.6, zf + 0.06);
    m.set(s.trim).box(-1.1, PAD_Y + 2.75, zf, 1.1, PAD_Y + 3.3, zf + 0.05);
    m.set(e === 4 ? s.door : s.accent).box(-0.9, PAD_Y + 2.9, zf + 0.04, 0.9, PAD_Y + 3.15, zf + 0.07);
    // The gallery: a row of small arched windows.
    m.set(COMMON.black);
    for (let i = 0; i < 4; i++) m.box(-1.2 + i * 0.8 - 0.18, PAD_Y + 3.45, zf - 0.02, -1.2 + i * 0.8 + 0.18, gt - 0.2, zf + 0.04);
    if (e === 2) merlons(m, tone(s.stone, 0.95), -1.6, zf - 0.2, 1.6, zf - 0.2, gt, 0.38, 0.75);
    else m.set(e === 3 ? s.stone : s.trim).box(-1.7, gt, zb - 0.05, 1.7, gt + 0.2, zf + 0.06);
  } else {
    stakeTips(m, s.timber, -1.6, zf - 0.3, 1.6, zf - 0.3, gt, 0.5);
  }
  // The gate towers, with a vexillum on each.
  for (const sx of [-1, 1]) {
    const x = sx * 2.35;
    const tt = gt + 1.0;
    m.set(e === 3 ? tone(COMMON.brick, 0.95) : tone(col, 0.96)).block(x, FOUNDATION, 5.9, 1.5, tt - FOUNDATION, 2.0);
    m.body(x - 0.75, 4.9, x + 0.75, 6.9, tt);
    m.set(COMMON.black).box(x - 0.15, tt - 1.3, 6.88, x + 0.15, tt - 0.5, 6.92);
    if (e === 2 || e === 3) {
      m.set(s.stone).box(x - 0.82, tt, 4.85, x + 0.82, tt + 0.12, 6.95);
      m.set(s.roof).cyl(x, 5.9, tt + 0.12, tt + 1.1, 1.2, 0, 4, false, true, Math.PI / 4);
    } else if (e === 4) {
      m.set(s.trim).box(x - 0.8, tt, 4.88, x + 0.8, tt + 0.3, 6.92);
    } else {
      stakeTips(m, s.timber, x - 0.6, 6.7, x + 0.6, 6.7, tt, 0.45);
    }
    flag(m, s, x - sx * 0.35, 5.0, e === 2 || e === 3 ? tt + 0.4 : tt, 2.6, 0.75, 0.55, sx > 0 ? -1 : 1);
  }
}

/** A barrack block of `len` m along z at (x, z), its contubernia doors on face `f` (toward the via). */
function barrackBlock(m: Mesher, s: Style, x: number, z: number, len: number, f: 1 | 3): void {
  const e = s.era;
  hall(m, s, x, z, 1.5, len, 2.0, { roof: e === 4 ? 'flat' : 'tile', ov: 0.22, door: false, windows: false, ridgeX: false, plinth: 0.15, rise: e === 4 ? undefined : 0.6, frame: false });
  onFace(m, x, z, 1.5, len, f, (half) => {
    const n = Math.max(2, Math.round((half * 2) / 1.25));
    for (let i = 0; i < n; i++) {
      const u = -half + ((i + 0.5) * half * 2) / n;
      m.set(s.door).box(u - 0.22, PAD_Y + 0.15, -0.02, u + 0.22, PAD_Y + 1.6, 0.05);
      if (e >= 2 && e <= 3) m.set(s.trim).box(u - 0.3, PAD_Y + 1.6, -0.02, u + 0.3, PAD_Y + 1.72, 0.07);
    }
  });
}

/** The principia: a hall on a podium behind a column porch, its gable a pediment over the via. */
function principia(m: Mesher, s: Style): void {
  const e = s.era;
  const top = PAD_Y + 0.55;
  m.set(e === 1 ? tone(s.stone, 0.95) : s.stone).box(-2.95, FOUNDATION, -5.75, 2.95, top, -2.3);
  m.body(-2.95, -5.75, 2.95, -2.3, top + 3.4);
  steps(m, s.stone, -1.5, 1.5, -2.3, -1.85, PAD_Y, top, 3);
  const h = 3.4;
  const y1 = top + h;
  m.set(s.wall).box(-2.5, top - 0.05, -5.6, 2.5, y1, -3.55);
  // The doorway, and the dado of the Roman wall.
  m.set(s.door).box(-0.6, top, -3.56, 0.6, top + 2.5, -3.5);
  m.set(e === 1 ? s.timber : s.trim).box(-0.75, top + 2.5, -3.56, 0.75, top + 2.7, -3.48);
  if (e <= 3) m.set(e === 2 ? COMMON.pompeian : tone(s.stone, 0.95)).box(-2.52, top, -5.62, 2.52, top + 0.65, -3.53);
  // The porch.
  const colC = e === 1 ? s.timber : e === 4 ? s.wall : s.trim;
  for (let i = 0; i < 4; i++) {
    const x = -2.0 + (4.0 * i) / 3;
    if (e === 4) m.set(colC).block(x, top, -2.75, 0.36, h, 0.36);
    else column(m, s, x, -2.75, top, h, 0.16, colC);
  }
  m.set(e === 1 ? s.timber : s.trim).box(-2.55, y1, -5.62, 2.55, y1 + 0.35, -2.5);
  if (e === 4) {
    m.set(s.trim).box(-2.7, y1 + 0.35, -5.75, 2.7, y1 + 0.6, -2.4);
    return;
  }
  tileRoof(m, s, 0, -4.05, 5.1, 3.2, y1 + 0.35, 1.0, 0.2, false, e === 1 ? s.wall : s.trim);
  // A gilt acroterion over the pediment.
  m.set(COMMON.gold).cyl(0, -2.42, y1 + 1.3, y1 + 1.75, 0.16, 0, 5, false);
}

/** The aquila: a tall pole with phalerae, the SPQR tablet, the legion's vexillum, a wreath and the gilded eagle. */
function aquilaStandard(m: Mesher, s: Style): void {
  const [x, top, z] = CASTRA_EAGLE;
  const pole = top - 0.35;
  m.set(s.stone).block(x, PAD_Y - 0.2, z, 0.7, 0.75, 0.7);
  m.set(s.trim).block(x, PAD_Y + 0.55, z, 0.8, 0.12, 0.8);
  m.set(s.timber).cyl(x, z, PAD_Y + 0.6, pole, 0.08, 0.06, 6, false);
  // Phalerae: gilt discs down the pole.
  m.set(COMMON.gold);
  for (const y of [3.0, 3.6, 4.2]) m.rod([x, PAD_Y + y, z + 0.06], [x, PAD_Y + y, z + 0.12], 0.17, 8);
  // The SPQR tablet.
  m.set(s.accent).box(x - 0.42, PAD_Y + 4.8, z + 0.07, x + 0.42, PAD_Y + 5.3, z + 0.12);
  m.set(COMMON.gold).box(x - 0.47, PAD_Y + 4.75, z + 0.05, x + 0.47, PAD_Y + 4.82, z + 0.13);
  m.box(x - 0.47, PAD_Y + 5.28, z + 0.05, x + 0.47, PAD_Y + 5.35, z + 0.13);
  // The legion's vexillum in the owner's colour, hung from a crossbar.
  const vy = PAD_Y + 7.0;
  m.set(s.timber).box(x - 0.6, vy, z - 0.03, x + 0.6, vy + 0.08, z + 0.03);
  m.sway = (_lx, ly) => 0.5 * Math.min(1, Math.max(0, (vy - ly) / 1.1));
  for (let k = 0; k < 3; k++) {
    const ya = vy - (k * 1.1) / 3;
    const yb = vy - ((k + 1) * 1.1) / 3;
    m.player(1).panel([x - 0.5, ya, z + 0.04], [x + 0.5, ya, z + 0.04], [x + 0.5, yb, z + 0.04], [x - 0.5, yb, z + 0.04], [0, 0, 1]);
  }
  m.set(s.accent2).panel([x - 0.5, vy - 1.1, z + 0.05], [x + 0.5, vy - 1.1, z + 0.05], [x + 0.5, vy - 1.22, z + 0.05], [x - 0.5, vy - 1.22, z + 0.05], [0, 0, 1]);
  m.sway = null;
  // The wreath: a gilt ring of leaves.
  m.set(COMMON.gold);
  const wy = PAD_Y + 7.9;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = ((i + 1) / 8) * Math.PI * 2;
    m.beam([x + Math.sin(a) * 0.38, wy + Math.cos(a) * 0.38, z], [x + Math.sin(b) * 0.38, wy + Math.cos(b) * 0.38, z], 0.1);
  }
  // The eagle: on a gilt orb, wings raised and spread, head turned.
  m.cyl(x, z, pole, pole + 0.2, 0.16, 0.16, 8);
  m.set(COMMON.gold).block(x, pole + 0.2, z, 0.26, 0.5, 0.36);
  m.beam([x, top + 0.3, z + 0.12], [x + 0.08, top + 0.55, z + 0.28], 0.13);
  m.set(tone(COMMON.gold, 1.12));
  for (const sx of [-1, 1]) {
    m.beam([x + sx * 0.1, top + 0.15, z], [x + sx * 0.55, top + 0.55, z - 0.04], 0.16);
    m.beam([x + sx * 0.55, top + 0.55, z - 0.04], [x + sx * 0.95, top + 1.0, z - 0.08], 0.11);
  }
  m.set(tone(COMMON.gold, 0.9)).beam([x, top + 0.05, z - 0.15], [x, top - 0.1, z - 0.45], 0.14);
  // Laurel at its feet.
  const l = m.layer;
  m.layer = Layer.Prop;
  m.set(COMMON.olive).block(x, PAD_Y + 0.67, z, 0.5, 0.12, 0.5);
  m.layer = l;
}
