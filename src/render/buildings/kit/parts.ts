// Building parts: the yard pad, halls (plinth, walls, framing, windows, door, roof), the roof forms of
// each nation and era, chimneys and banners. All in model space: y up, the front door looks along +z.

import { isExpansion } from '../../../data/nations';
import type { RGB } from '../../world/palette';
import type { Mesher, P3 } from './Mesher';
import { COMMON, mix, tone, type RoofKind, type Style } from './style';

/** Top of the yard pad; buildings stand on it. */
export const PAD_Y = 0.08;
/**
 * The pad and plinths reach this far down, so slopes show a foundation instead of a gap. Buildings
 * stand on the highest ground under them (render/buildings/placement.ts), so this covers the steepest
 * allowed rise (14 degrees) over the diagonal of the largest footprint (a 20 m wonder): about 7 m.
 */
export const FOUNDATION = -8;
/** Thickness of the pad's top slab; the foundation below it is a darker earth tone. */
const PAD_TOP = 0.15;

/** Face index: 0 front (+z), 1 right (+x), 2 back (-z), 3 left (-x). */
export type Face = 0 | 1 | 2 | 3;

const FACE_ANGLE = [0, Math.PI / 2, Math.PI, -Math.PI / 2] as const;

/**
 * Run `fn` in the frame of one wall face of a box centred at (cx, cz): local x runs along the face,
 * local z = 0 is the wall surface and +z points out. `fn` gets the half length of the face.
 */
export function onFace(m: Mesher, cx: number, cz: number, w: number, d: number, f: Face, fn: (half: number) => void): void {
  const even = f % 2 === 0;
  const dist = even ? d / 2 : w / 2;
  const a = FACE_ANGLE[f];
  m.push().move(cx + Math.sin(a) * dist, 0, cz + Math.cos(a) * dist).turn(a);
  fn(even ? w / 2 : d / 2);
  m.pop();
}

/** The yard: a slab over the whole footprint, on a foundation of darker earth for slopes. */
export function pad(m: Mesher, w: number, d: number, col: RGB, inset = 0.05, foundation: RGB = tone(col, 0.72)): void {
  m.set(col).box(-w / 2 + inset, PAD_Y - PAD_TOP, -d / 2 + inset, w / 2 - inset, PAD_Y, d / 2 - inset);
  m.set(foundation).box(-w / 2 + inset, FOUNDATION, -d / 2 + inset, w / 2 - inset, PAD_Y - PAD_TOP, d / 2 - inset);
}

/** A flat patch on the pad (paths, lawns, paving) a little above it. */
export function patch(m: Mesher, x0: number, z0: number, x1: number, z1: number, col: RGB, y = PAD_Y + 0.03): void {
  m.set(col).box(x0, PAD_Y - 0.02, z0, x1, y, z1);
}

export interface HallOpts {
  /** Roof form, or 'none' for a flat top (the caller adds something). Default: the style's roof. */
  roof?: RoofKind | 'none';
  /** Roof rise (m). Default from the roof form and span. */
  rise?: number;
  /** Eave overhang (m). */
  ov?: number;
  /** Ridge along x. Default: along the longer side. */
  ridgeX?: boolean;
  /** Front door on the +z face (default true), its centre x and width. */
  door?: boolean;
  doorX?: number;
  doorW?: number;
  windows?: boolean;
  /** Plinth height. Default by nation and era. */
  plinth?: number;
  wall?: RGB;
  /** Japanese hip-and-gable upper ends. */
  gables?: boolean;
  /** Japanese triangular gable on the front slope (castles). */
  frontGable?: boolean;
  /** Count this hall as a body for scaffolding (default true). */
  body?: boolean;
  /** Mid-height band (a second storey line). */
  storeys?: number;
  /** Timber framing on the walls. Default: the style's, unless the wall colour is overridden (stone). */
  frame?: boolean;
}

export function plinthOf(s: Style): number {
  if (s.nation === 'japan') return s.era === 1 ? 0.25 : 0.55;
  if (s.nation === 'egypt') return s.era === 1 ? 0.15 : 0.35;
  // Rome: a dressed stone plinth.
  if (s.nation === 'rome') return s.era === 1 ? 0.25 : 0.45;
  return s.era === 1 ? 0.15 : 0.35;
}

/** Default roof rise for a span (m). */
function riseFor(kind: RoofKind, span: number): number {
  switch (kind) {
    case 'thatch':
      return span * 0.62;
    case 'curved':
      return span * 0.46;
    case 'slate':
      return span * 0.45;
    case 'metal':
      return span * 0.22;
    case 'tile':
      return span * 0.3;
    case 'flat':
      return 0.6;
  }
}

/**
 * A walled hall on a plinth with framing, windows, door and roof. Returns the height of its top.
 * Keep `ov` worth of room between the walls and the footprint edge.
 */
export function hall(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, h: number, o: HallOpts = {}): number {
  const p = o.plinth ?? plinthOf(s);
  const kind = o.roof ?? s.roofKind;
  if (p > 0.01) m.set(s.stone).box(cx - w / 2 - 0.12, FOUNDATION, cz - d / 2 - 0.12, cx + w / 2 + 0.12, PAD_Y + p, cz + d / 2 + 0.12);
  const y0 = PAD_Y + p;
  const y1 = y0 + h;
  m.set(o.wall ?? s.wall).box(cx - w / 2, y0 - 0.05, cz - d / 2, cx + w / 2, y1, cz + d / 2);
  facade(m, s, cx, cz, w, d, y0, y1, o);
  let top = y1;
  if (kind !== 'none') {
    const ridgeX = o.ridgeX ?? w >= d;
    const span = ridgeX ? d : w;
    const ov = o.ov ?? (kind === 'thatch' ? 0.55 : kind === 'curved' ? 0.75 : kind === 'flat' ? 0.1 : 0.35);
    const rise = o.rise ?? riseFor(kind, span);
    top = roof(m, s, kind, cx, cz, w, d, y1, rise, ov, ridgeX, o);
  }
  if (o.body ?? true) m.body(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, y1);
  return top;
}

