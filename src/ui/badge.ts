// Squad badge: a heater shield in player colour with a white glyph for the unit line (siege engines,
// chariots, slingers and fire pot throwers get their own), plus an optional status mark in the top-right
// corner (crossed swords when engaged, a white flag when retreating).
// Drawn with Canvas 2D (no three.js) so the strategic icons and the HUD cards share one look.
// Play-test icons (2026-10-29): the MONO files badges/<glyph>.png and roles/<role>.png (flat white
// silhouettes) replace the drawn glyphs, tinted like them. Until a file has loaded the old glyph shows, and
// the canvas is drawn again once it has (onBadgeArt tells cached textures to upload again).

import type { UnitLine, UnitRole, UnitTypeDef } from '../data/units';
import { cssColor, shade } from './dom';
import { iconFile, iconImage } from './iconFiles';

/**
 * What a badge shows: a unit line, or a more telling glyph for some units (milestone 4): siege engines by
 * kind (ram, ladder, stone thrower, bolt thrower; bombards use the cannon), chariots, slings and fire pots.
 */
export type BadgeGlyph =
  | UnitLine
  | 'ram'
  | 'ladder'
  | 'catapult'
  | 'bolt'
  | 'chariot'
  | 'sling'
  | 'firepot'
  | 'hero'
  | 'general'
  | 'engineer';

/** The badge glyph of a unit type. No allocation. */
export function glyphOf(type: UnitTypeDef): BadgeGlyph {
  if (type.special === 'hero') return 'hero';
  // Play-test icons: generals and engineers have their own badges (a diamond before).
  if (type.special === 'general') return 'general';
  if (type.special === 'engineer') return 'engineer';
  switch (type.gun) {
    case 'ram':
      return 'ram';
    case 'ladder':
      return 'ladder';
    case 'ishihajiki':
    case 'manjaniq':
    case 'trebuchet':
    case 'warwolf':
      return 'catapult';
    case 'oyumi':
    case 'ballista':
      return 'bolt';
    case 'ozutsu':
    case 'midfa':
    case 'bombard':
      return 'artillery';
    default:
      break;
  }
  if (type.mount === 'chariot') return 'chariot';
  if (type.weapon === 'sling') return 'sling';
  if (type.weapon === 'throw') return 'firepot';
  return type.line;
}

/** Shield box as fractions of the badge size. Leaves room for the selected outline. */
const L = 0.17;
const R = 0.83;
const T = 0.11;
const B = 0.9;

function shieldPath(ctx: CanvasRenderingContext2D, s: number): void {
  const l = L * s;
  const r = R * s;
  const t = T * s;
  const b = B * s;
  const w = r - l;
  const h = b - t;
  const cx = (l + r) / 2;
  const k = 0.08 * w;
  ctx.beginPath();
  ctx.moveTo(l, t + k);
  ctx.quadraticCurveTo(l, t, l + k, t);
  ctx.lineTo(r - k, t);
  ctx.quadraticCurveTo(r, t, r, t + k);
  ctx.lineTo(r, t + 0.4 * h);
  ctx.bezierCurveTo(r, t + 0.74 * h, cx + 0.16 * w, t + 0.9 * h, cx, b);
  ctx.bezierCurveTo(cx - 0.16 * w, t + 0.9 * h, l, t + 0.74 * h, l, t + 0.4 * h);
  ctx.closePath();
}

/** Vertical spear: leaf head, collar, long shaft. */
function spearGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  ctx.moveTo(0, -0.4);
  ctx.lineTo(0, 1.0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -1.08);
  ctx.quadraticCurveTo(0.36, -0.64, 0, -0.32);
  ctx.quadraticCurveTo(-0.36, -0.64, 0, -1.08);
  ctx.fill();
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.moveTo(-0.22, -0.27);
  ctx.lineTo(0.22, -0.27);
  ctx.stroke();
}

