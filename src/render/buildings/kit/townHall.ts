// Town Hall models (docs/TECH.md 22.4; play-test round 10): the biggest building of each nation and art
// era, grown with its city's level and dressed up in the later age of an era. Level 1 is the hall and yard;
// 2 adds its outbuildings; 3 raises it (a taller keep or roof, a lookout or tower); 4 walls a forecourt
// with a gate (or crowns the old enclosure with a gatehouse); 5 adds corner towers flying the owner's
// colours. The ornate look (the Classical, Gunpowder, Industrial and Information ages: the later age of
// each era) adds gold, a band of the nation's colour and a pair of nation ornaments by the way in. Every
// level stays inside the 12 by 12 m footprint: it grows upward and fills the yard. Hearth smoke rises
// from the hall's ridge vent or chimneys (a castle keep has none) at every level.

import type { RGB } from '../../world/palette';
import type { Mesher } from './Mesher';
import { banner, type BannerKind, chimney, curvedRoof, facade, gableRoof, hall, hearth, onFace, pad, PAD_Y, patch, plinthOf, roofVent, tileRoof, wallTopOf } from './parts';
import { battlements, clockFace, column, domeOnDrum, ishigaki, minaret, obelisk, palm, pylon, roundhouse, torii, yardTree } from './forms';
import { ringBand, steps } from './monuments';
import { cart, fence, hayBale, lantern, sack } from './props';
import { amphora, aquila, cypress, equestrian } from './rome';
import { COMMON, tone, type Style } from './style';

/** Below-ground start for foundations of custom blocks. */
const FOUNDATION_Y = -3;
/** Forecourt walls: centre line in from the footprint edge, and thickness (m). */
const WALL_AT = 5.58;
const WALL_T = 0.34;
/** Front corner towers (level 5): centre and side (m). */
const TOWER_AT = 4.85;
const TOWER_S = 1.4;

/**
 * The Town Hall of `s.nation` in its art era at city `lv` (1 to 5); `orn` in the later age of the era.
 */
export function townHall(m: Mesher, s: Style, w: number, d: number, lv: number, orn: boolean, palace = false): void {
  const level = Math.max(1, Math.min(5, Math.round(lv)));
  const hw = w / 2;
  const hd = d / 2;
  if (s.nation === 'rome') {
    if (s.era === 1) romeEarly(m, s, hw, hd, level, orn);
    else if (s.era === 2) romeForum(m, s, hw, hd, level, orn);
    else if (s.era === 3) romePalazzo(m, s, hw, hd, level, orn);
    else romeModern(m, s, hw, hd, level, orn);
    return;
  }
  pad(m, w, d, s.ground);
  if (s.nation === 'japan') {
    if (s.era === 1) japanEarly(m, s, hw, hd, level, orn);
    else if (s.era === 4) japanModern(m, s, hw, hd, level, orn);
    else japanKeep(m, s, hd, level, orn, palace);
  } else if (s.nation === 'egypt') {
    if (s.era === 1) egyptEarly(m, s, hw, hd, level, orn);
    else if (s.era === 4) egyptModern(m, s, hw, hd, level, orn);
    else egyptPalace(m, s, hw, hd, level, orn);
  } else if (s.era === 1) englandEarly(m, s, hw, hd, level, orn);
  else if (s.era === 2) englandKeep(m, s, level, orn);
  else if (s.era === 3) englandGeorgian(m, s, hw, hd, level, orn);
  else englandModern(m, s, hw, hd, level, orn);
}

// ---------------------------------------------------------------------------------------------
// Growth parts: forecourt walls, gate piers, corner towers, the main banner and the ornate touches.
// ---------------------------------------------------------------------------------------------

type WallKind = 'palisade' | 'plaster' | 'mud' | 'crenel' | 'brick' | 'rail' | 'stucco' | 'balustrade';

/** The forecourt wall of a nation and era. */
function wallKind(s: Style): WallKind {
  if (s.era === 4) return 'rail';
  switch (s.nation) {
    case 'japan':
      return s.era === 1 ? 'palisade' : 'plaster';
    case 'egypt':
      return s.era === 1 ? 'mud' : 'crenel';
    case 'england':
      return s.era === 1 ? 'palisade' : s.era === 2 ? 'crenel' : 'brick';
    default:
      return s.era === 3 ? 'balustrade' : 'stucco';
  }
}

const WALL_H: Record<WallKind, number> = { palisade: 1.8, plaster: 1.6, mud: 1.7, crenel: 2.0, brick: 1.3, rail: 1.1, stucco: 1.6, balustrade: 1.1 };

/** One straight forecourt wall run from (ax, az) to (bx, bz) along x or z (centre line). */
function wallRun(m: Mesher, s: Style, ax: number, az: number, bx: number, bz: number): void {
  const kind = wallKind(s);
  const h = WALL_H[kind];
  if (kind === 'palisade') {
    fence(m, s, [ax, az, bx, bz], 'palisade', h - 0.25);
    return;
  }
  const t = WALL_T / 2;
  const x0 = Math.min(ax, bx) - t;
  const x1 = Math.max(ax, bx) + t;
  const z0 = Math.min(az, bz) - t;
  const z1 = Math.max(az, bz) + t;
  const alongX = x1 - x0 >= z1 - z0;
  // The cap overhangs across the wall only.
  const cx = alongX ? 0 : 0.1;
  const cz = alongX ? 0.1 : 0;
  const y0 = PAD_Y;
  const len = alongX ? x1 - x0 : z1 - z0;
  /** Blocks spaced along the run (merlons, piers, balusters, railing posts). */
  const along = (step: number, size: number, ya: number, yb: number): void => {
    const n = Math.max(1, Math.floor(len / step));
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const px = alongX ? x0 + (x1 - x0) * f : (x0 + x1) / 2;
      const pz = alongX ? (z0 + z1) / 2 : z0 + (z1 - z0) * f;
      m.block(px, ya, pz, alongX ? size : x1 - x0, yb - ya, alongX ? z1 - z0 : size);
    }
  };
  switch (kind) {
    case 'plaster':
      // Dobei: a stone footing, white plaster and a dark tiled cap.
      m.set(s.stone).box(x0 - 0.03, y0 - 0.3, z0 - 0.03, x1 + 0.03, y0 + 0.4, z1 + 0.03);
      m.set(s.wall).box(x0, y0 + 0.4, z0, x1, y0 + h - 0.2, z1);
      m.set(s.roof).box(x0 - cx, y0 + h - 0.2, z0 - cz, x1 + cx, y0 + h - 0.06, z1 + cz);
      m.set(s.roofEdge).box(x0 + cz * 0.5, y0 + h - 0.06, z0 + cx * 0.5, x1 - cz * 0.5, y0 + h + 0.04, z1 - cx * 0.5);
      return;
    case 'mud':
      m.set(s.wall2).box(x0, y0 - 0.3, z0, x1, y0 + h, z1);
      m.set(tone(s.wall2, 0.9)).box(x0 - cx * 0.5, y0 + h - 0.15, z0 - cz * 0.5, x1 + cx * 0.5, y0 + h + 0.05, z1 + cz * 0.5);
      return;
    case 'crenel': {
      const col = s.nation === 'egypt' ? s.wall2 : s.stone;
      m.set(col).box(x0, y0 - 0.3, z0, x1, y0 + h, z1);
      m.set(tone(col, 0.95));
      along(0.8, 0.38, y0 + h, y0 + h + 0.4);
      return;
    }
    case 'brick':
      // Red brick with stone coping and piers.
      m.set(s.wall).box(x0, y0 - 0.3, z0, x1, y0 + h, z1);
      m.set(s.stone).box(x0 - cx * 0.6, y0 + h, z0 - cz * 0.6, x1 + cx * 0.6, y0 + h + 0.12, z1 + cz * 0.6);
      m.set(tone(s.wall, 0.92));
      along(2.4, 0.5, y0 - 0.3, y0 + h + 0.3);
      return;
    case 'rail':
      // A low stone wall with a metal railing.
      m.set(s.stone).box(x0, y0 - 0.3, z0, x1, y0 + 0.5, z1);
      m.set(s.metal);
      along(0.7, 0.06, y0 + 0.5, y0 + h);
      m.box(x0 + cz * 1.2, y0 + h - 0.06, z0 + cx * 1.2, x1 - cz * 1.2, y0 + h, z1 - cx * 1.2);
      return;
    case 'stucco':
      // Tufa (era 1) or stucco on a stone footing (era 2), with a tile cap.
      m.set(s.stone).box(x0 - 0.03, y0 - 0.3, z0 - 0.03, x1 + 0.03, y0 + 0.35, z1 + 0.03);
      m.set(s.era === 1 ? tone(s.stone, 1.06) : s.wall).box(x0, y0 + 0.35, z0, x1, y0 + h - 0.16, z1);
      m.set(s.roof).box(x0 - cx, y0 + h - 0.16, z0 - cz, x1 + cx, y0 + h, z1 + cz);
      return;
    case 'balustrade':
      m.set(s.stone).box(x0, y0 - 0.3, z0, x1, y0 + 0.25, z1);
      m.set(s.trim);
      along(0.45, 0.16, y0 + 0.25, y0 + h - 0.15);
      m.box(x0 - cx * 0.4, y0 + h - 0.15, z0 - cz * 0.4, x1 + cx * 0.4, y0 + h, z1 + cz * 0.4);
      return;
  }
}

/** Gate piers either side of a gap `gate` wide (half width) at z; gold knobs in the ornate age. */
function gatePiers(m: Mesher, s: Style, gate: number, z: number, orn: boolean): void {
  const kind = wallKind(s);
  const h = WALL_H[kind] + 0.7;
  for (const sx of [-1, 1]) {
    const x = sx * (gate + 0.28);
    if (kind === 'palisade') {
      m.set(orn ? s.accent : s.timber).cyl(x, z, PAD_Y - 0.3, PAD_Y + h, 0.22, 0.2, 6);
      m.set(orn ? COMMON.gold : s.timber).cyl(x, z, PAD_Y + h, PAD_Y + h + 0.35, 0.2, 0, 6);
      continue;
    }
    const col = kind === 'brick' ? tone(s.wall, 0.92) : kind === 'plaster' || kind === 'mud' ? s.wall2 : s.stone;
    m.set(col).block(x, PAD_Y - 0.3, z, 0.56, h + 0.3, 0.56);
    m.set(tone(col, 0.9)).block(x, PAD_Y + h, z, 0.68, 0.14, 0.68);
    if (orn) m.set(COMMON.gold).block(x, PAD_Y + h + 0.14, z, 0.3, 0.32, 0.3);
    else m.set(tone(col, 0.85)).cyl(x, z, PAD_Y + h + 0.14, PAD_Y + h + 0.5, 0.24, 0, 4, false, false, Math.PI / 4);
  }
}

interface Court {
  /** Where the left and right side walls start (z); NaN leaves that side open. */
  zl: number;
  zr: number;
  /** Half width of the gateway in the front wall. */
  gate: number;
  /** Gate piers (false when the layout has its own gate). */
  piers?: boolean;
  /** A back wall too (a castle bailey). */
  back?: boolean;
}