/** Walls dressing: framing, bands, windows and the door, by nation and era. */
export function facade(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y0: number, y1: number, o: HallOpts = {}): void {
  const h = y1 - y0;
  const storeys = o.storeys ?? (h > 5.2 ? 2 : 1);
  // Japanese walls: a dark wooden skirt and corner posts; England medieval: black and white framing.
  if (s.nation === 'japan' && s.era >= 2 && s.era <= 3) {
    m.set(s.timber).box(cx - w / 2 - 0.03, y0, cz - d / 2 - 0.03, cx + w / 2 + 0.03, y0 + Math.min(0.8, h * 0.25), cz + d / 2 + 0.03);
  }
  if (o.frame ?? (s.frame && (o.wall === undefined || o.wall === s.wall))) {
    m.set(s.timber);
    const t = 0.2;
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      m.box(cx + sx * (w / 2) - t / 2, y0, cz + sz * (d / 2) - t / 2, cx + sx * (w / 2) + t / 2, y1, cz + sz * (d / 2) + t / 2);
    }
    // Top plate and storey bands.
    band(m, cx, cz, w, d, y1 - 0.18, y1, 0.04);
    for (let k = 1; k < storeys; k++) band(m, cx, cz, w, d, y0 + (h * k) / storeys - 0.1, y0 + (h * k) / storeys + 0.08, 0.04);
    for (const f of [0, 1, 2, 3] as const) {
      onFace(m, cx, cz, w, d, f, (half) => {
        const n = Math.max(1, Math.round((half * 2) / (s.nation === 'england' ? 1.0 : 1.9)));
        for (let i = 1; i < n; i++) {
          const u = -half + (i / n) * half * 2;
          if (f === 0 && o.door !== false && Math.abs(u - (o.doorX ?? 0)) < (o.doorW ?? 1.3) / 2 + 0.2) continue;
          m.box(u - 0.07, y0, -0.02, u + 0.07, y1 - 0.18, 0.04);
        }
        // English medieval braces near the corners.
        if (s.nation === 'england') {
          const hb = h / storeys;
          for (let k = 0; k < storeys; k++) {
            const yb = y0 + k * hb;
            m.beam([-half + 0.1, yb + 0.15, 0.01], [-half + Math.min(1.4, half * 0.6), yb + hb - 0.25, 0.01], 0.12);
            m.beam([half - 0.1, yb + 0.15, 0.01], [half - Math.min(1.4, half * 0.6), yb + hb - 0.25, 0.01], 0.12);
          }
        }
      });
    }
  }
  if (s.nation === 'egypt' && s.era >= 2) {
    // A painted band under the roof line.
    m.set(s.era === 3 ? s.trim : s.accent);
    band(m, cx, cz, w, d, y1 - 0.32, y1 - 0.14, 0.03);
  }
  if (s.nation === 'rome' && s.era <= 3 && (o.wall === undefined || o.wall === s.wall)) {
    // Roman stucco: a Pompeian red dado (era 2) or a stone socle (eras 1 and 3), a cornice under the eaves.
    m.set(s.era === 2 ? COMMON.pompeian : tone(s.stone, 0.95));
    band(m, cx, cz, w, d, y0, y0 + Math.min(0.75, h * 0.22), 0.025);
    if (s.era >= 2) {
      m.set(s.trim);
      band(m, cx, cz, w, d, y1 - 0.22, y1, 0.06);
    }
  }
  if (s.era === 4) {
    m.set(s.trim);
    band(m, cx, cz, w, d, y1 - 0.2, y1, 0.05);
  }
  if (o.windows !== false) {
    for (const f of [0, 1, 2, 3] as const) {
      onFace(m, cx, cz, w, d, f, (half) => windowRow(m, s, half, y0, y1, storeys, f === 0 && o.door !== false ? (o.doorX ?? 0) : null, o.doorW ?? 1.3));
    }
  }
  if (o.door !== false) {
    onFace(m, cx, cz, w, d, 0, () => door(m, s, o.doorX ?? 0, y0, Math.min(h - 0.3, s.era >= 3 ? 2.4 : 2.0), o.doorW ?? 1.3));
  }
}

/** A band around a box (trim, plates), protruding `out`. */
export function band(m: Mesher, cx: number, cz: number, w: number, d: number, y0: number, y1: number, out: number): void {
  m.box(cx - w / 2 - out, y0, cz - d / 2 - out, cx + w / 2 + out, y1, cz + d / 2 + out);
}

/** Windows along one face (face frame), skipping the door. */
function windowRow(m: Mesher, s: Style, half: number, y0: number, y1: number, storeys: number, doorU: number | null, doorW: number): void {
  const h = y1 - y0;
  const hs = h / storeys;
  if (s.era === 4) {
    // Ribbon windows: a glass band per storey with mullions.
    for (let k = 0; k < storeys; k++) {
      const yb = y0 + k * hs + hs * 0.38;
      const yt = Math.min(y0 + (k + 1) * hs - 0.3, yb + hs * 0.42);
      if (yt - yb < 0.4 || half < 1.2) continue;
      const a = -half + 0.5;
      const b = half - 0.5;
      const segs: [number, number][] = [];
      if (k === 0 && doorU !== null) {
        if (doorU - doorW / 2 - 0.3 > a) segs.push([a, doorU - doorW / 2 - 0.3]);
        if (doorU + doorW / 2 + 0.3 < b) segs.push([doorU + doorW / 2 + 0.3, b]);
      } else segs.push([a, b]);
      for (const [u0, u1] of segs) {
        if (u1 - u0 < 0.5) continue;
        m.set(s.glass).box(u0, yb, -0.03, u1, yt, 0.04);
        m.set(s.trim);
        const n = Math.max(1, Math.round((u1 - u0) / 1.4));
        for (let i = 0; i <= n; i++) {
          const u = u0 + ((u1 - u0) * i) / n;
          m.box(u - 0.05, yb, 0.0, u + 0.05, yt, 0.07);
        }
      }
    }
    return;
  }
  const spacing = s.era === 1 ? 2.6 : s.era === 2 ? 2.0 : 1.5;
  const ww = s.era === 1 ? 0.45 : s.era === 2 ? 0.6 : 0.7;
  const wh = s.era === 1 ? 0.45 : s.era === 2 ? 0.75 : 1.2;
  const n = Math.floor((half * 2 - 0.8) / spacing);
  if (n < 1) return;
  for (let k = 0; k < storeys; k++) {
    const yc = y0 + k * hs + hs * (s.era === 1 ? 0.62 : 0.55);
    if (yc + wh / 2 > y0 + (k + 1) * hs - 0.2) continue;
    for (let i = 0; i < n; i++) {
      const u = -((n - 1) * spacing) / 2 + i * spacing;
      if (k === 0 && doorU !== null && Math.abs(u - doorU) < doorW / 2 + ww / 2 + 0.2) continue;
      windowAt(m, s, u, yc, ww, wh);
    }
  }
}