/** Two swords crossed at 45 degrees. */
function swordsGlyph(ctx: CanvasRenderingContext2D): void {
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.rotate(i === 0 ? -Math.PI / 4 : Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, -1.1);
    ctx.lineTo(0.12, -0.88);
    ctx.lineTo(0.12, 0.4);
    ctx.lineTo(-0.12, 0.4);
    ctx.lineTo(-0.12, -0.88);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-0.34, 0.4, 0.68, 0.13);
    ctx.fillRect(-0.07, 0.53, 0.14, 0.33);
    ctx.beginPath();
    ctx.arc(0, 0.93, 0.11, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Drawn bow with a nocked arrow, pointing up and to the right. */
function bowGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(-Math.PI / 4);
  // Limbs: an arc whose tips sit at x = -0.025, y = +-0.91, belly at x = 0.5.
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  ctx.arc(-0.55, 0, 1.05, -Math.PI / 3, Math.PI / 3);
  ctx.stroke();
  // String, pulled back to the nock.
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(-0.025, -0.909);
  ctx.lineTo(-0.5, 0);
  ctx.lineTo(-0.025, 0.909);
  ctx.stroke();
  // Arrow shaft, head and fletching.
  ctx.lineWidth = 0.1;
  ctx.beginPath();
  ctx.moveTo(-0.62, 0);
  ctx.lineTo(0.8, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(1.04, 0);
  ctx.lineTo(0.72, -0.18);
  ctx.lineTo(0.72, 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(-0.6, 0);
  ctx.lineTo(-0.78, -0.16);
  ctx.moveTo(-0.6, 0);
  ctx.lineTo(-0.78, 0.16);
  ctx.moveTo(-0.44, 0);
  ctx.lineTo(-0.62, -0.16);
  ctx.moveTo(-0.44, 0);
  ctx.lineTo(-0.62, 0.16);
  ctx.stroke();
  ctx.restore();
}

/** Horse head in profile, facing left: neck, crest, muzzle and an ear. */
function horseGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0.55, 1.0);
  ctx.lineTo(0.62, -0.1);
  ctx.quadraticCurveTo(0.6, -0.72, 0.12, -0.86);
  ctx.lineTo(0.2, -1.08);
  ctx.lineTo(-0.06, -0.86);
  ctx.quadraticCurveTo(-0.42, -0.72, -0.82, -0.14);
  ctx.quadraticCurveTo(-0.96, 0.08, -0.74, 0.18);
  ctx.quadraticCurveTo(-0.5, 0.26, -0.22, 0.02);
  ctx.quadraticCurveTo(-0.24, 0.56, -0.42, 1.0);
  ctx.closePath();
  ctx.fill();
}

/** Long gun across the shield: barrel, stock and a lit match cord. */
function gunGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(-Math.PI / 4);
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  ctx.moveTo(-0.45, 0);
  ctx.lineTo(1.1, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.4, -0.12);
  ctx.lineTo(-1.1, -0.06);
  ctx.lineTo(-1.1, 0.3);
  ctx.lineTo(-0.4, 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-0.25, 0.06, 0.12, 0.26);
  ctx.restore();
}

/** Cannon on a wheel: barrel up to the right, one big wheel. */
function cannonGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(0, 0.1);
  ctx.save();
  ctx.rotate(-0.42);
  ctx.beginPath();
  ctx.moveTo(-0.95, -0.24);
  ctx.lineTo(0.95, -0.15);
  ctx.lineTo(0.95, 0.15);
  ctx.lineTo(-0.95, 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-0.95, 0, 0.24, Math.PI / 2, Math.PI * 1.5);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 0.13;
  ctx.beginPath();
  ctx.arc(-0.1, 0.42, 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-0.1, 0.42, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Battering ram: a roofed shed on wheels with the log's iron head out front. */
function ramGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-1.0, 0.25);
  ctx.lineTo(-0.55, -0.55);
  ctx.lineTo(0.55, -0.55);
  ctx.lineTo(0.85, 0.25);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(-0.95, 0.12, 2.0, 0.24);
  ctx.beginPath();
  ctx.moveTo(1.05, 0.0);
  ctx.lineTo(1.2, 0.24);
  ctx.lineTo(1.05, 0.48);
  ctx.closePath();
  ctx.fill();
  for (const x of [-0.6, 0.45]) {
    ctx.beginPath();
    ctx.arc(x, 0.68, 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Siege ladder leaning to the right. */
function ladderGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(0.32);
  ctx.lineWidth = 0.15;
  ctx.beginPath();
  ctx.moveTo(-0.38, -1.05);
  ctx.lineTo(-0.38, 1.05);
  ctx.moveTo(0.38, -1.05);
  ctx.lineTo(0.38, 1.05);
  ctx.stroke();
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const y = -0.8 + i * 0.4;
    ctx.moveTo(-0.38, y);
    ctx.lineTo(0.38, y);
  }
  ctx.stroke();
  ctx.restore();
}

