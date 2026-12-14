// Tinted MONO marker sprites for the minimap canvas (play-test icon round, docs/ICON_PROMPTS.md sheets 28
// and 29). A MONO icon file is a flat white silhouette; a sprite is that silhouette filled with one colour
// (globalCompositeOperation 'source-in') with an optional outline in a dark or white halo, drawn once into
// an offscreen canvas and cached per icon, colour, size and halo. Lookups go through nested maps keyed by
// the caller's own strings and numbers, so a draw that hits the cache allocates nothing. Null until the file has loaded: the
// caller draws its old canvas shape then and gets the sprite on a later redraw.

import { iconImage } from './iconFiles';

/** Halo round a sprite: none, near black (marks on terrain), white (the selected mark) or pale (a dark mark). */
export const HALO_NONE = 0;
export const HALO_DARK = 1;
export const HALO_WHITE = 2;
export const HALO_PALE = 3;
export type HaloKind = typeof HALO_NONE | typeof HALO_DARK | typeof HALO_WHITE | typeof HALO_PALE;

const HALO_COLORS = ['', 'rgba(8, 10, 14, 0.92)', '#ffffff', 'rgba(220, 216, 204, 0.9)'];

/** Sprites per category, id, colour, then a number packing size, halo width and halo kind. */
const sprites = new Map<string, Map<string, Map<string, Map<number, HTMLCanvasElement>>>>();

/** The cache number of a sprite: size and halo width rounded to device pixels (halo to half pixels). */
export function spriteKey(px: number, halo: number, kind: HaloKind): number {
  const size = Math.max(1, Math.round(px));
  const h = kind === HALO_NONE ? 0 : Math.max(0, Math.min(15, Math.round(halo * 2)));
  return (size * 16 + h) * 4 + kind;
}

/** Full side of a sprite canvas (the icon box plus room for the halo on both sides). */
export function spriteSide(px: number, halo: number, kind: HaloKind): number {
  const size = Math.max(1, Math.round(px));
  return kind === HALO_NONE ? size : size + 2 * Math.ceil(Math.round(halo * 2) / 2 + 0.5);
}

/** The silhouette `img` filled with `color` in a canvas `size` pixels square, centred in `side`. */
function filled(img: HTMLImageElement, color: string, size: number, side: number): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = side;
  c.height = side;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const o = (side - size) / 2;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, o, o, size, size);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, side, side);
  return c;
}

function build(img: HTMLImageElement, color: string, px: number, halo: number, kind: HaloKind): HTMLCanvasElement | null {
  const size = Math.max(1, Math.round(px));
  const side = spriteSide(px, halo, kind);
  const body = filled(img, color, size, side);
  if (body === null || kind === HALO_NONE) return body;
  const ring = filled(img, HALO_COLORS[kind]!, size, side);
  const out = document.createElement('canvas');
  out.width = side;
  out.height = side;
  const ctx = out.getContext('2d');
  if (!ctx || ring === null) return body;
  // The halo: the silhouette in the halo colour, stamped in eight directions round the body.
  const r = Math.round(halo * 2) / 2;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    ctx.drawImage(ring, Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.drawImage(body, 0, 0);
  return out;
}

/**
 * The MONO icon `category/id` as a sprite with an icon box `px` device pixels square, filled with `color`
 * (any CSS colour, used as the cache key: pass the same string each frame), with a `halo` pixel outline of
 * `kind`. Draw it centred: its side is spriteSide(px, halo, kind). Null until the file has loaded, or when
 * there is no file or no DOM (tests).
 */
export function markerSprite(
  category: string,
  id: string,
  color: string,
  px: number,
  halo = 0,
  kind: HaloKind = HALO_NONE,
): HTMLCanvasElement | null {
  // Plain gets first (no closures, no strings): the hot path of every redraw.
  let byId = sprites.get(category);
  if (byId === undefined) {
    byId = new Map();
    sprites.set(category, byId);
  }
  let byColor = byId.get(id);
  if (byColor === undefined) {
    byColor = new Map();
    byId.set(id, byColor);
  }
  const key = spriteKey(px, halo, kind);
  let bySize = byColor.get(color);
  const hit = bySize?.get(key);
  if (hit !== undefined) return hit;
  if (typeof document === 'undefined') return null;
  const img = iconImage(category, id);
  if (img === null) return null;
  const s = build(img, color, px, halo, kind);
  if (s === null) return null;
  if (bySize === undefined) {
    bySize = new Map();
    byColor.set(color, bySize);
  }
  bySize.set(key, s);
  return s;
}

/** Draw `sprite` centred on (x, y) in the current transform. */
export function drawSprite(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number): void {
  ctx.drawImage(sprite, x - sprite.width / 2, y - sprite.height / 2);
}