/** One window centred at (u, yc) on a face (face frame). */
export function windowAt(m: Mesher, s: Style, u: number, yc: number, ww: number, wh: number): void {
  if (s.era >= 3 && s.nation !== 'japan') {
    m.set(s.trim).box(u - ww / 2 - 0.08, yc - wh / 2 - 0.1, -0.02, u + ww / 2 + 0.08, yc + wh / 2 + 0.08, 0.05);
    m.set(s.glass).box(u - ww / 2, yc - wh / 2, -0.02, u + ww / 2, yc + wh / 2, 0.07);
    if (s.nation === 'egypt') {
      // Mashrabiya screens on the Ottoman-era houses.
      m.set(s.wood).box(u - ww / 2 - 0.05, yc - wh / 2 - 0.05, 0.05, u + ww / 2 + 0.05, yc + wh / 2 - 0.15, 0.3);
    } else if (s.nation === 'rome' && s.era === 3) {
      // Green persiane shutters folded back beside the window.
      m.set(COMMON.shutter).box(u - ww / 2 - 0.3, yc - wh / 2, 0.05, u - ww / 2 - 0.06, yc + wh / 2, 0.1);
      m.box(u + ww / 2 + 0.06, yc - wh / 2, 0.05, u + ww / 2 + 0.3, yc + wh / 2, 0.1);
    } else {
      m.set(s.trim).box(u - 0.03, yc - wh / 2, 0.06, u + 0.03, yc + wh / 2, 0.09);
      m.box(u - ww / 2, yc - 0.03, 0.06, u + ww / 2, yc + 0.03, 0.09);
    }
    return;
  }
  m.set(s.glass).box(u - ww / 2, yc - wh / 2, -0.02, u + ww / 2, yc + wh / 2, 0.04);
  if (s.nation === 'japan' && s.era >= 2) {
    // Lattice bars.
    m.set(s.timber);
    for (let i = -1; i <= 1; i++) m.box(u + i * ww * 0.3 - 0.025, yc - wh / 2, 0.03, u + i * ww * 0.3 + 0.025, yc + wh / 2, 0.07);
  } else if (s.nation === 'egypt' && s.era === 2) {
    m.set(s.trim).box(u - ww / 2 - 0.06, yc + wh / 2, -0.02, u + ww / 2 + 0.06, yc + wh / 2 + 0.12, 0.06);
  } else if (s.nation === 'england' && s.era === 2) {
    m.set(s.timber).box(u - ww / 2 - 0.05, yc - wh / 2 - 0.06, -0.02, u + ww / 2 + 0.05, yc - wh / 2, 0.08);
  } else if (s.nation === 'rome') {
    // A red brick arch course over the opening.
    m.set(COMMON.brick).box(u - ww / 2 - 0.08, yc + wh / 2, -0.02, u + ww / 2 + 0.08, yc + wh / 2 + 0.14, 0.06);
  }
}

/** Front door centred at u on a face (face frame), with a nation touch (noren in player colour). */
export function door(m: Mesher, s: Style, u: number, y0: number, h: number, w: number): void {
  m.set(s.door).box(u - w / 2, y0 - 0.02, -0.02, u + w / 2, y0 + h, 0.05);
  // The two door leaves meet over a dark reveal, with a pair of bronze pulls.
  const pw = w / 2 - 0.035;
  const low = y0 + 0.025;
  const high = y0 + h - 0.04;
  for (const dir of [-1, 1]) {
    const left = dir < 0 ? u - pw : u + 0.022;
    const right = dir < 0 ? u - 0.022 : u + pw;
    m.set(mix(s.door, s.wood, 0.38)).quad([left, low, 0.07], [right, low, 0.07], [right, high, 0.07], [left, high, 0.07], [0, 0, 1]);
    m.set(COMMON.gold).block(u + dir * w * 0.115, y0 + h * 0.39, 0.084, 0.085, 0.14, 0.052);
    if (s.nation !== 'japan' && s.era < 4) for (const ratio of [0.21, 0.76]) {
      const hy = y0 + h * ratio;
      m.set(s.metal).quad([left, hy, 0.08], [right, hy, 0.08], [right, hy + 0.075, 0.08], [left, hy + 0.075, 0.08], [0, 0, 1]);
    }
  }
  if (s.nation === 'japan') {
    // Noren curtain over the door in the owner's colour.
    for (const dir of [-1, 1]) {
      const x = u + dir * (w * 0.25 + 0.035);
      m.player(0.94).block(x, y0 + h * 0.55, 0.097, w * 0.5 + 0.03, h * 0.45 + 0.05, 0.04);
      const y = y0 + h * 0.78;
      const r = Math.min(0.17, w * 0.14);
      m.set(COMMON.white).quad([x, y + r, 0.126], [x + r, y, 0.126], [x, y - r, 0.126], [x - r, y, 0.126], [0, 0, 1]);
    }
    m.set(s.timber).box(u - w / 2 - 0.15, y0 + h, -0.02, u + w / 2 + 0.15, y0 + h + 0.15, 0.1);
  } else if (s.nation === 'egypt') {
    m.set(s.era === 1 ? s.timber : s.trim).box(u - w / 2 - 0.2, y0 + h, -0.02, u + w / 2 + 0.2, y0 + h + 0.25, 0.1);
    m.set(s.accent).box(u - w / 2 - 0.12, y0, 0.0, u - w / 2, y0 + h, 0.06);
    m.box(u + w / 2, y0, 0.0, u + w / 2 + 0.12, y0 + h, 0.06);
  } else if (s.nation === 'rome') {
    // A dressed stone frame and a jutting lintel.
    m.set(s.era === 1 ? s.timber : s.stone).box(u - w / 2 - 0.14, y0, -0.02, u + w / 2 + 0.14, y0 + h + 0.1, 0.04);
    m.set(s.era === 1 ? s.timber : s.trim).box(u - w / 2 - 0.26, y0 + h + 0.1, -0.02, u + w / 2 + 0.26, y0 + h + 0.26, 0.12);
    m.set(s.door).box(u - w / 2, y0, 0.0, u + w / 2, y0 + h, 0.06);
  } else {
    m.set(s.era >= 3 ? s.trim : s.timber).box(u - w / 2 - 0.1, y0, -0.02, u + w / 2 + 0.1, y0 + h + 0.12, 0.035);
    m.set(s.door).box(u - w / 2, y0, 0.0, u + w / 2, y0 + h, 0.06);
  }
}