/** Stone thrower: an A-frame with a raised throwing arm and a stone in its sling. */
function catapultGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(-0.75, 0.95);
  ctx.lineTo(-0.05, -0.1);
  ctx.lineTo(0.65, 0.95);
  ctx.moveTo(-1.0, 0.95);
  ctx.lineTo(0.95, 0.95);
  ctx.stroke();
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.moveTo(-0.65, 0.45);
  ctx.lineTo(0.7, -0.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0.78, -0.9, 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-0.82, 0.3, 0.38, 0.38);
}

/** Bolt thrower: a bow arm across a stock with a bolt on it. */
function boltGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(-0.95, -0.15);
  ctx.quadraticCurveTo(0, -0.75, 0.95, -0.15);
  ctx.stroke();
  ctx.lineWidth = 0.07;
  ctx.beginPath();
  ctx.moveTo(-0.95, -0.15);
  ctx.lineTo(0, 0.25);
  ctx.lineTo(0.95, -0.15);
  ctx.stroke();
  ctx.fillRect(-0.12, -0.5, 0.24, 1.45);
  ctx.beginPath();
  ctx.moveTo(0, -1.05);
  ctx.lineTo(0.2, -0.65);
  ctx.lineTo(-0.2, -0.65);
  ctx.closePath();
  ctx.fill();
}

/** Chariot: a spoked wheel under a low car and the pole forward. */
function chariotGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-0.9, -0.55);
  ctx.lineTo(-0.2, -0.55);
  ctx.lineTo(0.05, 0.1);
  ctx.lineTo(-0.95, 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.moveTo(0.0, 0.0);
  ctx.lineTo(1.05, -0.3);
  ctx.stroke();
  ctx.lineWidth = 0.14;
  ctx.beginPath();
  ctx.arc(-0.45, 0.5, 0.45, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.09;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    ctx.moveTo(-0.45 + Math.cos(a) * 0.43, 0.5 + Math.sin(a) * 0.43);
    ctx.lineTo(-0.45 - Math.cos(a) * 0.43, 0.5 - Math.sin(a) * 0.43);
  }
  ctx.stroke();
}

/** Sling: two cords from a hand loop to a pouch holding a stone. */
function slingGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  ctx.moveTo(-0.15, -1.0);
  ctx.quadraticCurveTo(-0.8, 0.0, -0.35, 0.55);
  ctx.moveTo(-0.15, -1.0);
  ctx.quadraticCurveTo(0.5, -0.1, 0.35, 0.55);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-0.15, -1.0, 0.13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0.62, 0.5, 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0.75, -0.45, 0.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Fire pot: a round pot with a burning wick. */
function firepotGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.arc(0, 0.35, 0.62, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-0.24, -0.42, 0.48, 0.3);
  ctx.beginPath();
  ctx.moveTo(0, -1.1);
  ctx.quadraticCurveTo(0.42, -0.72, 0.12, -0.46);
  ctx.quadraticCurveTo(0.0, -0.6, -0.12, -0.46);
  ctx.quadraticCurveTo(-0.38, -0.78, 0, -1.1);
  ctx.closePath();
  ctx.fill();
}

/** Plain diamond for lines that have no glyph yet (later milestones). */
function diamondGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, -0.7);
  ctx.lineTo(0.5, 0);
  ctx.lineTo(0, 0.7);
  ctx.lineTo(-0.5, 0);
  ctx.closePath();
  ctx.fill();
}

/** A three-pointed crown (a hero, sim/heroes). */
function crownGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(-0.62, 0.5);
  ctx.lineTo(-0.62, -0.4);
  ctx.lineTo(-0.3, 0.05);
  ctx.lineTo(0, -0.62);
  ctx.lineTo(0.3, 0.05);
  ctx.lineTo(0.62, -0.4);
  ctx.lineTo(0.62, 0.5);
  ctx.closePath();
  ctx.fill();
}

// ---- MONO icon files (play-test icons, 2026-10-29) ----

/** Every badge glyph: each has its file badges/<glyph>.png. */
export const BADGE_GLYPHS: readonly BadgeGlyph[] = [
  'spear',
  'shock',
  'archers',
  'gunpowder',
  'lightCav',
  'heavyCav',
  'siege',
  'artillery',
  'support',
  'ram',
  'ladder',
  'catapult',
  'bolt',
  'chariot',
  'sling',
  'firepot',
  'hero',
  'general',
  'engineer',
];