/** Level 4: walls round the front yard (sides from zl and zr to the front, the front with a gateway). */
function forecourt(m: Mesher, s: Style, c: Court, orn: boolean): void {
  const X = WALL_AT;
  const Z = WALL_AT;
  const piers = c.piers ?? true;
  const g = c.gate + (piers ? 0.28 : 0);
  if (!Number.isNaN(c.zl)) wallRun(m, s, -X, c.zl, -X, Z);
  if (!Number.isNaN(c.zr)) wallRun(m, s, X, c.zr, X, Z);
  wallRun(m, s, -X, Z, -g, Z);
  wallRun(m, s, g, Z, X, Z);
  if (c.back === true) wallRun(m, s, -X, -Z, X, -Z);
  if (piers) gatePiers(m, s, c.gate, Z, orn);
}

/**
 * A corner tower at (x, z), `size` square at the foot and `h` tall, in the nation's and era's style: a
 * timber watchtower (era 1), a white-walled yagura, a battered mudbrick or stone tower, a domed round
 * tower, a battlemented keep tower, a brick pavilion or a stucco tower under a tile pyramid; a concrete
 * pavilion in the modern era. Gold finial when ornate, a pennant (nobori) on top with `flag`. Returns its top.
 */
function turret(m: Mesher, s: Style, x: number, z: number, size: number, h: number, orn: boolean, flag: boolean): number {
  const hs = size / 2;
  const y0 = PAD_Y;
  let top: number;
  m.body(x - hs, z - hs, x + hs, z + hs, y0 + h * 0.75);
  if (s.era === 4) {
    m.set(s.wall2).box(x - hs, y0 - 0.3, z - hs, x + hs, y0 + h, z + hs);
    m.set(s.glass);
    onFace(m, x, z, size, size, 0, () => m.box(-hs * 0.6, y0 + h * 0.55, -0.02, hs * 0.6, y0 + h - 0.5, 0.04));
    m.set(s.trim).box(x - hs - 0.06, y0 + h, z - hs - 0.06, x + hs + 0.06, y0 + h + 0.22, z + hs + 0.06);
    top = y0 + h + 0.22;
  } else if (s.era === 1 && s.nation !== 'egypt') {
    // Timber watchtower: four braced posts, a railed platform and a small thatch or tile roof.
    const py = y0 + h - 1.7;
    const p = hs - 0.1;
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(x + sx * p, y0 - 0.3, z + sz * p, 0.16, py + 1.3 - y0 + 0.3, 0.16);
    m.beam([x - p, y0 + 0.2, z + p], [x + p, py - 0.15, z + p], 0.07);
    m.beam([x + p, y0 + 0.2, z - p], [x + p, py - 0.15, z + p], 0.07);
    m.beam([x - p, y0 + 0.2, z - p], [x - p, py - 0.15, z + p], 0.07);
    m.set(s.wood).box(x - hs - 0.1, py, z - hs - 0.1, x + hs + 0.1, py + 0.14, z + hs + 0.1);
    m.set(s.timber);
    m.box(x - hs - 0.08, py + 0.7, z + hs + 0.02, x + hs + 0.08, py + 0.8, z + hs + 0.1);
    m.box(x - hs - 0.08, py + 0.7, z - hs - 0.1, x + hs + 0.08, py + 0.8, z - hs - 0.02);
    m.box(x - hs - 0.1, py + 0.7, z - hs - 0.08, x - hs - 0.02, py + 0.8, z + hs + 0.08);
    m.box(x + hs + 0.02, py + 0.7, z - hs - 0.08, x + hs + 0.1, py + 0.8, z + hs + 0.08);
    const tile = s.roofKind === 'tile';
    top = gableRoof(m, x, z, size, size, py + 1.3, 0.9, 0.25, true, s.roof, s.roofEdge, s.wall, tile ? 0.12 : 0.3, tile ? 4 : 0, tile ? 'tile' : 'thatch');
  } else if (s.nation === 'japan') {
    // Sumi-yagura: a stone footing, white walls over a dark skirt, small windows and a curved roof.
    const wy = y0 + 0.7;
    const wt = y0 + h - 1.0;
    m.set(s.stone).box(x - hs - 0.05, y0 - 0.5, z - hs - 0.05, x + hs + 0.05, wy, z + hs + 0.05);
    m.set(s.wall).box(x - hs + 0.05, wy, z - hs + 0.05, x + hs - 0.05, wt, z + hs - 0.05);
    m.set(s.timber).box(x - hs + 0.02, wy, z - hs + 0.02, x + hs - 0.02, wy + 0.45, z + hs - 0.02);
    m.set(s.glass);
    for (const f of [0, 1, 2, 3] as const) onFace(m, x, z, size - 0.1, size - 0.1, f, () => m.box(-0.18, wt - 0.75, -0.02, 0.18, wt - 0.4, 0.03));
    top = curvedRoof(m, s, x, z, size - 0.1, size - 0.1, wt, 0.9, 0.25, false, false, s.wall);
  } else if (s.nation === 'egypt') {
    if (s.era === 3) {
      // A round tower under a lead dome.
      m.set(s.wall).cyl(x, z, y0 - 0.3, y0 + h, hs, hs * 0.92, 10);
      m.set(s.trim).cyl(x, z, y0 + h - 0.15, y0 + h + 0.05, hs + 0.06, hs + 0.06, 10);
      m.set(s.glass);
      onFace(m, x, z, size, size, 0, () => m.box(-0.14, y0 + h * 0.6, -0.08, 0.14, y0 + h * 0.6 + 0.6, 0.01));
      m.set(COMMON.lead).dome(x, z, y0 + h + 0.05, hs * 0.95, hs * 1.05, 10, 3);
      top = y0 + h + 0.05 + hs * 1.05;
      m.set(COMMON.gold).cyl(x, z, top - 0.05, top + 0.45, 0.06, 0, 5);
      top += 0.45;
    } else {
      // A battered tower of mudbrick (era 1) or stone with merlons (era 2).
      const col = s.era === 1 ? s.wall2 : s.stone;
      const k = 0.84;
      m.set(col).frustum(x, z, y0 - 0.3, y0 + h, size, size, size * k, size * k);
      m.set(tone(col, 0.92)).frustum(x, z, y0 + h, y0 + h + 0.3, size * k, size * k, size * 0.9, size * 0.9);
      m.set(s.accent).box(x - hs * 0.6, y0 + h * 0.72, z + hs * k + 0.0, x + hs * 0.6, y0 + h * 0.78, z + hs * k + 0.05);
      top = y0 + h + 0.3;
      if (s.era === 2) {
        battlements(m, tone(col, 0.96), x - hs * 0.9, z - hs * 0.9, x + hs * 0.9, z + hs * 0.9, top, 0.26);
        top += 0.29;
      }
    }
  } else if (s.nation === 'england') {
    if (s.era === 2) {
      // A square stone tower with arrow slits and battlements.
      m.set(s.stone).box(x - hs, y0 - 0.3, z - hs, x + hs, y0 + h, z + hs);
      m.set(tone(s.stone, 0.9)).box(x - hs - 0.06, y0 + h - 0.12, z - hs - 0.06, x + hs + 0.06, y0 + h, z + hs + 0.06);
      m.set(COMMON.black);
      for (const f of [0, 1, 2, 3] as const) onFace(m, x, z, size, size, f, () => m.box(-0.05, y0 + h * 0.45, -0.02, 0.05, y0 + h * 0.45 + 0.7, 0.03));
      battlements(m, s.stone, x - hs, z - hs, x + hs, z + hs, y0 + h, 0.3);
      top = y0 + h + 0.33;
    } else {
      // A brick pavilion with stone quoins and a slate pyramid.
      m.set(s.wall).box(x - hs, y0 - 0.3, z - hs, x + hs, y0 + h, z + hs);
      m.set(s.stone);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(x + sx * (hs - 0.08), y0, z + sz * (hs - 0.08), 0.2, h, 0.2);
      m.box(x - hs - 0.08, y0 + h - 0.16, z - hs - 0.08, x + hs + 0.08, y0 + h, z + hs + 0.08);
      m.set(s.glass);
      for (const f of [0, 1, 2, 3] as const) onFace(m, x, z, size, size, f, () => m.box(-0.2, y0 + h * 0.5, -0.02, 0.2, y0 + h * 0.5 + 0.9, 0.03));
      m.set(s.roof).cyl(x, z, y0 + h, y0 + h + 1.2, (hs + 0.1) * Math.SQRT2, 0, 4, false, false, Math.PI / 4);
      top = y0 + h + 1.2;
    }
  } else {
    // Rome: stucco on a stone plinth, a cornice and a tile pyramid (with a small lantern in era 3).
    m.set(s.stone).box(x - hs - 0.05, y0 - 0.3, z - hs - 0.05, x + hs + 0.05, y0 + 0.5, z + hs + 0.05);
    m.set(s.wall).box(x - hs, y0 + 0.5, z - hs, x + hs, y0 + h, z + hs);
    m.set(s.trim).box(x - hs - 0.08, y0 + h - 0.18, z - hs - 0.08, x + hs + 0.08, y0 + h, z + hs + 0.08);
    m.set(s.glass);
    for (const f of [0, 1, 2, 3] as const) onFace(m, x, z, size, size, f, () => m.box(-0.18, y0 + h * 0.6, -0.02, 0.18, y0 + h * 0.6 + 0.75, 0.03));
    m.set(s.roof).cyl(x, z, y0 + h, y0 + h + 0.8, (hs + 0.1) * Math.SQRT2, 0, 4, false, false, Math.PI / 4);
    top = y0 + h + 0.8;
    if (s.era === 3) {
      m.set(s.trim).box(x - 0.22, top - 0.35, z - 0.22, x + 0.22, top + 0.2, z + 0.22);
      m.set(COMMON.lead).dome(x, z, top + 0.2, 0.26, 0.3, 6, 2);
      top += 0.5;
    }
  }
  if (orn) {
    m.set(COMMON.gold).cyl(x, z, top - 0.05, top + 0.5, 0.08, 0, 5);
    m.block(x, top + 0.05, z, 0.18, 0.16, 0.18);
    top += 0.5;
  }
  if (flag) {
    const kind: BannerKind = s.nation === 'japan' ? 'nobori' : 'pennant';
    banner(m, s, x, z, top - 0.1, 2.0, kind === 'nobori' ? 0.55 : 0.9, kind === 'nobori' ? 1.3 : 0.55, kind, x > 0 ? -1 : 1);
  }
  return top;
}

/** Level 5: towers at both front corners (inside the forecourt walls' corners). */
function cornerTowers(m: Mesher, s: Style, h: number, orn: boolean): void {
  for (const sx of [-1, 1]) turret(m, s, sx * TOWER_AT, TOWER_AT, TOWER_S, h, orn, true);
}