/** Dispatch a roof form over a w by d wall box whose top is at y. Returns the roof's top height. */
export function roof(m: Mesher, s: Style, kind: RoofKind, cx: number, cz: number, w: number, d: number, y: number, rise: number, ov: number, ridgeX: boolean, o: HallOpts = {}): number {
  // Expansion nations build the shared kit's pitched roofs in their own form.
  if (isExpansion(s.nation) && (kind === 'thatch' || kind === 'slate')) kind = s.roofKind;
  switch (kind) {
    case 'thatch': {
      // A farmhouse can retain its straw roof long after the town adopts slate tiles.
      const straw = s.roofKind === 'thatch' ? s.roof : COMMON.straw2;
      const edge = s.roofKind === 'thatch' ? s.roofEdge : tone(straw, 0.68);
      return gableRoof(m, cx, cz, w, d, y, rise, ov, ridgeX, straw, edge, o.wall ?? s.wall, 0.38, 5, 'thatch');
    }
    case 'slate': {
      // Rome roofs its stone buildings in tile too.
      if (s.roofKind === 'tile') return tileRoof(m, s, cx, cz, w, d, y, rise, ov, ridgeX, o.wall ?? s.wall);
      // Slate on stone buildings of thatch-roofed eras.
      const own = s.roofKind === 'slate';
      return gableRoof(m, cx, cz, w, d, y, rise, ov, ridgeX, own ? s.roof : COMMON.slate, own ? s.roofEdge : COMMON.slateEdge, o.wall ?? s.wall, 0.12, Math.max(3, Math.round(rise * 2.2)), 'slate');
    }
    case 'metal':
      return gableRoof(m, cx, cz, w, d, y, rise, ov, ridgeX, s.metal, tone(s.metal, 0.8), o.wall ?? s.wall, 0.06, Math.max(4, Math.round((ridgeX ? w : d) * 1.6)), 'metal');
    case 'tile':
      return tileRoof(m, s, cx, cz, w, d, y, rise, ov, ridgeX, o.wall ?? s.wall);
    case 'curved':
      return curvedRoof(m, s, cx, cz, w, d, y, rise, ov, o.gables ?? true, o.frontGable ?? false, o.wall ?? s.wall);
    case 'flat':
      return flatRoof(m, s, cx, cz, w, d, y, ov);
  }
}

/** Roman terracotta roof: a low gable with imbrex rows down the slope, in the style's tile colours. */
export function tileRoof(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y: number, rise: number, ov: number, ridgeX: boolean, gableCol: RGB): number {
  const len = (ridgeX ? w : d) + 2 * Math.min(ov, 0.45);
  return gableRoof(m, cx, cz, w, d, y, rise, ov, ridgeX, s.roof, s.roofEdge, gableCol, 0.12, Math.max(4, Math.round(len / 0.42)), 'tile');
}

/**
 * Gable roof with thickness. `stripes` > 0 splits each plane into courses: along the slope for metal
 * (ribs) and tile (imbrex rows), across it for slate (rows). Gable ends are filled in the wall colour.
 */