/** Every civil token glyph: each has its file roles/<role>.png. */
export const CIVIL_GLYPHS: readonly CivilGlyph[] = ['citizen', 'scout', 'supply', 'merchant', 'caravan', 'scholar', 'priest', 'guard'];

/** The icon file of a badge glyph or civil role (category and id for iconFiles.ts). */
export function badgeArt(glyph: BadgeGlyph | CivilGlyph, civil: boolean): { category: string; id: string } {
  return { category: civil ? 'roles' : 'badges', id: glyph };
}

/** A glyph box of the old drawings spans about -1 to 1; the files hold their silhouette in the middle 81 percent. */
const ART_BOX = 2.4;

const tintCache = new Map<string, HTMLCanvasElement>();

/** `img` (a white silhouette) filled with `color` at `px` pixels: an offscreen canvas, cached per colour and size. */
function tinted(img: HTMLImageElement, color: string, px: number): HTMLCanvasElement | null {
  const size = Math.max(1, Math.round(px));
  const key = `${img.src}|${color}|${size}`;
  let c = tintCache.get(key);
  if (c === undefined) {
    c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const t = c.getContext('2d');
    if (!t) return null;
    t.drawImage(img, 0, 0, size, size);
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = color;
    t.fillRect(0, 0, size, size);
    tintCache.set(key, c);
  }
  return c;
}

/**
 * Draw the icon file `art` in the glyph's unit box at the context origin (the context is scaled by `unit`
 * pixels), filled with `color`, in the current shadow. False when there is no file or it has not loaded yet.
 */
function drawArt(ctx: CanvasRenderingContext2D, art: { category: string; id: string }, unit: number, color: string): boolean {
  const img = iconImage(art.category, art.id);
  if (img === null) return false;
  const t = tinted(img, color, ART_BOX * unit);
  if (t === null) return false;
  ctx.drawImage(t, -ART_BOX / 2, -ART_BOX / 2, ART_BOX, ART_BOX);
  return true;
}

/** Canvases drawn with an old glyph while their file loads, and how to draw each again. */
const waiting = new Map<HTMLCanvasElement, { art: { category: string; id: string }; redraw: () => void }>();
const artListeners = new Set<() => void>();
let artVersion = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let pollTries = 0;
/** Look for loaded files this often (ms), and give up after this many looks (a file that never loads). */
const POLL_MS = 150;
const POLL_MAX = 200;

/** Counts the times badge files finished loading (a cache can compare it to know it is stale). */
export function badgeArtVersion(): number {
  return artVersion;
}

/**
 * Call `cb` each time badge or role files have loaded and the canvases drawn before them were drawn again,
 * so textures made from those canvases can upload again. Returns the unsubscribe function.
 */
export function onBadgeArt(cb: () => void): () => void {
  artListeners.add(cb);
  return () => artListeners.delete(cb);
}

/** Draw `canvas` again with `redraw` once the file `art` has loaded. */
function redrawWhenLoaded(canvas: HTMLCanvasElement | undefined, art: { category: string; id: string }, redraw: () => void): void {
  if (!canvas || iconFile(art.category, art.id) === null) return;
  waiting.set(canvas, { art, redraw });
  pollTries = 0;
  if (pollTimer === null && typeof setTimeout !== 'undefined') pollTimer = setTimeout(pollArt, POLL_MS);
}

function pollArt(): void {
  pollTimer = null;
  pollTries++;
  let drawn = false;
  for (const [canvas, w] of waiting) {
    if (iconImage(w.art.category, w.art.id) === null) continue;
    waiting.delete(canvas);
    w.redraw();
    drawn = true;
  }
  if (drawn) {
    artVersion++;
    for (const cb of artListeners) cb();
  }
  if (waiting.size > 0 && pollTries < POLL_MAX) pollTimer = setTimeout(pollArt, POLL_MS);
}

/** True when `glyph` would still show its old drawing (its file exists but has not loaded). */
function artPending(glyph: BadgeGlyph | CivilGlyph, civil: boolean): boolean {
  const art = badgeArt(glyph, civil);
  return iconFile(art.category, art.id) !== null && iconImage(art.category, art.id) === null;
}

/** Start loading every badge and role file now, so most are ready before the first badge is drawn. */
function preloadArt(): void {
  for (const g of BADGE_GLYPHS) iconImage('badges', g);
  for (const r of CIVIL_GLYPHS) iconImage('roles', r);
}