/**
 * The tall banner at a front corner (`sx` side): at the corner up to level 3, a little in for the
 * forecourt walls at level 4 and clear of the corner towers at level 5.
 */
function cornerBanner(m: Mesher, s: Style, lv: number, sx: 1 | -1, poleH: number, fw: number, fh: number): void {
  const at = lv >= 5 ? 3.95 : lv >= 4 ? 4.7 : 5.4;
  banner(m, s, sx * at, at, PAD_Y, poleH, fw, fh, 'flag', sx > 0 ? -1 : 1);
}

/** The ornate age's band of the nation's colour round a w by d block at y. */
function accentBand(m: Mesher, col: RGB, cx: number, cz: number, w: number, d: number, y: number): void {
  m.set(col).box(cx - w / 2 - 0.05, y, cz - d / 2 - 0.05, cx + w / 2 + 0.05, y + 0.24, cz + d / 2 + 0.05);
}

/**
 * The ornate age's pair of nation ornaments at (ax, az) and (bx, bz): stone lanterns (Japan), obelisks
 * (Egypt), stone pillars with gilded orbs (England), legion eagles or statues (Rome).
 */
function ornaments(m: Mesher, s: Style, ax: number, az: number, bx: number, bz: number): void {
  for (const [x, z] of [
    [ax, az],
    [bx, bz],
  ] as const) {
    if (s.nation === 'japan') lantern(m, s, x, z);
    else if (s.nation === 'egypt') obelisk(m, x, z, 0.3, 2.8, s.era === 1 ? s.wall2 : s.stone);
    else if (s.nation === 'rome' && s.era <= 2) aquila(m, s, x, z, 3.6);
    else {
      m.set(s.stone).block(x, PAD_Y - 0.2, z, 0.55, 1.6, 0.55);
      m.set(tone(s.stone, 0.9)).block(x, PAD_Y + 1.4, z, 0.66, 0.14, 0.66);
      if (s.nation === 'rome') m.set(s.trim).block(x, PAD_Y + 1.54, z, 0.26, 1.1, 0.26);
      else m.set(COMMON.gold).block(x, PAD_Y + 1.54, z, 0.32, 0.34, 0.32);
    }
  }
}

/** A fountain: a stone basin with water and a spout at (x, z). */
function fountain(m: Mesher, s: Style, x: number, z: number, r: number): void {
  m.set(s.stone).cyl(x, z, PAD_Y, PAD_Y + 0.5, r, r, 8);
  m.set(COMMON.water).cyl(x, z, PAD_Y + 0.4, PAD_Y + 0.52, r - 0.15, r - 0.15, 8);
  m.set(s.stone).cyl(x, z, PAD_Y + 0.4, PAD_Y + 1.2, 0.15, 0.25, 6);
}

// ---------------------------------------------------------------------------------------------
// Japan.
// ---------------------------------------------------------------------------------------------