export function gableRoof(m: Mesher, cx: number, cz: number, w: number, d: number, y: number, rise: number, ov: number, ridgeX: boolean, col: RGB, edge: RGB, gableCol: RGB, thick: number, stripes: number, look: 'thatch' | 'slate' | 'metal' | 'tile'): number {
  m.push().move(cx, 0, cz);
  if (!ridgeX) m.turn(Math.PI / 2);
  const hl = (ridgeX ? w : d) / 2;
  const hs = (ridgeX ? d : w) / 2;
  // Let the lip clear protruding timbers and cornices. Otherwise a dark line of
  // wall framing pokes through both slopes on the steeper cottages.
  const clearance = Math.min(thick * 0.85, ov * 0.55, rise * 0.35);
  const slope = (rise - clearance) / hs;
  const ey = y + clearance - ov * slope;
  const el = hl + Math.min(ov, 0.45);
  const top = y + rise;
  const jit = m.jitter;
  if (look === 'thatch') m.jitter = 0.07;
  for (const side of [1, -1] as const) {
    const up: P3 = [0, 1, side * slope];
    const a: P3 = [-el, ey, side * (hs + ov)];
    const b: P3 = [el, ey, side * (hs + ov)];
    const c: P3 = [el, top, 0];
    const dd: P3 = [-el, top, 0];
    // The roof has a solid underside. The visible skin is a folded sheet:
    // alternating sloped lips cast shade across the courses below them.
    m.set(stripes > 0 ? edge : col).slab(a, b, c, dd, thick, up);
    if (stripes <= 0) continue;
    if (look === 'tile' || look === 'metal') {
      const step = (2 * el) / stripes;
      const peak = look === 'tile' ? 0.1 : 0.068;
      for (let i = 0; i < stripes; i++) {
        const x = -el + step * i;
        // The raised crowns run continuously from the fascia into the ridge.
        const high = x + step * (look === 'tile' ? 0.55 : 0.84);
        m.set(tone(col, i % 3 === 1 ? 1.06 : 0.97));
        m.quad([x, ey, a[2]], [high, ey + peak, a[2]], [high, top + peak * 0.55, 0], [x, top, 0], up);
        m.set(tone(col, look === 'tile' ? 0.82 : 0.71));
        m.quad([high, ey + peak, a[2]], [x + step, ey, a[2]], [x + step, top, 0], [high, top + peak * 0.55, 0], up);
        m.tri([x, ey, a[2]], [high, ey + peak, a[2]], [x + step, ey, a[2]], [0, 0, side]);
      }
    } else {
      const straw = look === 'thatch';
      const n = Math.min(stripes, Math.max(2, Math.floor((hs + ov) * 2.2)));
      const lip = straw ? 0.105 : 0.062;
      for (let i = 0; i < n; i++) {
        const z0 = side * (hs + ov) * (1 - i / n);
        const z1 = side * (hs + ov) * (1 - (i + 1) / n);
        const lo = ey + (top - ey) * (i / n);
        const hi = ey + (top - ey) * ((i + 1) / n);
        m.set(tone(col, 0.84 + i * 0.29 / n + (i % 2) * 0.055));
        m.quad([-el, lo + lip, z0], [el, lo + lip, z0], [el, hi, z1], [-el, hi, z1], up);
        m.set(edge).quad([-el, lo, z0], [el, lo, z0], [el, lo + lip, z0], [-el, lo + lip, z0], [0, 0, side]);
        for (const x of [-el, el])
          m.tri([x, lo, z0], [x, lo + lip, z0], [x, hi, z1], [x, 0, 0]);
      }
      // Bound sheaves at the ridge. Four low-profile lashings on larger roofs.
      if (straw && hl >= 1.4) {
        for (const f of [-0.76, -0.26, 0.26, 0.76]) {
          const x = f * el;
          const z = side * (hs + ov) * Math.min(0.38, 0.85 / (hs + ov));
          const yp = top - slope * Math.abs(z) + lip;
          m.set(edge).quad([x - 0.055, top + lip, 0], [x + 0.055, top + lip, 0], [x + 0.055, yp, z], [x - 0.055, yp, z], up);
        }
      }
    }
  }
  m.jitter = jit;
  // Gable ends.
  m.set(gableCol);
  for (const end of [1, -1] as const) {
    m.tri([end * hl, y - 0.02, -hs], [end * hl, y - 0.02, hs], [end * hl, top - thick, 0], [end, 0, 0]);
    if (look === 'thatch' || look === 'slate') {
      // Timber king post and tie on the visible gable.
      m.set(edge).box(end * hl - 0.04, y - 0.08, -hs, end * hl + 0.04, y + 0.06, hs);
      m.block(end * hl, y, 0, 0.15, rise - thick * 0.7, 0.12);
      m.set(gableCol);
    }
  }
  // Ridge.
  m.set(edge);
  if (look === 'thatch') m.rod([-el - 0.05, top - 0.05, 0], [el + 0.05, top - 0.05, 0], 0.26, 6);
  else m.box(-el - 0.02, top - 0.12, -0.12, el + 0.02, top + 0.06, 0.12);
  m.pop();
  return top + 0.1;
}

/**
 * Japanese curved hip roof: shallow at the eaves and steep near the ridge, corners swept up, tile rows,
 * a dark fascia, ridge cap with end tiles and hip ridges. With `gables`, the upper ends become small
 * gables (irimoya). With `frontGable`, a triangular gable sits on the front slope (castle style).
 */