function drawGlyph(ctx: CanvasRenderingContext2D, glyph: BadgeGlyph): void {
  switch (glyph) {
    case 'spear':
      spearGlyph(ctx);
      break;
    case 'shock':
      swordsGlyph(ctx);
      break;
    case 'archers':
      bowGlyph(ctx);
      break;
    case 'lightCav':
    case 'heavyCav':
      horseGlyph(ctx);
      break;
    case 'gunpowder':
      gunGlyph(ctx);
      break;
    case 'artillery':
      cannonGlyph(ctx);
      break;
    case 'siege':
    case 'catapult':
      catapultGlyph(ctx);
      break;
    case 'ram':
      ramGlyph(ctx);
      break;
    case 'ladder':
      ladderGlyph(ctx);
      break;
    case 'bolt':
      boltGlyph(ctx);
      break;
    case 'chariot':
      chariotGlyph(ctx);
      break;
    case 'sling':
      slingGlyph(ctx);
      break;
    case 'firepot':
      firepotGlyph(ctx);
      break;
    case 'hero':
      crownGlyph(ctx);
      break;
    // support, general and engineer: a diamond until their file loads.
    default:
      diamondGlyph(ctx);
  }
}

/** Status mark drawn on a badge. */
export type BadgeMark = 'none' | 'engaged' | 'retreating';

/** White flag on a pole (a retreating squad). */
function flagGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(-0.55, -0.95);
  ctx.lineTo(-0.55, 1.0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.5, -0.9);
  ctx.quadraticCurveTo(0.1, -1.1, 0.9, -0.78);
  ctx.lineTo(0.9, 0.06);
  ctx.quadraticCurveTo(0.1, -0.24, -0.5, 0.0);
  ctx.closePath();
  ctx.fill();
}

/** Round mark in the top-right corner: crossed swords on red (engaged) or a white flag on dark (retreating). */
function drawMark(ctx: CanvasRenderingContext2D, s: number, mark: BadgeMark): void {
  if (mark === 'none') return;
  const cx = 0.78 * s;
  const cy = 0.215 * s;
  const r = 0.2 * s;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = s * 0.03;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = mark === 'engaged' ? '#b3261e' : '#1e2329';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = s * 0.028;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.stroke();
  ctx.translate(cx, cy);
  const u = r * 0.6;
  ctx.scale(u, u);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  if (mark === 'engaged') swordsGlyph(ctx);
  else flagGlyph(ctx);
  ctx.restore();
}

/**
 * Draw a badge into a square `size` by `size` area at the context origin.
 * selected adds a glowing white outline around the shield; mark adds a status mark in the corner.
 */