/** Japanese storey: walls from y0 with a curved roof; returns the wall top and the roof top. */
function tier(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y0: number, h: number, ov: number, rise: number, frontGable: boolean, gables = true, door = false): [number, number] {
  const y1 = y0 + h;
  m.set(s.wall).box(cx - w / 2, y0, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  facade(m, s, cx, cz, w, d, y0, y1, { door, storeys: 1 });
  const top = curvedRoof(m, s, cx, cz, w, d, y1, rise, ov, gables, frontGable, s.wall);
  return [y1, top];
}

/** Chigi (crossed boards at the gable ends) and katsuogi (ridge logs) of an early Japanese roof. */
function chigi(m: Mesher, s: Style, halfLen: number, cz: number, top: number, logs: number): void {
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

/** An open-sided shade over a rooftop or courtyard. The coloured strips share the hall's mesh. */
function sunShade(m: Mesher, s: Style, x: number, z: number, y: number, h: number): void {
  m.set(s.timber);
  for (const dx of [-1.05, 1.05]) for (const dz of [-0.74, 0.74]) m.block(x + dx, y, z + dz, 0.1, h - dz * 0.23, 0.1);
  for (let i = -2; i <= 2; i++) {
    const u = x + i * 0.5;
    if (Math.abs(i) === 1) m.set(COMMON.canvas);
    else m.player();
    m.slab([u - 0.25, y + h + 0.24, z - 0.96], [u + 0.25, y + h + 0.24, z - 0.96],
      [u + 0.25, y + h - 0.2, z + 0.96], [u - 0.25, y + h - 0.2, z + 0.96], 0.05, [0, 1, 0.23]);
  }
}

/**
 * Era 1, a Yayoi chief's compound: the raised-floor hall on stilts in a wattle fence (1); a palisade,
 * a granary and a second nobori (2); a watchtower at the back (3); a taller palisade, a
 * thatched gatehouse and a rice store (4); front watchtowers (5). Ornate: a vermilion gate and a torii.
 */
function japanEarly(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const ring = [-1.6, hd - 0.4, -hw + 0.4, hd - 0.4, -hw + 0.4, -hd + 0.4, hw - 0.4, -hd + 0.4, hw - 0.4, hd - 0.4, 1.6, hd - 0.4];
  if (lv === 1) fence(m, s, ring, 'wattle', 1.0);
  else fence(m, s, ring, 'palisade', lv >= 4 ? 2.0 : 1.6);
  // A painted lintel welcomes villagers from the start. Later a roof replaces the cloth.
  m.set(orn ? s.accent : s.timber);
  const rows = lv >= 4 ? [hd - 0.4, hd - 1.4] : [hd - 0.4];
  for (const z of rows) {
    for (const sx of [-1, 1]) m.block(sx * 1.6, PAD_Y - 0.3, z, 0.3, 2.9, 0.3);
    m.box(-2.0, PAD_Y + 2.5, z - 0.15, 2.0, PAD_Y + 2.75, z + 0.15);
  }
  if (lv >= 4) gableRoof(m, 0, hd - 0.9, 3.8, 1.3, PAD_Y + 2.75, 0.9, 0.2, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
  else {
    m.player().block(0, PAD_Y + 2.7, hd - 0.72, 4.1, 0.14, 1.02);
    for (const side of [-1, 1]) {
      m.set(COMMON.canvas).block(side * 1.6, PAD_Y + 2.84, hd - 0.72, 0.24, 0.03, 1.03);
      m.player(0.85).block(side * 1.12, PAD_Y + 1.7, hd - 0.28, 0.64, 1.02, 0.07);
    }
  }
  // Raised-floor hall on stilts.
  const cz = -0.8;
  m.set(s.timber);
  for (let i = 0; i < 4; i++) for (const sz of [-1, 1]) m.cyl(-3 + i * 2, cz + sz * 2.2, PAD_Y - 0.2, PAD_Y + 1.5, 0.16, 0.16, 6, false);
  m.set(s.wood).box(-3.6, PAD_Y + 1.4, cz - 2.6, 3.6, PAD_Y + 1.62, cz + 2.6);
  const y0 = PAD_Y + 1.62;
  m.set(s.wall).box(-3.2, y0, cz - 2.2, 3.2, y0 + 2.0, cz + 2.2);
  facade(m, s, 0, cz, 6.4, 4.4, y0, y0 + 2.0, { storeys: 1 });
  m.body(-3.6, cz - 2.6, 3.6, cz + 2.6, y0 + 2.0);
  // Steps onto the raised floor, with low rails either side of the landing.
  patch(m, -0.8, 2.2, 0.8, hd - 0.12, tone(s.ground, 1.3));
  m.set(s.timber);
  for (const side of [-1, 1]) {
    m.beam([side * 0.65, PAD_Y, cz + 4.2], [side * 0.65, y0, cz + 2.6], 0.14);
    for (const x of [0.85, 3.45]) m.block(side * x, y0, cz + 2.53, 0.12, 0.8, 0.12);
    m.block(side * 2.15, y0 + 0.7, cz + 2.53, 2.8, 0.13, 0.14);
  }
  m.set(s.fresh);
  for (let i = 1; i <= 6; i++) m.block(0, PAD_Y + i * 0.27 - 0.12, cz + 4.28 - i * 0.27, 1.43, 0.12, 0.29);
  const top = gableRoof(m, 0, cz, 6.4, 4.4, y0 + 2.0, 3.0, 0.65, true, s.roof, s.roofEdge, s.wall, 0.4, 5, 'thatch');
  // Tied-down cloth on both slopes, so the owner's colour reads even from the rear.
  for (const side of [-1, 1]) for (const x of [-2.4, 2.4]) {
    m.player(0.94).quad([x - 0.2, y0 + 5.07, cz], [x + 0.2, y0 + 5.07, cz],
      [x + 0.2, y0 + 1.62, cz + side * 2.85], [x - 0.2, y0 + 1.62, cz + side * 2.85], [0, 1, side]);
  }
  chigi(m, s, 3.6, cz, top - 0.1, orn ? 9 : 7);
  cart(m, s, 2.25, -4.46, -Math.PI / 2, COMMON.hay);
  if (lv < 4) {
    hayBale(m, -4.2, 3.6, -0.15);
    hayBale(m, -4.1, 2.76, 0.02);
    sack(m, -4.0, 4.45, 0.2);
  }
  if (lv < 3) {
    hayBale(m, 4.32, 2.65, Math.PI / 2);
    sack(m, 4.4, 3.65, 0.36);
  }
  // The hearth's smoke leaves by the gable vent under the ridge.
  roofVent(m, 2.7, cz, top - 0.25);
  if (lv >= 2) {
    // Granary in the back corner.
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(-4.2 + sx * 0.7, -4.0 + sz * 0.6, PAD_Y, PAD_Y + 1.2, 0.1, 0.1, 5, false);
    m.set(s.wall).box(-5.1, PAD_Y + 1.2, -4.8, -3.3, PAD_Y + 2.4, -3.2);
    gableRoof(m, -4.2, -4.0, 1.8, 1.6, PAD_Y + 2.4, 1.3, 0.3, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
  }
  if (lv >= 3) turret(m, s, 4.55, -4.55, 1.5, 6.2, orn, lv >= 5);
  if (lv >= 4) {
    // A rice store on posts in the front corner.
    const rx = -4.5;
    const rz = 2.9;
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(rx + sx * 0.45, rz + sz * 0.4, PAD_Y, PAD_Y + 1.0, 0.09, 0.09, 5, false);
    m.set(s.wall).box(rx - 0.6, PAD_Y + 1.0, rz - 0.5, rx + 0.6, PAD_Y + 2.0, rz + 0.5);
    gableRoof(m, rx, rz, 1.2, 1.0, PAD_Y + 2.0, 1.0, 0.25, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
  }
  if (lv >= 5) for (const sx of [-1, 1]) turret(m, s, sx * 4.55, 4.55, 1.5, 5.0, orn, true);
  if (orn) torii(m, 0, 4.0, 1.8, 2.4);
  // Nobori either side of the way in (one at level 1), nearer the gate once the front towers stand.
  const bx = lv >= 5 ? 2.4 : 3.2;
  banner(m, s, bx, hd - 1.4, PAD_Y, 8.5, 1.1, 4.2, 'nobori', 1);
  if (lv >= 2) banner(m, s, -bx, hd - 1.4, PAD_Y, 8.5, 1.1, 4.2, 'nobori', -1);
}

/**
 * Eras 2 and 3, a castle keep on a stone base (ishigaki): the base widens to the footprint by level 4;
 * one tier (medieval) or two (early modern) at level 1, another at 2 and at 4; lanterns from 2, a gate
 * from 3, and at 5 a walled bailey with corner yagura. Ornate: gold shachihoko and a gold band.
 */
function japanKeep(m: Mesher, s: Style, hd: number, lv: number, orn: boolean, palace: boolean): void {
  const cz = -0.5;
  const e3 = s.era === 3;
  const k = [0.8, 0.88, 0.94, 1, 1][lv - 1]!;
  const base = palace ? 3.4 : e3 ? 2.6 : 1.3;
  const [w0, d0, w1, d1] = e3 ? [10.6, 10.0, 8.8, 8.4] : [10.2, 9.0, 9.0, 8.0];
  ishigaki(m, s, 0, cz, w0 * k, d0 * k, w1 * k, d1 * k, base);
  const sizes: readonly (readonly [number, number, number, number, number])[] = palace
    ? [
        [7.9, 7.1, 3.2, .8, 1.55],
        [6.7, 5.7, 2.4, .82, 1.35],
        [5.4, 4.6, 2.3, .77, 1.25],
        [4.2, 3.5, 2.1, .71, 1.18],
        [3.4, 2.7, 2.3, .82, 1.6],
      ]
    : e3
    ? [
        [7.6, 6.8, 2.9, 0.7, 1.4],
        [5.6, 5.0, 2.3, 0.6, 1.2],
        [3.8, 3.3, 2.1, 0.55, 1.5],
        [2.6, 2.2, 1.7, 0.45, 1.2],
      ]
    : [
        [8.0, 6.6, 3.0, 0.75, 1.5],
        [4.8, 3.8, 2.2, 0.6, 1.6],
        [3.2, 2.6, 1.8, 0.5, 1.3],
      ];
  const n = palace ? sizes.length : (e3 ? 2 : 1) + (lv >= 2 ? 1 : 0) + (lv >= 4 ? 1 : 0);
  let y = PAD_Y + base;
  for (let i = 0; i < n; i++) {
    const [tw, td, th, ov, rise] = sizes[i]!;
    const last = i === n - 1;
    const [y1] = tier(m, s, 0, cz, tw * k, td * k, y, th, ov, rise, !last, last, i === 0);
    if (i === 0) m.body((-tw * k) / 2, cz - (td * k) / 2, (tw * k) / 2, cz + (td * k) / 2, y1);
    if (palace) {
      accentBand(m, s.accent, 0, cz, tw, td, y1-.25);
      accentBand(m, COMMON.gold, 0, cz, tw, td, y1 - 0.52);
      if (last) {
        // The gilded audience chamber looks out over a red balcony on all four sides.
        m.set(s.accent).block(0,y+.12,cz,tw+.7,.17,td+.7);
        for (const face of [0,1,2,3] as const) onFace(m,0,cz,tw,td,face,()=>{
          const span = face%2 ? td : tw;
          m.set(COMMON.gold).block(0,y+.89,.27,span+.59,.09,.084);
          for (let j=-3;j<=3;j++) m.set(s.accent).block(j*(span+.51)/6,y+.29,.27,.075,.6,.075);
        });
      }
    }
    if (last && orn && !palace) {
      accentBand(m, COMMON.gold, 0, cz, tw * k, td * k, y1 - 0.45);
      // Gold shachihoko on the ridge ends (era 3 has them already, in its gold accent).
      if (!e3) shachi(m, tw * k, td * k, ov, y1, rise, cz);
    }
    y = y1 + rise * 0.45;
  }
  // Steps up the base at the front.
  const zf = cz + (d0 * k) / 2;
  m.set(tone(s.stone, 0.9));
  for (let j = 0; j < 4; j++) m.box(-1.0, PAD_Y, zf - 0.4 + 0.25 * (3 - j) - 0.3, 1.0, PAD_Y + (base * (j + 1)) / 4, zf - 0.4 + 0.25 * (3 - j) + 0.3);
  // An edged approach of alternating broad paving stones between the standards.
  const near = zf + 0.62;
  const delta = (hd - 0.085 - near) / 4;
  for (let row = 0; row < 4; row++) {
    const z = near + row * delta;
    for (const side of [-1, 1]) {
      const x = side * 0.53;
      const y = PAD_Y + 0.048;
      m.set(tone(COMMON.paving, (row + (side < 0 ? 1 : 0)) % 2 ? 1.03 : 0.88));
      m.quad([x - 0.515, y, z], [x + 0.515, y, z], [x + 0.515, y, z + delta - 0.026], [x - 0.515, y, z + delta - 0.026], [0, 1, 0]);
    }
  }
  for (const side of [-1, 1]) {
    m.set(s.stone).block(side * 1.09, PAD_Y, (near + hd) / 2, 0.11, 0.086, hd - near - 0.08);
    // Timber stair rails up to the raised keep.
    for (const j of [0, 3]) {
      const at = zf - 0.4 + 0.25 * (3 - j);
      const floor = PAD_Y + base * (j + 1) / 4;
      m.set(s.timber).block(side, floor - 0.17, at, 0.11, 0.99, 0.11);
      m.set(orn ? COMMON.gold : s.roofEdge).block(side, floor + 0.82, at, 0.15, 0.1, 0.15);
    }
    m.set(orn ? s.accent : s.wood).beam([side, PAD_Y + base / 4 + 0.7, zf + 0.35], [side, PAD_Y + base + 0.7, zf - 0.4], 0.115);
  }
  if (lv >= 3) {
    // Kabuki-mon: two posts and a tiled roof over the way in (vermilion in the ornate age).
    const gz = hd - 0.65;
    m.set(orn ? s.accent : s.timber);
    for (const sx of [-1, 1]) m.block(sx * 1.3, PAD_Y - 0.3, gz, 0.24, 2.7, 0.24);
    m.box(-1.55, PAD_Y + 2.1, gz - 0.12, 1.55, PAD_Y + 2.32, gz + 0.12);
    gableRoof(m, 0, gz, 3.0, 0.7, PAD_Y + 2.4, 0.45, 0.15, true, s.roof, s.roofEdge, s.timber, 0.12, 6, 'tile');
  }
  if (lv >= 5) {
    // The bailey: dobei all round (the kabuki-mon is its gate) and small yagura at the front corners.
    forecourt(m, s, { zl: -WALL_AT, zr: -WALL_AT, gate: 1.42, piers: false, back: true }, orn);
    for (const sx of [-1, 1]) turret(m, s, sx * 5.2, 5.2, 1.0, 3.4, orn, false);
  }
  // Big nobori at the gate, stone lanterns at the front corners (in from the bailey walls at level 5).
  const nz = lv >= 5 ? hd - 1.05 : hd - 0.5;
  banner(m, s, 3.4, nz, PAD_Y, 9.5, 1.3, 5.0, 'nobori', 1);
  banner(m, s, -3.4, nz, PAD_Y, 9.5, 1.3, 5.0, 'nobori', -1);
  if (lv >= 2) {
    const lx = lv >= 5 ? 4.3 : 5.2;
    const lz = lv >= 5 ? 4.9 : 5.2;
    lantern(m, s, -lx, lz);
    lantern(m, s, lx, lz);
  }
}

/** Gold shachihoko at the ridge ends of a curved hip-and-gable roof over a w by d tier (as curvedRoof lays its ridge). */
function shachi(m: Mesher, w: number, d: number, ov: number, y1: number, rise: number, cz: number): void {
  const alongX = w >= d;
  const e = (alongX ? w : d) / 2 + ov;
  const r0 = Math.max(0, Math.abs(w - d) / 2);
  const r = Math.max(r0, e + (r0 - e) * 0.42 - 0.4);
  const top = y1 + rise;
  m.set(COMMON.gold);
  for (const sgn of [-1, 1]) {
    const o = sgn * (r + 0.05) * 0.98;
    m.tbox(alongX ? o : 0, top + 0.45, cz + (alongX ? 0 : o), 0.18, 0.4, 0.3, alongX ? 0 : Math.PI / 2);
  }
}

/**
 * Era 4, a civic hall: the hall (1), a central tower (2) that rises higher (3), a railed forecourt (4)
 * and corner pavilions (5).
 */
function japanModern(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  patch(m, -1.4, 2.2, 1.4, hd - 0.1, COMMON.paving);
  const cz = -1.4;
  const roofTop = hall(m, s, 0, cz, 10.2, 6.0, 6.6, { roof: 'flat', ov: 0.1, doorW: 2.2 });
  hearth(m, s, 'flat', -4.0, cz - 2.0, wallTopOf(s, 6.6), roofTop);
  if (orn) accentBand(m, s.accent, 0, cz, 10.2, 6.0, wallTopOf(s, 6.6) - 0.7);
  if (lv >= 2) {
    // Central tower with a tiled hip cap (Imperial Crown style), taller from level 3.
    const tt = PAD_Y + (lv >= 3 ? 11.0 : 9.4);
    m.set(s.wall2).box(-1.8, PAD_Y + 6.9, cz - 1.6, 1.8, tt, cz + 1.6);
    facade(m, s, 0, cz, 3.6, 3.2, PAD_Y + 6.9, tt, { door: false, storeys: 1 });
    curvedRoof(m, s, 0, cz, 3.6, 3.2, tt, 1.7, 0.7, true, false, s.wall2);
    onFace(m, 0, cz, 3.6, 3.2, 0, () => clockFace(m, 0, tt - 1.1, 0.55));
  }
  // Entrance canopy.
  m.set(s.trim).box(-1.6, PAD_Y + 2.6, cz + 3.0, 1.6, PAD_Y + 2.85, cz + 4.4);
  m.set(s.wall).block(-1.4, PAD_Y, cz + 4.2, 0.25, 2.6, 0.25);
  m.block(1.4, PAD_Y, cz + 4.2, 0.25, 2.6, 0.25);
  const tx = lv >= 5 ? 3.3 : lv >= 4 ? 4.1 : 4.4;
  yardTree(m, -tx, lv >= 5 ? 3.7 : 4.2, 3.2, COMMON.leafDark, s.timber);
  if (lv >= 2) yardTree(m, tx, lv >= 5 ? 3.7 : 4.4, 2.8, COMMON.leaf, s.timber);
  if (lv < 5) lantern(m, s, -2.4, 4.6);
  if (lv >= 4) forecourt(m, s, { zl: 1.9, zr: 1.9, gate: 1.5 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  if (orn) ornaments(m, s, -2.5, 3.4, 2.5, 3.4);
  cornerBanner(m, s, lv, 1, 11.5, 2.8, 1.8);
  void hw;
}

// ---------------------------------------------------------------------------------------------
// Egypt.
// ---------------------------------------------------------------------------------------------

/**
 * Era 1, a mudbrick palace: the flat-roofed hall and columned porch in a low enclosure (1); a pylon gate
 * and full walls (2); a roof kiosk and a taller pylon (3); colonnades along the side walls (4); towers at
 * the back corners and the tallest pylon (5). Ornate: obelisks inside the gate and a lapis band.
 */
function egyptEarly(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const wh = lv === 1 ? 0.9 : 1.7;
  m.set(s.wall2);
  m.box(-hw + 0.1, PAD_Y - 0.3, -hd + 0.1, hw - 0.1, PAD_Y + wh, -hd + 0.6);
  m.box(-hw + 0.1, PAD_Y - 0.3, -hd + 0.6, -hw + 0.6, PAD_Y + wh, hd - 0.9);
  m.box(hw - 0.6, PAD_Y - 0.3, -hd + 0.6, hw - 0.1, PAD_Y + wh, hd - 0.9);
  if (lv === 1) {
    // A plain gateway in the front wall.
    m.box(-hw + 0.1, PAD_Y - 0.3, hd - 0.9, -1.2, PAD_Y + wh, hd - 0.4);
    m.box(1.2, PAD_Y - 0.3, hd - 0.9, hw - 0.1, PAD_Y + wh, hd - 0.4);
  } else pylon(m, s, 0, hd - 1.1, hw * 2 - 0.2, 1.6, lv === 2 ? 4.0 : lv >= 5 ? 5.6 : 4.8, 1.8);
  const cz = -2.0;
  const top = hall(m, s, 0, cz, 8.0, 4.4, 3.8, { doorW: 1.4 });
  hearth(m, s, 'flat', 2.6, cz - 1.0, wallTopOf(s, 3.8), top);
  if (orn) accentBand(m, s.accent, 0, cz, 8.0, 4.4, wallTopOf(s, 3.8) - 0.75);
  for (const x of [-3.0, -1.1, 1.1, 3.0]) column(m, s, x, 1.1, PAD_Y, 3.6, 0.28, s.wall2);
  // The porch roof over the columns, back to the hall's front wall.
  m.set(s.roof).box(-3.6, PAD_Y + 3.6, cz + 2.2, 3.6, PAD_Y + 3.85, 1.5);
  m.player().block(0, PAD_Y + 3.72, 1.42, 7.24, 0.15, 0.36);
  patch(m, -0.83, 0.35, 0.83, hd - 0.24, tone(s.ground, 1.16));
  if (lv < 3) sunShade(m, s, -2.0, -2.6, wallTopOf(s, 3.8) + 0.18, 1.65);
  if (lv === 1) {
    // Irrigation basin across from the palm, with its own tiled rim.
    m.set(s.trim).block(3.62, PAD_Y, 3.28, 2.65, 0.38, 1.88);
    m.set(COMMON.water).block(3.62, PAD_Y + 0.38, 3.28, 2.32, 0.04, 1.55);
    for (const side of [-1, 1]) {
      m.set(s.wall2).block(1.5 * side, PAD_Y, hd - 0.65, 0.66, 1.74, 0.72);
      m.player().block(1.5 * side, PAD_Y + 1.74, hd - 0.65, 0.75, 0.2, 0.82);
    }
  }
  if (lv >= 3) {
    // A columned kiosk on the roof.
    const ky = wallTopOf(s, 3.8) + 0.18;
    for (const [x, z] of [
      [-3.1, -3.3],
      [-0.9, -3.3],
      [-3.1, -1.9],
      [-0.9, -1.9],
    ] as const) column(m, s, x, z, ky, 1.8, 0.16, s.wall2);
    m.set(s.roof).box(-3.45, ky + 1.8, -3.65, -0.55, ky + 2.05, -1.55);
    m.set(s.accent).box(-3.5, ky + 2.05, -3.7, -0.5, ky + 2.2, -1.5);
  }
  if (lv >= 4) {
    // Colonnades along the side walls: columns and a flat roof back to the wall.
    for (const sx of [-1, 1]) {
      for (const z of [0.7, 1.75, 2.8, 3.8]) column(m, s, sx * 4.45, z, PAD_Y, 2.6, 0.17, s.wall2);
      m.set(s.roof).box(Math.min(sx * 4.15, sx * 5.4), PAD_Y + 2.6, 0.4, Math.max(sx * 4.15, sx * 5.4), PAD_Y + 2.82, 4.1);
    }
  }
  if (lv >= 5) for (const sx of [-1, 1]) turret(m, s, sx * TOWER_AT, -TOWER_AT, TOWER_S, 5.0, orn, true);
  const px = lv >= 4 ? 3.0 : 4.0;
  palm(m, -px, lv >= 4 ? 2.7 : 2.4, 4.0, 0.3, 1.3);
  if (lv >= 2) palm(m, px + 0.1, lv >= 4 ? 2.7 : 2.2, 3.8, 0.3, 4.1);
  if (orn) ornaments(m, s, -1.5, 3.5, 1.5, 3.5);
  banner(m, s, 0, cz, top - 0.6, 6.0, 2.6, 1.7, 'flag', 1);
}

/**
 * Eras 2 and 3, a Fatimid or Ottoman palace: the hall, its iwan and a great dome (1); a minaret and,
 * in era 3, small domes (2); a taller dome and a second minaret (3); a crenellated forecourt (4); corner
 * towers (5). Ornate: a band of colour and a fountain in the court.
 */
function egyptPalace(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const cz = -1.0;
  patch(m, -1.4, 2.4, 1.4, hd - 0.1, tone(s.ground, 1.06));
  const top = hall(m, s, 0, cz, 9.0, 7.0, 4.8, { door: false });
  hearth(m, s, 'flat', -3.0, cz - 2.5, wallTopOf(s, 4.8), top);
  if (orn) accentBand(m, s.era === 3 ? s.accent : s.accent2, 0, cz, 9.0, 7.0, wallTopOf(s, 4.8) - 1.0);
  // Iwan: a tall portal on the front.
  m.set(s.wall2).box(-1.8, PAD_Y, cz + 3.5, 1.8, PAD_Y + 6.4, cz + 4.6);
  m.set(s.glass).box(-0.9, PAD_Y, cz + 4.55, 0.9, PAD_Y + 4.2, cz + 4.65);
  m.set(orn ? COMMON.gold : s.accent).box(-1.85, PAD_Y + 5.6, cz + 4.6, 1.85, PAD_Y + 5.95, cz + 4.68);
  m.set(s.door).box(-0.7, PAD_Y, cz + 4.6, 0.7, PAD_Y + 2.6, cz + 4.7);
  const drum = lv >= 3 ? 1.0 : 0;
  if (s.era === 2) {
    domeOnDrum(m, s, 0, cz - 0.6, lv === 1 ? 1.9 : 2.2, top - 0.3, 1.2 + drum, s.wall2);
    if (lv >= 2) minaret(m, s, hw - 1.0, -hd + 1.0, 0.55, 10.5, false);
    if (lv >= 3) minaret(m, s, -hw + 1.0, -hd + 1.0, 0.55, 10.5, false);
  } else {
    domeOnDrum(m, s, 0, cz - 0.4, lv === 1 ? 2.2 : 2.6, top - 0.3, 1.0 + drum, COMMON.lead);
    if (lv >= 2) for (const sx of [-1, 1]) m.set(COMMON.lead).dome(sx * 3.2, cz + 2.4, top - 0.2, 0.8, 0.7, 8, 2);
    if (lv >= 2) minaret(m, s, hw - 0.9, -hd + 0.9, 0.42, 13, true);
    if (lv >= 3) minaret(m, s, -hw + 0.9, -hd + 0.9, 0.42, 13, true);
  }
  if (lv >= 4) forecourt(m, s, { zl: 2.9, zr: 2.9, gate: 1.5 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.6, orn);
  if (orn) fountain(m, s, -2.7, 4.2, 0.75);
  cornerBanner(m, s, lv, -1, 9.5, 2.6, 1.7);
  if (lv >= 2) palm(m, lv >= 5 ? 3.2 : 4.0, lv >= 5 ? 3.5 : 3.4, 3.8, 0.3, 0.7);
}

/** Era 4, a modern civic palace: hall and portico (1), a dome (2) raised on a taller drum (3), a railed forecourt (4), pavilions (5). */
function egyptModern(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const cz = -1.0;
  patch(m, -1.6, 2.0, 1.6, hd - 0.1, COMMON.paving);
  const top = hall(m, s, 0, cz, 10.0, 6.6, 6.8, { roof: 'flat', ov: 0.1, doorW: 2.0 });
  hearth(m, s, 'flat', 3.7, cz - 2.3, wallTopOf(s, 6.8), top);
  if (orn) accentBand(m, s.accent, 0, cz, 10.0, 6.6, wallTopOf(s, 6.8) - 0.9);
  // Portico of columns.
  m.set(s.wall2).box(-3.4, PAD_Y + 6.2, cz + 3.3, 3.4, PAD_Y + 6.8, cz + 5.0);
  for (const x of [-3.0, -1.8, -0.6, 0.6, 1.8, 3.0]) column(m, s, x, cz + 4.6, PAD_Y, 6.2, 0.25, s.wall2);
  if (lv >= 2) domeOnDrum(m, s, 0, cz, 2.2, top - 0.2, lv >= 3 ? 2.0 : 1.0, s.accent);
  if (lv >= 4) forecourt(m, s, { zl: 2.7, zr: 2.7, gate: 1.7 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  if (orn) ornaments(m, s, -2.6, 4.6, 2.6, 4.6);
  cornerBanner(m, s, lv, -1, 11.0, 2.8, 1.8);
  // Beside the portico, clear of the corner pavilion.
  if (lv >= 2) palm(m, 4.0, 3.4, 3.8, 0.3, 2.2);
  void hw;
}

// ---------------------------------------------------------------------------------------------
// England.
// ---------------------------------------------------------------------------------------------

/**
 * Era 1, an Iron Age hillfort: the great roundhouse in a wattle fence (1); a palisade, a second hut and
 * the hearth ring (2); a taller roundhouse and a granary on posts (3); a taller palisade and a gate
 * tower (4); watchtowers outside the ring at the front corners (5). Ornate: carved posts with gold discs.
 */
function englandEarly(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const pts: number[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    // Leave a gate gap at the front (+z).
    const a = Math.PI * 0.12 + (i / n) * Math.PI * 1.76;
    pts.push(Math.sin(a) * (hw - 0.4), Math.cos(a) * (hd - 0.4));
  }
  if (lv === 1) fence(m, s, pts, 'wattle', 1.0);
  else fence(m, s, pts, 'palisade', lv >= 4 ? 2.1 : 1.7);
  const [r, wallH, rise] = lv === 1 ? [3.0, 1.8, 3.8] : lv === 2 ? [3.2, 2.0, 4.2] : lv === 3 ? [3.4, 2.2, 4.8] : [3.4, 2.4, 5.2];
  const apex = roundhouse(m, s, 0, -0.9, r, wallH, rise);
  // A dyed band woven into the cone with a straw trim above it.
  const skirt = PAD_Y + wallH - 0.33 * (rise / r);
  const coneH = PAD_Y + wallH + rise - skirt;
  const radius = (f: number) => (r + 0.55) * (1 - f) + 0.045;
  m.player().cyl(0, -0.9, skirt + 0.18 * coneH, skirt + 0.29 * coneH, radius(0.18), radius(0.29), 10, false);
  m.set(COMMON.canvas).cyl(0, -0.9, skirt + 0.29 * coneH, skirt + 0.33 * coneH, radius(0.29), radius(0.33), 10, false);
  // Project a porch through the eaves over the door.
  const doorZ = r - 0.9;
  for (const side of [-1, 1]) m.set(s.timber).block(side * 0.68, PAD_Y, doorZ + 0.88, 0.15, 1.93, 0.15);
  gableRoof(m, 0, doorZ + 0.38, 1.58, 1.34, PAD_Y + 1.92, 0.75, 0.2, false, s.roof, s.roofEdge, s.wall, 0.2, 3, 'thatch');
  patch(m, -0.71, doorZ, 0.71, hd - 0.5, tone(s.ground, 1.3));
  if (lv <= 3) {
    for (const side of [-1, 1]) m.set(s.timber).block(side * 2.06, PAD_Y, 5.2, 0.23, 2.45, 0.23);
    m.set(s.wood).block(0, PAD_Y + 2.28, 5.2, 4.65, 0.25, 0.28);
    m.player().block(0, PAD_Y + 2.53, 5.2, 4.78, 0.15, 0.75);
  }
  if (lv === 1) {
    hayBale(m, -3.22, 2.3, 0.32);
    hayBale(m, -3.6, 1.45, 0.3);
    sack(m, -2.32, 2.75, 0.3);
  }
  // Hearth smoke seeps out through the thatch at the apex (under the finial).
  roofVent(m, 0, -0.9, apex - 0.1);
  if (orn) {
    // A red-painted band round the great hut.
    m.set(s.accent).cyl(0, -0.9, PAD_Y + wallH * 0.55, PAD_Y + wallH * 0.55 + 0.22, r + 0.04, r + 0.04, 12, false);
  }
  if (lv >= 2) {
    roundhouse(m, s, -3.4, 2.2, 1.3, 1.4, 1.8);
    m.set(COMMON.ash).cyl(1.6, 3.0, PAD_Y - 0.05, PAD_Y + 0.12, 0.6, 0.55, 7);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      m.set(s.stone).block(1.6 + Math.sin(a) * 0.7, PAD_Y, 3.0 + Math.cos(a) * 0.7, 0.25, 0.2, 0.25);
    }
  }
  if (lv >= 3) {
    // A granary on four posts.
    const gx = 4.6;
    const gz = 0.3;
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.cyl(gx + sx * 0.4, gz + sz * 0.35, PAD_Y, PAD_Y + 0.9, 0.08, 0.08, 5, false);
    m.set(s.wall).box(gx - 0.5, PAD_Y + 0.9, gz - 0.45, gx + 0.5, PAD_Y + 1.9, gz + 0.45);
    gableRoof(m, gx, gz, 1.0, 0.9, PAD_Y + 1.9, 0.9, 0.3, false, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
  }
  if (lv >= 4) {
    // A gate tower over the gap in the ring, the palisade run in to its posts.
    const gz = hd - 1.2;
    m.set(s.timber);
    for (const sx of [-1, 1]) for (const dz of [-0.5, 0.5]) m.block(sx * 1.4, PAD_Y - 0.3, gz + dz, 0.22, 3.7, 0.22);
    m.set(s.wood).box(-1.6, PAD_Y + 2.4, gz - 0.7, 1.6, PAD_Y + 2.55, gz + 0.7);
    m.set(s.timber).box(-1.6, PAD_Y + 3.0, gz + 0.62, 1.6, PAD_Y + 3.12, gz + 0.7);
    gableRoof(m, 0, gz, 3.2, 1.4, PAD_Y + 3.4, 1.0, 0.25, true, s.roof, s.roofEdge, s.wall, 0.3, 0, 'thatch');
    const ex = Math.sin(Math.PI * 0.12) * (hw - 0.4);
    const ez = Math.cos(Math.PI * 0.12) * (hd - 0.4);
    fence(m, s, [ex, ez, 1.45, gz + 0.5], 'palisade', 2.1);
    fence(m, s, [-ex, ez, -1.45, gz + 0.5], 'palisade', 2.1);
  }
  if (lv >= 5) for (const sx of [-1, 1]) turret(m, s, sx * 4.95, 4.95, 1.2, 5.2, orn, true);
  if (orn) {
    // Carved posts with gold discs either side of the way in.
    for (const sx of [-1, 1]) {
      m.set(s.timber).cyl(sx * 2.4, 4.0, PAD_Y - 0.2, PAD_Y + 3.2, 0.16, 0.13, 6);
      m.set(s.accent).cyl(sx * 2.4, 4.0, PAD_Y + 2.2, PAD_Y + 2.45, 0.19, 0.19, 6);
      m.set(COMMON.gold).rod([sx * 2.4, PAD_Y + 3.0, 3.9], [sx * 2.4, PAD_Y + 3.0, 4.18], 0.34, 8);
    }
  }
  banner(m, s, 3.5, 2.2, PAD_Y, 8.0, 2.2, 1.5, 'flag', -1);
}

/**
 * Era 2, a Norman stone keep and a timber hall: a lower keep (1); full height (2); corner turrets on the
 * keep (3); a crenellated bailey wall with a gate (4); front towers (5). Ornate: heraldic shields and a
 * second flag on the keep, stone pillars with gilded orbs.
 */
function englandKeep(m: Mesher, s: Style, lv: number, orn: boolean): void {
  const kx = -1.9;
  const kz = -1.9;
  const kh = lv === 1 ? 6.2 : 8.4;
  m.set(tone(s.stone, 0.92)).box(kx - 3.15, FOUNDATION_Y, kz - 3.15, kx + 3.15, PAD_Y + 0.6, kz + 3.15);
  m.set(s.stone).box(kx - 3.0, PAD_Y + 0.6, kz - 3.0, kx + 3.0, PAD_Y + kh, kz + 3.0);
  m.body(kx - 3, kz - 3, kx + 3, kz + 3, PAD_Y + kh);
  m.set(tone(s.stone, 0.88));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.block(kx + sx * 2.85, PAD_Y + 0.6, kz + sz * 2.85, 0.6, kh - 0.4, 0.6);
  battlements(m, s.stone, kx - 3.0, kz - 3.0, kx + 3.0, kz + 3.0, PAD_Y + kh, 0.5);
  m.set(s.glass);
  for (const y of [3.4, 6.2]) {
    if (y + 1.6 > kh) continue;
    for (const u of [-1.2, 1.2]) {
      m.box(kx + u - 0.12, PAD_Y + y, kz + 2.98, kx + u + 0.12, PAD_Y + y + 0.9, kz + 3.04);
      m.box(kx - 3.04, PAD_Y + y, kz + u - 0.12, kx - 2.98, PAD_Y + y + 0.9, kz + u + 0.12);
    }
  }
  let flagY = PAD_Y + kh;
  if (lv >= 3) {
    // Corner turrets rise over the battlements.
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tx = kx + sx * 2.65;
        const tz = kz + sz * 2.65;
        m.set(s.stone).box(tx - 0.5, PAD_Y + kh, tz - 0.5, tx + 0.5, PAD_Y + kh + 1.6, tz + 0.5);
        battlements(m, s.stone, tx - 0.5, tz - 0.5, tx + 0.5, tz + 0.5, PAD_Y + kh + 1.6, 0.24);
        if (orn) m.set(COMMON.gold).cyl(tx, tz, PAD_Y + kh + 1.6, PAD_Y + kh + 2.2, 0.07, 0, 5);
      }
    }
    flagY += 1.6;
  }
  if (orn) {
    // Heraldic shields on the keep's front.
    for (const u of [-1.7, 0, 1.7]) {
      const sy = PAD_Y + kh - 1.6;
      m.set(s.accent).box(kx + u - 0.3, sy, kz + 3.0, kx + u + 0.3, sy + 0.75, kz + 3.07);
      m.set(COMMON.gold).box(kx + u - 0.08, sy + 0.1, kz + 3.06, kx + u + 0.08, sy + 0.65, kz + 3.1);
    }
  }
  // Forebuilding stair to the door.
  m.set(tone(s.stone, 0.95)).box(kx - 2.4, PAD_Y, kz + 3.0, kx - 0.6, PAD_Y + 2.6, kz + 4.4);
  m.set(s.door).box(kx - 1.9, PAD_Y + 2.6 - 2.3, kz + 4.38, kx - 1.1, PAD_Y + 2.5, kz + 4.45);
  hall(m, s, 2.4, 1.9, 5.8, 4.4, 3.0, { roof: 'thatch', ridgeX: true, doorX: 0.6 });
  chimney(m, s, 4.4, 0.5, PAD_Y + 3.0, PAD_Y + 6.6);
  if (lv >= 4) forecourt(m, s, { zl: 2.9, zr: 4.8, gate: 1.5 }, orn);
  if (lv >= 5) {
    turret(m, s, -TOWER_AT, TOWER_AT, TOWER_S, 4.4, orn, true);
    // The right one stands clear of the hall's eaves.
    turret(m, s, 4.9, 5.2, 1.1, 4.4, orn, true);
  }
  if (orn) ornaments(m, s, -4.7, 3.3, -2.0, 3.3);
  banner(m, s, kx + 1.2, kz - 1.2, flagY, 4.2, 2.6, 1.7, 'flag', 1);
  if (orn) banner(m, s, kx - 1.2, kz + 1.2, flagY, 3.4, 1.6, 1.1, 'flag', -1);
}

/**
 * Era 3, a Georgian brick town hall: the hall (1); its pedimented portico (2); a clock cupola (3); a brick
 * and railing forecourt (4); corner pavilions (5). Ornate: stone pillars with gilded orbs.
 */
function englandGeorgian(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  const cz = -1.2;
  patch(m, -1.6, 2.6, 1.6, hd - 0.1, COMMON.paving);
  const roofTop = hall(m, s, 0, cz, 10.0, 6.0, 6.2, { roof: 'slate', ridgeX: true, rise: 2.2, ov: 0.3, doorW: 1.4 });
  if (orn) accentBand(m, s.trim, 0, cz, 10.0, 6.0, wallTopOf(s, 6.2) - 2.9);
  if (lv >= 2) {
    m.set(s.stone).box(-2.4, PAD_Y, cz + 3.0, 2.4, PAD_Y + 0.35, cz + 4.8);
    for (const x of [-1.9, -0.65, 0.65, 1.9]) column(m, s, x, cz + 4.3, PAD_Y + 0.35, 4.6, 0.22, s.stone);
    m.set(s.stone).box(-2.4, PAD_Y + 4.95, cz + 3.0, 2.4, PAD_Y + 5.4, cz + 4.8);
    m.tri([-2.5, PAD_Y + 5.4, cz + 4.8], [2.5, PAD_Y + 5.4, cz + 4.8], [0, PAD_Y + 6.6, cz + 4.8], [0, 0, 1]);
    m.set(s.roof).slab([-2.6, PAD_Y + 5.35, cz + 4.95], [-2.6, PAD_Y + 5.35, cz + 2.6], [0, PAD_Y + 6.7, cz + 2.6], [0, PAD_Y + 6.7, cz + 4.95], 0.1, [-1, 1, 0]);
    m.slab([2.6, PAD_Y + 5.35, cz + 4.95], [2.6, PAD_Y + 5.35, cz + 2.6], [0, PAD_Y + 6.7, cz + 2.6], [0, PAD_Y + 6.7, cz + 4.95], 0.1, [1, 1, 0]);
    if (orn) m.set(COMMON.gold).cyl(0, cz + 4.85, PAD_Y + 6.6, PAD_Y + 7.2, 0.1, 0, 5);
  }
  if (lv >= 3) {
    // Cupola with a clock.
    const cy = roofTop - 0.6;
    m.set(s.trim).box(-1.0, cy, cz - 1.0, 1.0, cy + 1.6, cz + 1.0);
    onFace(m, 0, cz, 2.0, 2.0, 0, () => clockFace(m, 0, cy + 0.85, 0.5));
    m.set(s.stone).cyl(0, cz, cy + 1.6, cy + 2.6, 0.75, 0.75, 8);
    m.set(orn ? COMMON.gold : COMMON.lead).dome(0, cz, cy + 2.6, 0.8, 0.9, 8, 3);
  }
  chimney(m, s, -4.0, cz - 1.2, PAD_Y + 6.4, PAD_Y + 9.2);
  chimney(m, s, 4.0, cz - 1.2, PAD_Y + 6.4, PAD_Y + 9.2);
  if (lv >= 4) forecourt(m, s, { zl: 2.3, zr: 2.3, gate: 1.7 }, orn);
  if (lv >= 5) cornerTowers(m, s, 3.6, orn);
  if (orn) ornaments(m, s, -3.4, 3.6, 3.4, 3.6);
  cornerBanner(m, s, lv, 1, 10.5, 2.8, 1.8);
  void hw;
}

/** Era 4, a modern civic hall: the hall (1), a clock tower (2) at full height (3), a railed forecourt (4), pavilions (5). */
function englandModern(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  patch(m, -1.6, 2.6, 1.6, hd - 0.1, COMMON.paving);
  const cz = -1.0;
  const hallTop = hall(m, s, -1.0, cz, 9.4, 6.2, 7.0, { roof: 'flat', ov: 0.1, doorW: 2.0, doorX: 0.4 });
  hearth(m, s, 'flat', -4.6, cz - 2.2, wallTopOf(s, 7.0), hallTop);
  if (orn) accentBand(m, s.accent, -1.0, cz, 9.4, 6.2, wallTopOf(s, 7.0) - 0.8);
  if (lv >= 2) {
    const tx = 3.6;
    const tz = -2.6;
    const th = lv >= 3 ? 15.0 : 11.0;
    m.set(s.wall).box(tx - 1.4, PAD_Y, tz - 1.4, tx + 1.4, PAD_Y + th, tz + 1.4);
    m.body(tx - 1.4, tz - 1.4, tx + 1.4, tz + 1.4, PAD_Y + th);
    m.set(s.wall2).box(tx - 1.5, PAD_Y + th - 2.8, tz - 1.5, tx + 1.5, PAD_Y + th + 0.2, tz + 1.5);
    for (const f of [0, 1, 2, 3] as const) onFace(m, tx, tz, 3.0, 3.0, f, () => clockFace(m, 0, PAD_Y + th - 1.3, 0.85));
    m.set(s.glass);
    for (let k = 0; k < 4; k++) {
      if (PAD_Y + 3.4 + k * 2.4 > PAD_Y + th - 3.0) break;
      m.box(tx - 0.35, PAD_Y + 2 + k * 2.4, tz + 1.38, tx + 0.35, PAD_Y + 3.4 + k * 2.4, tz + 1.45);
    }
    m.set(s.roof).cyl(tx, tz, PAD_Y + th + 0.2, PAD_Y + th + 2.6, 2.05, 0, 4, false, false, Math.PI / 4);
    if (orn) m.set(COMMON.gold).cyl(tx, tz, PAD_Y + th + 2.5, PAD_Y + th + 3.2, 0.08, 0, 5);
  }
  if (lv >= 4) forecourt(m, s, { zl: 2.5, zr: 2.5, gate: 1.7 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  if (orn) ornaments(m, s, -2.6, 4.2, 2.6, 4.2);
  cornerBanner(m, s, lv, -1, 10.5, 2.8, 1.8);
  void hw;
}

// ---------------------------------------------------------------------------------------------
// Rome.
// ---------------------------------------------------------------------------------------------

/**
 * Era 1, the curia of the early Republic: the tile-roofed hall and its porch with a small comitium (1);
 * the full comitium, a granary and store yard (2); a timber lookout tower (3); a tufa forecourt wall (4);
 * front towers (5). Ornate: legion eagles, cypresses and a red band.
 */
function romeEarly(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  pad(m, hw * 2, hd * 2, s.ground);
  const cz = -2.6;
  const top = hall(m, s, 0, cz, 7.0, 4.6, 3.4, { ridgeX: false, doorW: 1.4 });
  roofVent(m, 0, cz - 1.0, top - 0.3);
  if (orn) accentBand(m, s.accent, 0, cz, 7.0, 4.6, wallTopOf(s, 3.4) - 0.6);
  const y0 = PAD_Y + plinthOf(s);
  for (const x of [-1.4, 1.4]) column(m, s, x, 0.55, y0, 2.7, 0.2, s.timber);
  m.set(s.timber).box(-1.75, y0 + 2.7, -0.4, 1.75, y0 + 2.95, 0.85);
  tileRoof(m, s, 0, 0.15, 3.5, 1.4, y0 + 2.95, 0.7, 0.2, false, s.wall);
  // The comitium: a round stepped meeting place in front (smaller at level 1 and within the walls from 4).
  const cr = lv === 1 ? 1.9 : lv >= 4 ? 2.1 : 2.6;
  const cc = lv >= 4 ? 3.2 : 3.4;
  m.set(tone(s.stone, 0.95)).cyl(0, cc, PAD_Y - 0.2, PAD_Y + 0.25, cr, cr, 14);
  m.set(s.stone).cyl(0, cc, PAD_Y + 0.25, PAD_Y + 0.5, cr - 0.7, cr - 0.7, 14);
  m.set(tone(s.ground, 1.08)).cyl(0, cc, PAD_Y + 0.5, PAD_Y + 0.54, cr - 1.3, cr - 1.3, 14);
  m.player().cyl(0, cc, PAD_Y + 0.51, PAD_Y + 0.55, cr - 1.45, cr - 1.45, 14);
  m.set(s.trim).cyl(0, cc, PAD_Y + 0.55, PAD_Y + 0.58, cr - 1.69, cr - 1.69, 14);
  m.player(0.84).block(0, y0 + 2.7, 0.85, 3.6, 0.26, 0.16);
  if (lv === 1) {
    sunShade(m, s, -4.24, 2.35, PAD_Y, 2.35);
    amphora(m, -4.8, 2.12);
    amphora(m, -4.3, 2.44, 0.85);
    cypress(m, 4.6, 1.25, 3.1);
  }
  if (lv >= 2) {
    // A granary and (before the walls) a fenced store yard on the left; amphorae on the right.
    hall(m, s, lv >= 4 ? -4.0 : -4.3, 1.5, 2.4, 2.0, 2.0, { ridgeX: true, doorW: 0.8, windows: false, plinth: 0.2 });
    if (lv < 4) fence(m, s, [-hw + 0.35, 3.0, -hw + 0.35, hd - 0.35, -3.0, hd - 0.35], 'wattle', 0.9);
    amphora(m, 4.4, 1.2);
    amphora(m, 4.8, 1.6, 0.9);
  }
  if (lv >= 3) turret(m, s, 4.6, -4.4, 1.4, 5.5, orn, lv >= 5);
  if (lv >= 4) forecourt(m, s, { zl: 0.2, zr: 0.4, gate: 1.6 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  if (orn) {
    ornaments(m, s, -2.2, 0.9, 2.2, 0.9);
    cypress(m, -3.0, 0.2, 3.0);
    cypress(m, 3.0, 0.2, 3.0);
  }
  banner(m, s, lv >= 5 ? 2.4 : 4.4, hd - 0.9, PAD_Y, 8.0, 1.1, 1.6, 'flag', -1);
  if (lv >= 2) banner(m, s, -2.2, hd - 0.9, PAD_Y, 8.0, 1.1, 1.6, 'flag', 1);
}

/**
 * Era 2, the imperial forum: the curia on its steps and the emperor on horseback (1); porticoes down
 * both sides and an honorary column (2); towers at the back corners (3); a triumphal arch as the gate
 * (4); a gilded quadriga on the arch (5). Ornate: legion eagles at the steps, a gilded emperor, a band.
 */
function romeForum(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  pad(m, hw * 2, hd * 2, s.ground);
  patch(m, -hw + 0.3, -1.0, hw - 0.3, hd - 0.2, COMMON.paving);
  // The curia at the head of the forum: a tall hall with a marble pediment and bronze doors.
  const cz = -3.3;
  const top = hall(m, s, 0, cz, 5.6, 4.6, 6.0, { ridgeX: false, doorW: 1.6, rise: 1.3, ov: 0.25, storeys: 1 });
  roofVent(m, 0, cz - 1.2, top - 0.3);
  if (orn) accentBand(m, s.accent, 0, cz, 5.6, 4.6, wallTopOf(s, 6.0) - 0.75);
  steps(m, tone(s.stone, 1.04), -1.5, 1.5, cz + 2.4, cz + 3.4, PAD_Y, PAD_Y + plinthOf(s), 3);
  if (lv >= 2) {
    // Porticoes down both sides of the square: columns, a back wall and a lean-to tile roof.
    for (const sx of [-1, 1]) {
      const xc = sx * 4.7;
      const xw = sx * 5.6;
      m.set(s.wall).box(Math.min(xw, xw + sx * 0.3), PAD_Y - 0.3, -2.9, Math.max(xw, xw + sx * 0.3), PAD_Y + 4.6, hd - 0.6);
      m.body(Math.min(xc, xw + sx * 0.3), -2.9, Math.max(xc, xw + sx * 0.3), hd - 0.6, PAD_Y + 4.0);
      for (let i = 0; i < 5; i++) column(m, s, xc, -2.4 + i * 1.95, PAD_Y, 3.6, 0.2, s.trim);
      m.set(s.trim).box(xc - 0.28, PAD_Y + 3.6, -2.75, xc + 0.28, PAD_Y + 3.95, hd - 0.75);
      m.set(s.roof).slab([xc - sx * 0.3, PAD_Y + 3.95, -2.9], [xc - sx * 0.3, PAD_Y + 3.95, hd - 0.6], [xw + sx * 0.32, PAD_Y + 4.75, hd - 0.6], [xw + sx * 0.32, PAD_Y + 4.75, -2.9], 0.1, [-sx, 2, 0]);
    }
    // An honorary column in the square.
    m.set(s.stone).block(-2.4, PAD_Y - 0.2, 3.6, 1.1, 1.0, 1.1);
    m.set(s.trim).cyl(-2.4, 3.6, PAD_Y + 0.8, PAD_Y + 7.4, 0.36, 0.32, 8);
    m.set(s.stone).block(-2.4, PAD_Y + 7.4, 3.6, 0.85, 0.3, 0.85);
    m.set(COMMON.gold).block(-2.4, PAD_Y + 7.7, 3.6, 0.3, 0.9, 0.3);
  }
  if (lv >= 3) for (const sx of [-1, 1]) turret(m, s, sx * 4.6, -4.6, 1.6, 7.2, orn, lv >= 5);
  if (lv >= 4) triumphalArch(m, s, hd - 1.0, lv >= 5, orn);
  equestrian(m, s, 0.6, 1.4, 0, orn ? COMMON.gold : undefined);
  if (orn) ornaments(m, s, -2.2, -0.4, 2.2, -0.4);
  banner(m, s, 3.2, lv >= 4 ? hd - 2.0 : hd - 0.6, PAD_Y, 9.5, 1.2, 1.7, 'flag', -1);
}

/** A triumphal arch across the front at z (4.4 m wide): piers, an attic with an inscription, a quadriga with `quadriga`. */
function triumphalArch(m: Mesher, s: Style, z: number, quadriga: boolean, orn: boolean): void {
  const y0 = PAD_Y;
  m.body(-2.2, z - 0.5, 2.2, z + 0.5, y0 + 4.8);
  m.set(s.stone);
  for (const sx of [-1, 1]) m.box(Math.min(sx * 0.9, sx * 2.2), y0 - 0.3, z - 0.5, Math.max(sx * 0.9, sx * 2.2), y0 + 3.6, z + 0.5);
  m.box(-2.2, y0 + 2.8, z - 0.5, 2.2, y0 + 3.6, z + 0.5);
  // The arch's curve under the lintel.
  m.set(tone(s.stone, 0.9));
  for (const sx of [-1, 1]) m.box(Math.min(sx * 0.9, sx * 0.55), y0 + 2.4, z - 0.5, Math.max(sx * 0.9, sx * 0.55), y0 + 2.8, z + 0.5);
  // Attic with an inscription panel and columns on the faces.
  m.set(s.trim).box(-2.3, y0 + 3.6, z - 0.55, 2.3, y0 + 3.8, z + 0.55);
  m.set(s.stone).box(-2.2, y0 + 3.8, z - 0.5, 2.2, y0 + 4.8, z + 0.5);
  m.set(orn ? COMMON.gold : tone(s.trim, 0.9)).box(-1.4, y0 + 4.0, z + 0.5, 1.4, y0 + 4.6, z + 0.56);
  for (const sx of [-1, 1]) for (const u of [1.05, 2.05]) column(m, s, sx * u, z + 0.6, y0, 2.8, 0.13, s.trim);
  if (quadriga) {
    // Four horses abreast and the chariot, gilded.
    m.set(COMMON.gold);
    const qy = y0 + 4.8;
    for (const u of [-0.75, -0.25, 0.25, 0.75]) {
      m.box(u - 0.13, qy + 0.45, z - 0.35, u + 0.13, qy + 0.85, z + 0.35);
      m.box(u - 0.1, qy + 0.75, z + 0.25, u + 0.1, qy + 1.15, z + 0.48);
      for (const dz of [-0.25, 0.25]) m.block(u, qy, z + dz, 0.08, 0.45, 0.08);
    }
    m.box(-0.6, qy, z - 0.85, 0.6, qy + 0.75, z - 0.4);
    m.block(0, qy + 0.75, z - 0.62, 0.24, 0.8, 0.24);
  }
}

/**
 * Era 3, a Renaissance palazzo: one storey on a rusticated base (1); two storeys, the double stair and
 * the oval piazza with Marcus Aurelius (2); the tower over the middle (3); a balustraded forecourt (4);
 * corner pavilions (5). Ornate: statues by the stair, a band and gilded tops.
 */
function romePalazzo(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  pad(m, hw * 2, hd * 2, s.ground);
  patch(m, -hw + 0.3, 0.6, hw - 0.3, hd - 0.2, COMMON.paving);
  const cz = -2.9;
  const h = lv === 1 ? 4.4 : 6.8;
  const top = hall(m, s, 0, cz, 10.4, 5.0, h, { ridgeX: true, rise: 1.3, ov: 0.3, storeys: lv === 1 ? 1 : 2, doorW: 1.6 });
  roofVent(m, -3.4, cz, top - 0.1);
  const wt = wallTopOf(s, h);
  if (orn) accentBand(m, s.accent, 0, cz, 10.4, 5.0, wt - 0.7);
  if (lv >= 3) {
    m.set(s.wall2).box(-1.15, wt - 0.3, cz - 1.15, 1.15, wt + 5.2, cz + 1.15);
    m.body(-1.15, cz - 1.15, 1.15, cz + 1.15, wt + 5.2);
    m.set(s.trim).box(-1.3, wt + 4.2, cz - 1.3, 1.3, wt + 4.45, cz + 1.3);
    for (const f of [0, 1, 2, 3] as const) onFace(m, 0, cz, 2.3, 2.3, f, () => clockFace(m, 0, wt + 3.2, 0.5));
    m.set(s.glass);
    for (const f of [0, 1, 2, 3] as const) onFace(m, 0, cz, 2.6, 2.6, f, () => m.box(-0.3, wt + 4.5, -0.02, 0.3, wt + 5.0, 0.04));
    m.set(s.trim).box(-1.3, wt + 4.45, cz - 1.3, 1.3, wt + 5.25, cz + 1.3);
    m.set(s.roof).cyl(0, cz, wt + 5.25, wt + 6.6, 1.75, 0, 4, false, false, Math.PI / 4);
    m.set(COMMON.gold).cyl(0, cz, wt + 6.5, wt + 7.1, 0.06, 0, 4);
  }
  const fz = cz + 2.5;
  if (lv >= 2) {
    // The double stair up to a loggia over the door, and the oval piazza with Marcus Aurelius.
    ringBand(m, tone(COMMON.paving, 0.86), 0, 3.4, 2.0, 2.4, PAD_Y + 0.04, 16);
    m.set(s.stone).box(-1.6, PAD_Y - 0.2, fz, 1.6, PAD_Y + 2.2, fz + 1.2);
    m.set(s.trim).box(-1.7, PAD_Y + 2.2, fz - 0.05, 1.7, PAD_Y + 2.45, fz + 1.3);
    for (const sx of [-1, 1]) {
      m.set(tone(s.stone, 0.95)).slab([sx * 4.6, PAD_Y + 0.02, fz + 1.2], [sx * 1.6, PAD_Y + 2.2, fz + 1.2], [sx * 1.6, PAD_Y + 2.2, fz], [sx * 4.6, PAD_Y + 0.02, fz], 0.3, [0, 1, 0]);
      m.set(s.trim).beam([sx * 4.6, PAD_Y + 0.7, fz + 1.2], [sx * 1.6, PAD_Y + 2.9, fz + 1.2], 0.12);
    }
    equestrian(m, s, 0, 3.4, 0, orn ? COMMON.gold : undefined);
  } else steps(m, tone(s.stone, 1.04), -1.3, 1.3, cz + 2.5, cz + 3.3, PAD_Y, PAD_Y + plinthOf(s), 3);
  if (lv >= 4) forecourt(m, s, { zl: 1.4, zr: 1.4, gate: 1.6 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  if (orn) ornaments(m, s, -2.6, 1.9, 2.6, 1.9);
  cornerBanner(m, s, lv, 1, 10.5, 1.3, 1.8);
}

/**
 * Era 4, a travertine cube with rows of arches (the Palazzo della Civilta): two rows of arches (1), three
 * (2), four (3), a railed forecourt (4), pavilions (5). The Dioscuri stand at the foot of the steps.
 */
function romeModern(m: Mesher, s: Style, hw: number, hd: number, lv: number, orn: boolean): void {
  pad(m, hw * 2, hd * 2, s.ground);
  patch(m, -hw + 0.3, 1.8, hw - 0.3, hd - 0.2, COMMON.paving);
  const cz = -1.6;
  const bw = 7.6;
  const bd = 6.2;
  const rows = lv === 1 ? 2 : lv === 2 ? 3 : 4;
  const h = 2.9 + rows * 1.75 + 0.1;
  const top = hall(m, s, 0, cz, bw, bd, h, { roof: 'flat', ov: 0.1, windows: false, doorW: 2.0, plinth: 0.6 });
  hearth(m, s, 'flat', -2.8, cz - 2.2, wallTopOf(s, h) - 0.05, top);
  const y0 = PAD_Y + 0.6;
  for (const f of [0, 1, 2, 3] as const) {
    const n = f % 2 === 0 ? 5 : 4;
    const span = f % 2 === 0 ? bw : bd;
    onFace(m, 0, cz, bw, bd, f, () => {
      m.set(COMMON.black);
      for (let k = 0; k < rows; k++) {
        const y = y0 + 2.9 + k * 1.75;
        for (let i = 0; i < n; i++) {
          const u = -span / 2 + ((i + 0.5) * span) / n;
          const aw = Math.min(0.62, (span / n) * 0.42);
          m.box(u - aw, y, -0.02, u + aw, y + 0.95, 0.03);
          m.box(u - aw * 0.62, y + 0.95, -0.02, u + aw * 0.62, y + 1.22, 0.03);
        }
      }
    });
  }
  if (orn) accentBand(m, COMMON.gold, 0, cz, bw, bd, wallTopOf(s, h) + 0.6 - 0.5);
  steps(m, tone(s.stone, 1.04), -2.4, 2.4, cz + bd / 2 + 0.1, cz + bd / 2 + 1.3, PAD_Y, y0, 4);
  // The Dioscuri: statues on plinths at the corners of the steps.
  for (const sx of [-1, 1]) {
    m.set(s.stone).block(sx * 3.2, PAD_Y - 0.2, 2.4, 0.9, 1.3, 0.9);
    m.set(orn ? COMMON.gold : s.trim).block(sx * 3.2, PAD_Y + 1.1, 2.4, 0.32, 1.5, 0.32);
    m.block(sx * 3.2, PAD_Y + 2.6, 2.4, 0.22, 0.25, 0.22);
  }
  if (lv >= 4) forecourt(m, s, { zl: 1.9, zr: 1.9, gate: 1.8 }, orn);
  if (lv >= 5) cornerTowers(m, s, 4.4, orn);
  cornerBanner(m, s, lv, 1, 12.0, 2.8, 1.8);
}