export function curvedRoof(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y: number, rise: number, ov: number, gables: boolean, frontGable: boolean, gableCol: RGB): number {
  const ex = w / 2 + ov;
  const ez = d / 2 + ov;
  const alongX = w >= d;
  let rx = alongX ? Math.max(0, (w - d) / 2) : 0;
  let rz = alongX ? 0 : Math.max(0, (d - w) / 2);
  const T = [0, 0.42, 1];
  const H = [-0.12, rise * 0.24, rise];
  const ringX: number[] = [];
  const ringZ: number[] = [];
  for (const t of T) {
    ringX.push(ex + (rx - ex) * t);
    ringZ.push(ez + (rz - ez) * t);
  }
  if (gables) {
    if (alongX) rx = Math.max(rx, ringX[1]! - 0.4);
    else rz = Math.max(rz, ringZ[1]! - 0.4);
    ringX[2] = rx;
    ringZ[2] = rz;
  }
  const up = ov * 0.42;
  const lifts = [up, up * 0.22, 0];
  const tiles = s.roof;
  const tilesB = tone(s.roof, 0.81);
  // Segments per edge from the eave length (tile rows).
  const segX = Math.max(2, Math.round((2 * ex) / 0.75));
  const segZ = Math.max(2, Math.round((2 * ez) / 0.75));
  const pt = (k: number, e: number, u: number): P3 => {
    const hx = ringX[k]!;
    const hz = ringZ[k]!;
    let x = 0;
    let z = 0;
    switch (e) {
      case 0:
        x = -hx + 2 * hx * u;
        z = hz;
        break;
      case 1:
        x = hx;
        z = hz - 2 * hz * u;
        break;
      case 2:
        x = hx - 2 * hx * u;
        z = -hz;
        break;
      default:
        x = -hx;
        z = -hz + 2 * hz * u;
    }
    const corner = Math.abs(u - 0.5) * 2;
    // A subtle raised rib on alternate tile joints, flattening at the ridge.
    const seg = e % 2 === 0 ? segX : segZ;
    const rib = k < 2 && u > 0 && u < 1 && Math.round(u * seg) % 2 === 1 ? 0.064 : 0;
    return [cx + x, y + H[k]! + lifts[k]! * corner * corner * corner + rib, cz + z];
  };
  const NORM: P3[] = [
    [0, 1, 1],
    [1, 1, 0],
    [0, 1, -1],
    [-1, 1, 0],
  ];
  for (let e = 0; e < 4; e++) {
    const n = e % 2 === 0 ? segX : segZ;
    const short = alongX ? e % 2 === 1 : e % 2 === 0;
    for (let i = 0; i < n; i++) {
      const u0 = i / n;
      const u1 = (i + 1) / n;
      for (let k = 0; k < 2; k++) {
        if (gables && short && k === 1) m.set(gableCol);
        else m.set(i % 2 === 0 ? tiles : tilesB);
        m.quad(pt(k, e, u0), pt(k, e, u1), pt(k + 1, e, u1), pt(k + 1, e, u0), NORM[e]!);
      }
      // Fascia under the eave and the soffit back to the wall.
      const a = pt(0, e, u0);
      const b = pt(0, e, u1);
      const out = NORM[e]!;
      m.set(s.roofEdge).quad(a, b, [b[0], b[1] - 0.2, b[2]], [a[0], a[1] - 0.2, a[2]], [out[0], 0, out[2]]);
      const hw = w / 2;
      const hd = d / 2;
      const wall = (u: number): P3 => {
        switch (e) {
          case 0:
            return [cx - hw + 2 * hw * u, y - 0.05, cz + hd];
          case 1:
            return [cx + hw, y - 0.05, cz + hd - 2 * hd * u];
          case 2:
            return [cx + hw - 2 * hw * u, y - 0.05, cz - hd];
          default:
            return [cx - hw, y - 0.05, cz - hd + 2 * hd * u];
        }
      };
      m.set(s.timber).quad([a[0], a[1] - 0.2, a[2]], [b[0], b[1] - 0.2, b[2]], wall(u1), wall(u0), [0, -1, 0]);
    }
  }
  // Hip ridges.
  m.set(s.roofEdge);
  for (const u of [0, 1]) {
    for (let e = 0; e < 4; e++) {
      const p0 = pt(0, e, u);
      const p1 = pt(1, e, u);
      const p2 = pt(2, e, u);
      m.beam([p0[0], p0[1] + 0.08, p0[2]], [p1[0], p1[1] + 0.08, p1[2]], 0.17);
      if (!gables) m.beam([p1[0], p1[1] + 0.08, p1[2]], [p2[0], p2[1] + 0.08, p2[2]], 0.17);
    }
  }
  // Ridge cap and end tiles.
  const top = y + rise;
  if (rx > 0.05 || rz > 0.05) {
    m.box(cx - rx - 0.15, top - 0.08, cz - rz - 0.15, cx + rx + 0.15, top + 0.24, cz + rz + 0.15);
    for (const sgn of [-1, 1]) {
      const ox = alongX ? sgn * (rx + 0.05) : 0;
      const oz = alongX ? 0 : sgn * (rz + 0.05);
      m.block(cx + ox, top + 0.1, cz + oz, 0.34, 0.42, 0.34);
      if (s.era >= 3) {
        // Shachihoko: gold fish ornaments on castle and hall ridges.
        m.set(s.accent2).tbox(cx + ox * 0.98, top + 0.45, cz + oz * 0.98, 0.18, 0.4, 0.3, alongX ? 0 : Math.PI / 2);
        m.set(s.roofEdge);
      }
    }
  } else {
    m.cyl(cx, cz, top - 0.1, top + 0.35, 0.22, 0.12, 6);
    m.set(s.accent2).cyl(cx, cz, top + 0.35, top + 0.75, 0.12, 0.0, 6);
  }
  if (frontGable) {
    // Chidori gable on the front slope.
    const gz = cz + ringZ[1]! - 0.1;
    const gy = y + H[1]! - 0.05;
    const gw = Math.min(w * 0.3, 1.8);
    const gh = rise * 0.55;
    const back = cz + Math.max(rz, 0) * 0.3;
    m.set(gableCol).tri([cx - gw, gy, gz], [cx + gw, gy, gz], [cx, gy + gh, gz], [0, 0, 1]);
    m.set(tiles);
    m.slab([cx - gw - 0.25, gy - 0.12, gz + 0.3], [cx - gw - 0.25, gy - 0.12 + (gh * 0.15), back], [cx, gy + gh + 0.1, back], [cx, gy + gh + 0.1, gz + 0.3], 0.1, [-1, 1, 0]);
    m.slab([cx + gw + 0.25, gy - 0.12, gz + 0.3], [cx + gw + 0.25, gy - 0.12 + (gh * 0.15), back], [cx, gy + gh + 0.1, back], [cx, gy + gh + 0.1, gz + 0.3], 0.1, [1, 1, 0]);
  }
  return top + 0.3;
}