export function drawBadge(
  ctx: CanvasRenderingContext2D,
  size: number,
  color: number,
  line: BadgeGlyph,
  selected: boolean,
  mark: BadgeMark = 'none',
  generalId?: string,
): void {
  const s = size;
  ctx.save();
  ctx.clearRect(0, 0, s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  shieldPath(ctx, s);

  if (selected) {
    ctx.save();
    ctx.shadowColor = 'rgba(255, 255, 255, 0.85)';
    ctx.shadowBlur = s * 0.05;
    ctx.lineWidth = s * 0.15;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  const grad = ctx.createLinearGradient(0, T * s, 0, B * s);
  grad.addColorStop(0, cssColor(shade(color, 0.22)));
  grad.addColorStop(1, cssColor(shade(color, -0.2)));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = s * 0.05;
  ctx.strokeStyle = 'rgba(12, 14, 18, 0.9)';
  ctx.stroke();

  // Glyph in a unit box centred in the upper body of the shield.
  ctx.translate(s * 0.5, s * 0.45);
  const u = s * 0.22;
  ctx.scale(u, u);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = s * 0.03;
  ctx.shadowOffsetY = s * 0.012;
  // Retain the army colour, selection halo and combat marks under a full-colour head.
  const art = generalId ? { category: 'generals', id: generalId } : badgeArt(line, false);
  const portrait = generalId ? iconImage(art.category, art.id) : null;
  const painted = generalId ? portrait !== null : drawArt(ctx, art, u, '#ffffff');
  if (portrait) ctx.drawImage(portrait, -1.53, -1.53, 3.06, 3.06);
  if (!painted) drawGlyph(ctx, line);
  ctx.restore();
  drawMark(ctx, s, mark);
  if (!painted) redrawWhenLoaded(ctx.canvas, art, () => drawBadge(ctx, size, color, line, selected, mark, generalId));
}

/** A new canvas holding one badge. */
export function badgeCanvas(
  size: number,
  color: number,
  line: BadgeGlyph,
  selected: boolean,
  mark: BadgeMark = 'none',
  generalId?: string,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) drawBadge(ctx, size, color, line, selected, mark, generalId);
  return c;
}

const urlCache = new Map<string, string>();

/** PNG data URL of an unselected badge, cached per colour and glyph (for HUD images). */
export function badgeDataUrl(color: number, line: BadgeGlyph): string {
  const key = `${color}:${line}`;
  let url = urlCache.get(key);
  if (url === undefined) {
    url = badgeCanvas(64, color, line, false).toDataURL('image/png');
    // A badge drawn while its file loads is not kept: a later call draws the painted one.
    if (!artPending(line, false)) urlCache.set(key, url);
  }
  return url;
}

// ---- Civil unit tokens (milestone 3) ----
// Civil units are single people or carts: a small round token in player colour with a white role glyph.

/** Civil roles that get a token glyph. */
export type CivilGlyph = Exclude<UnitRole, 'military'>;

/** Hammer, tilted: citizens gather and build. */
function hammerGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.rotate(-Math.PI / 4);
  ctx.fillRect(-0.12, -0.45, 0.24, 1.45);
  ctx.beginPath();
  ctx.moveTo(-0.7, -0.95);
  ctx.lineTo(0.55, -0.95);
  ctx.quadraticCurveTo(0.85, -0.95, 0.85, -0.7);
  ctx.lineTo(0.85, -0.45);
  ctx.lineTo(-0.7, -0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Eye: scouts. */
function eyeGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.16;
  ctx.beginPath();
  ctx.moveTo(-1, 0);
  ctx.quadraticCurveTo(0, -0.95, 1, 0);
  ctx.quadraticCurveTo(0, 0.95, -1, 0);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 0.32, 0, Math.PI * 2);
  ctx.fill();
}

/** Plus cross: supply wagons heal and resupply. */
function crossGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.fillRect(-0.24, -0.85, 0.48, 1.7);
  ctx.fillRect(-0.85, -0.24, 1.7, 0.48);
}

/** Coin: merchants. */
function coinGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.18;
  ctx.beginPath();
  ctx.arc(0, 0, 0.78, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 0.36, 0, Math.PI * 2);
  ctx.fill();
}

/** Spoked wheel: caravans. */
function wheelGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.17;
  ctx.beginPath();
  ctx.arc(0, 0, 0.82, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 0.12;
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    ctx.moveTo(Math.cos(a) * 0.8, Math.sin(a) * 0.8);
    ctx.lineTo(-Math.cos(a) * 0.8, -Math.sin(a) * 0.8);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 0.2, 0, Math.PI * 2);
  ctx.fill();
}

/** Open book: scholars. */
function bookGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.moveTo(0, -0.5);
  ctx.quadraticCurveTo(-0.5, -0.85, -1, -0.7);
  ctx.lineTo(-1, 0.65);
  ctx.quadraticCurveTo(-0.5, 0.5, 0, 0.8);
  ctx.quadraticCurveTo(0.5, 0.5, 1, 0.65);
  ctx.lineTo(1, -0.7);
  ctx.quadraticCurveTo(0.5, -0.85, 0, -0.5);
  ctx.closePath();
  ctx.fill();
}

/** Staff with a loop on top: priests. */
function staffGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = 0.2;
  ctx.beginPath();
  ctx.ellipse(0, -0.55, 0.32, 0.42, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillRect(-0.11, -0.15, 0.22, 1.15);
  ctx.fillRect(-0.55, 0.05, 1.1, 0.22);
}

/** Paw print: guard animals (play-test round 5). */
function pawGlyph(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.ellipse(0, 0.35, 0.5, 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const [x, y] of [
    [-0.72, -0.2],
    [-0.27, -0.62],
    [0.27, -0.62],
    [0.72, -0.2],
  ] as const) {
    ctx.beginPath();
    ctx.ellipse(x, y, 0.2, 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw a role glyph in a unit box (about -1 to 1) at the context origin, in the current fill and stroke. */
export function drawRoleGlyph(ctx: CanvasRenderingContext2D, role: CivilGlyph): void {
  switch (role) {
    case 'citizen':
      hammerGlyph(ctx);
      break;
    case 'scout':
      eyeGlyph(ctx);
      break;
    case 'supply':
      crossGlyph(ctx);
      break;
    case 'merchant':
      coinGlyph(ctx);
      break;
    case 'caravan':
      wheelGlyph(ctx);
      break;
    case 'scholar':
      bookGlyph(ctx);
      break;
    case 'priest':
      staffGlyph(ctx);
      break;
    case 'guard':
      pawGlyph(ctx);
      break;
  }
}

/** Token disc radius as a fraction of the token size. */
const TOKEN_R = 0.4;

/** The token disc: flat colour with a dark rim. White makes a tintable texture. */
export function drawTokenDisc(ctx: CanvasRenderingContext2D, size: number, color: number): void {
  const s = size;
  ctx.save();
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * TOKEN_R, 0, Math.PI * 2);
  ctx.fillStyle = cssColor(color);
  ctx.fill();
  ctx.lineWidth = s * 0.06;
  ctx.strokeStyle = 'rgba(12, 14, 18, 0.9)';
  ctx.stroke();
  ctx.restore();
}

/** The white role glyph (its file, else the drawing) at the centre of a `size` square. True when painted. */
function paintTokenGlyph(ctx: CanvasRenderingContext2D, size: number, role: CivilGlyph): boolean {
  const s = size;
  ctx.save();
  ctx.translate(s / 2, s / 2);
  const u = s * 0.21;
  ctx.scale(u, u);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const painted = drawArt(ctx, badgeArt(role, true), u, '#ffffff');
  if (!painted) drawRoleGlyph(ctx, role);
  ctx.restore();
  return painted;
}

/** The white role glyph of a token, alone (the strategic view draws it over a tinted disc). */
export function drawTokenGlyph(ctx: CanvasRenderingContext2D, size: number, role: CivilGlyph): void {
  if (paintTokenGlyph(ctx, size, role)) return;
  // Alone on its canvas: once the file loads, clear it and draw the painted glyph.
  redrawWhenLoaded(ctx.canvas, badgeArt(role, true), () => {
    ctx.clearRect(0, 0, size, size);
    paintTokenGlyph(ctx, size, role);
  });
}

/** A white ring just outside the token disc (selection). */
export function drawTokenRing(ctx: CanvasRenderingContext2D, size: number): void {
  const s = size;
  ctx.save();
  ctx.shadowColor = 'rgba(255, 255, 255, 0.8)';
  ctx.shadowBlur = s * 0.05;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * (TOKEN_R + 0.04), 0, Math.PI * 2);
  ctx.lineWidth = s * 0.075;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
}

/** A whole token (disc in player colour with the white glyph) into a `size` square at the origin. */
export function drawCivilToken(ctx: CanvasRenderingContext2D, size: number, color: number, role: CivilGlyph): void {
  ctx.clearRect(0, 0, size, size);
  drawTokenDisc(ctx, size, shade(color, 0.05));
  if (!paintTokenGlyph(ctx, size, role)) redrawWhenLoaded(ctx.canvas, badgeArt(role, true), () => drawCivilToken(ctx, size, color, role));
}

const tokenCache = new Map<string, string>();

/** PNG data URL of a civil token, cached per colour and role (for HUD images). */
export function civilTokenDataUrl(color: number, role: CivilGlyph): string {
  const key = `${color}:${role}`;
  let url = tokenCache.get(key);
  if (url === undefined) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) drawCivilToken(ctx, 64, color, role);
    url = c.toDataURL('image/png');
    if (!artPending(role, true)) tokenCache.set(key, url);
  }
  return url;
}

/** HUD image for a unit line or glyph: the badge for military units, the role token for civil ones. */
export function unitIconUrl(color: number, line: BadgeGlyph, role: UnitRole): string {
  return role === 'military' ? badgeDataUrl(color, line) : civilTokenDataUrl(color, role);
}

/** HUD image for a unit type: its painted icon when there is one, else its badge glyph (siege engines by
 *  kind) or its civil role token. */
export function unitTypeIconUrl(color: number, type: UnitTypeDef): string {
  const portrait = type.special === 'general' ? iconFile('generals', type.id) : null;
  return portrait ?? iconFile('units', type.id) ?? unitIconUrl(color, glyphOf(type), type.role);
}

preloadArt();