/** Flat roof with a parapet; Egyptian touches by era (palm-log beam ends, merlons, cornice). */
export function flatRoof(m: Mesher, s: Style, cx: number, cz: number, w: number, d: number, y: number, ov: number): number {
  const x0 = cx - w / 2 - ov;
  const x1 = cx + w / 2 + ov;
  const z0 = cz - d / 2 - ov;
  const z1 = cz + d / 2 + ov;
  // Rome's modern flat roofs are pale travertine gravel, not its tile colour.
  m.set(s.nation === 'rome' ? tone(s.stone, 0.86) : s.roof).box(x0, y - 0.05, z0, x1, y + 0.18, z1);
  const ph = s.era === 4 ? 0.35 : 0.5;
  const t = 0.22;
  // Painted cornice below the parapet and dressed corner stones.
  const trim = s.nation === 'egypt' && s.era < 4 ? s.accent : tone(s.trim, 0.82);
  m.set(trim).box(x0 - 0.035, y - 0.035, z0 - 0.035, x1 + 0.035, y + 0.07, z1 + 0.035);
  for (const x of [x0 + 0.13, x1 - 0.13]) for (const z of [z0 + 0.13, z1 - 0.13]) {
    m.set(s.trim).block(x, y + 0.18, z, 0.32, ph + 0.09, 0.32);
  }
  m.set(s.wall2);
  m.box(x0, y + 0.18, z0, x1, y + 0.18 + ph, z0 + t);
  m.box(x0, y + 0.18, z1 - t, x1, y + 0.18 + ph, z1);
  m.box(x0, y + 0.18, z0 + t, x0 + t, y + 0.18 + ph, z1 - t);
  m.box(x1 - t, y + 0.18, z0 + t, x1, y + 0.18 + ph, z1 - t);
  let top = y + 0.18 + ph;
  if (s.nation === 'egypt' && s.era === 1) {
    // Palm-log roof beams poke out of the walls.
    m.set(s.timber);
    const n = Math.max(2, Math.floor(w / 0.8));
    for (let i = 0; i < n; i++) {
      const x = cx - w / 2 + 0.4 + (i * (w - 0.8)) / Math.max(1, n - 1);
      m.rod([x, y - 0.22, cz + d / 2 - 0.05], [x, y - 0.22, cz + d / 2 + 0.38], 0.09, 5);
      m.rod([x, y - 0.22, cz - d / 2 + 0.05], [x, y - 0.22, cz - d / 2 - 0.38], 0.09, 5);
    }
  } else if (s.nation === 'egypt' && s.era === 2) {
    // Stepped merlons.
    m.set(s.wall2);
    const yb = y + 0.18 + ph;
    const step = 0.7;
    for (const [ax, az, bx, bz] of [
      [x0, z1 - t / 2, x1, z1 - t / 2],
      [x0, z0 + t / 2, x1, z0 + t / 2],
      [x0 + t / 2, z0, x0 + t / 2, z1],
      [x1 - t / 2, z0, x1 - t / 2, z1],
    ] as const) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.floor(len / step));
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        const px = ax + (bx - ax) * f;
        const pz = az + (bz - az) * f;
        m.block(px, yb, pz, 0.26, 0.28, 0.26);
      }
    }
    top += 0.28;
  } else if (s.nation === 'egypt' && s.era === 3) {
    m.set(s.trim);
    m.box(x0 - 0.06, y + 0.05, z0 - 0.06, x1 + 0.06, y + 0.2, z1 + 0.06);
  }
  return top;
}

/** A thatched cone roof over a round wall (roundhouses). Returns its top. */
export function coneRoof(m: Mesher, s: Style, cx: number, cz: number, r: number, y: number, rise: number, ov: number, n = 10): number {
  const jit = m.jitter;
  m.jitter = 0.07;
  const R = r + ov;
  const ey = y - ov * (rise / r) * 0.6;
  m.set(s.roof).cyl(cx, cz, ey, y + rise, R, 0, n, false);
  m.set(s.roofEdge).cyl(cx, cz, ey - 0.28, ey, R, R, n, false);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    m.tri([cx, ey - 0.28, cz], [cx + Math.sin(a0) * R, ey - 0.28, cz + Math.cos(a0) * R], [cx + Math.sin(a1) * R, ey - 0.28, cz + Math.cos(a1) * R], [0, -1, 0]);
  }
  m.jitter = jit;
  m.set(s.roofEdge).cyl(cx, cz, y + rise - 0.5, y + rise + 0.25, 0.25, 0.08, 6);
  return y + rise + 0.25;
}

/** A chimney stack on a roof at (x, z) from y0 to y1, with its smoke vent at the top. */
export function chimney(m: Mesher, s: Style, x: number, z: number, y0: number, y1: number, size = 0.55): void {
  m.set(s.nation === 'england' && s.era >= 3 ? tone(s.wall, 0.9) : s.stone).block(x, y0, z, size, y1 - y0, size);
  m.set(tone(s.stone, 0.7)).block(x, y1, z, size + 0.12, 0.12, size + 0.12);
  m.set(COMMON.black).block(x, y1 + 0.12, z, size * 0.5, 0.08, size * 0.5);
  m.vent(x, y1 + 0.1, z);
}

/**
 * A smoke vent in a roof at (x, z): `top` is the roof's top there (a ridge or an apex); the smoke
 * starts a little inside it, so it reads as rising out of the roof.
 */
export function roofVent(m: Mesher, x: number, z: number, top: number): void {
  m.vent(x, top - 0.15, z);
}

/** Top of the walls of a hall `h` m high on the style's plinth (as `hall` builds it). */
export function wallTopOf(s: Style, h: number): number {
  return PAD_Y + plinthOf(s) + h;
}

/**
 * The hearth of a hall roofed with `kind`, at (x, z) on its roof (on the ridge line of a pitched
 * roof): `wallTop` is the top of its walls and `top` the roof's. Where the style builds chimneys
 * (England from era 2, every nation's modern era) a stack rises through the roof; elsewhere the smoke
 * leaves by a vent in the ridge, or just above a flat roof's surface (inside its parapet).
 */
export function hearth(m: Mesher, s: Style, kind: RoofKind, x: number, z: number, wallTop: number, top: number): void {
  if ((s.nation === 'england' && s.era >= 2) || s.era === 4) {
    chimney(m, s, x, z, wallTop - 0.2, kind === 'flat' ? top + 1.0 : top + 0.6, 0.5);
    return;
  }
  if (kind === 'flat') m.vent(x, wallTop + 0.25, z);
  else roofVent(m, x, z, top);
}

export type BannerKind = 'flag' | 'nobori' | 'pennant' | 'vexillum';

// Cut the stripe and both diamonds into the cloth. Separate decals can pass through
// a swaying panel because the GPU interpolates wind between different vertices.
function noboriCloth(m: Mesher, s: Style, top: number, fw: number, fh: number, dir: 1 | -1): void {
  const normal: P3 = [0, 0, 1];
  const mid = dir * (fw + 0.06) / 2;
  const half = (fw - 0.06) / 2;
  const point = (dx: number, drop: number): P3 => [mid + dx, top - 0.3 - drop, 0];
  const jitter = m.jitter;
  m.jitter = 0;

  // Each row runs from both hems to the centre, leaving a diamond-shaped opening
  // wherever the inner edges diverge. All shared edges have identical sway weights.
  let y = 0, gap = 0;
  function row(next: number, opening = 0): void {
    for (const side of [-1, 1]) {
      m.panel(point(side * half, y), point(side * gap, y),
        point(side * opening, next), point(side * half, next), normal);
    }
    y = next;
    gap = opening;
  }
  m.player();
  row(0.2);
  m.set(s.accent2);
  row(0.32);
  m.player();
  if (fh >= 1.35 && fw >= 0.45) {
    const centre = fh * 0.42;
    const r = Math.min(fw * 0.31, fh * 0.15);
    for (const [cy, radius] of [[centre, r], [centre + r * 1.64, r * 0.47]] as const) {
      row(cy - radius);
      row(cy, radius);
      row(cy + radius);
      m.set(COMMON.canvas).panel(point(-radius, cy), point(0, cy - radius),
        point(radius, cy), point(0, cy + radius), normal);
      m.player();
    }
  }
  row((y + fh) / 2);
  row(fh);
  m.jitter = jitter;
}

/**
 * A pole with a player-colour banner. The cloth hangs from the pole toward local +x (`dir` 1) or -x.
 * Banners sway in the wind (vertex shader), so their cloth is split into strips.
 */
export function banner(m: Mesher, s: Style, x: number, z: number, y0: number, poleH: number, fw: number, fh: number, kind: BannerKind, dir: 1 | -1 = 1): void {
  const top = y0 + poleH;
  // Rome flies vexilla (a cloth hung from a crossbar under an eagle) until its modern era.
  if (s.nation === 'rome' && s.era <= 3 && kind === 'flag') kind = 'vexillum';
  m.set(s.era === 4 ? s.metal : s.timber).cyl(x, z, y0, top, 0.07, 0.05, 6);
  if (kind === 'vexillum') {
    // The eagle: a gold body with spread wings.
    m.set(COMMON.gold).block(x, top, z, 0.14, 0.24, 0.14);
    m.box(x - 0.34, top + 0.12, z - 0.03, x + 0.34, top + 0.22, z + 0.03);
  } else m.set(s.era === 1 ? s.timber : COMMON.gold).cyl(x, z, top, top + 0.22, 0.09, 0.0, 6);
  const [axX, axZ] = m.axisZ();
  // The cloth plane's normal is the local z axis: sway along whichever model axis it is closest to.
  const alongZ = Math.abs(axZ) >= Math.abs(axX);
  const sign = alongZ ? 1 : -1;
  m.push().move(x, 0, z);
  const strips = 4;
  if (kind === 'nobori') {
    // Japanese vertical banner: a crossbar at the top and a tall narrow cloth along the pole.
    m.set(s.timber).box(0, top - 0.32, -0.03, dir * (fw + 0.05), top - 0.26, 0.03);
    m.sway = (lx, ly) => sign * Math.min(1, Math.abs(lx) / fw) * 0.5 * Math.min(1, (top - ly) / fh + 0.2);
    noboriCloth(m, s, top, fw, fh, dir);
    m.sway = null;
  } else if (kind === 'vexillum') {
    // The crossbar and the cloth hanging from it, swinging at its foot, with a gold band and fringe.
    m.set(s.timber).box(Math.min(0, dir * (fw + 0.05)), top - 0.16, -0.03, Math.max(0, dir * (fw + 0.05)), top - 0.08, 0.03);
    const hh = fh * 1.25;
    const yt = top - 0.16;
    m.sway = (_lx, ly) => sign * 0.6 * Math.min(1, Math.max(0, (yt - ly) / hh));
    m.player(1);
    for (let i = 0; i < strips; i++) {
      const y1 = yt - (i * hh) / strips;
      const y2 = yt - ((i + 1) * hh) / strips;
      m.panel([dir * 0.06, y1, 0], [dir * fw, y1, 0], [dir * fw, y2, 0], [dir * 0.06, y2, 0], [0, 0, 1]);
    }
    const u0 = Math.min(dir * 0.06, dir * fw);
    const u1 = Math.max(dir * 0.06, dir * fw);
    m.set(s.accent2);
    m.box(u0, yt - hh * 0.3, -0.014, u1, yt - hh * 0.22, 0.014);
    m.box(u0, yt - hh - 0.1, -0.02, u1, yt - hh + 0.02, 0.02);
    m.sway = null;
  } else if (kind === 'pennant') {
    m.sway = (lx) => sign * Math.min(1, Math.abs(lx) / fw);
    m.player(1);
    const y1 = top - 0.1;
    m.panelTri([0, y1, 0], [dir * fw, y1 - fh / 2, 0], [0, y1 - fh, 0], [0, 0, 1]);
    m.sway = null;
  } else {
    m.sway = (lx) => sign * Math.min(1, Math.abs(lx) / fw);
    for (let i = 0; i < strips; i++) {
      const x0 = (dir * (i * fw)) / strips;
      const x1 = (dir * ((i + 1) * fw)) / strips;
      m.player(i === strips - 1 ? 0.85 : 1);
      m.panel([x0, top - 0.08, 0], [x1, top - 0.08, 0], [x1, top - 0.08 - fh, 0], [x0, top - 0.08 - fh, 0], [0, 0, 1]);
    }
    // A band of the nation's colour across the flag.
    m.set(mix(s.accent, s.accent2, s.nation === 'egypt' ? 1 : 0));
    m.sway = (lx) => sign * Math.min(1, Math.abs(lx) / fw);
    m.box(0, top - 0.08 - fh * 0.58, -0.014, dir * fw, top - 0.08 - fh * 0.42, 0.014);
    m.sway = null;
  }
  m.pop();
}
