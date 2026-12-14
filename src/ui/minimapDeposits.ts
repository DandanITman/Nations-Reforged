// Deposit marks on the minimap (docs/TECH.md 32). Each stone, metal and gold deposit the viewer has explored
// is a small round dot: pale grey for stone, dark with a copper pip for metal, bright gold with a shine for
// gold. Rare sites are diamonds, so the shapes tell them apart. The pool is reused: no allocation per draw.
// Icon round: stone, metal and gold draw the MONO marker silhouettes (src/assets/icons/markers) in the same
// colours once the files load (stone blocks, a rock, a nugget with a sparkle), a little larger than the dots
// so the shape reads; oil keeps its dot (no marker file).

import { depositShown } from '../sim/cities/deposits';
import type { Deposit } from '../sim/map/types';
import type { World } from '../sim/World';
import { HALO_DARK, HALO_PALE, drawSprite, markerSprite } from './minimapIcons';
import { markUnit } from './objectives/minimapMarks';

/** One mark: which deposit (index in map.deposits), its kind and where (map meters). */
export interface DepositMark {
  deposit: number;
  kind: Deposit['kind'];
  x: number;
  z: number;
}

/**
 * Fill `out` (a reused pool) with the shown deposits `viewer` has explored (a negative viewer: all).
 * Returns how many are set; out[0 .. n) are valid.
 */
export function collectDepositMarks(world: World, viewer: number, out: DepositMark[]): number {
  const list = world.map.deposits;
  const vision = world.vision;
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const d = list[i]!;
    if (!depositShown(d)) continue;
    if (viewer >= 0 && !vision.explored(viewer, d.x, d.z)) continue;
    let m = out[n];
    if (m === undefined) {
      m = { deposit: 0, kind: d.kind, x: 0, z: 0 };
      out[n] = m;
    }
    n++;
    m.deposit = i;
    m.kind = d.kind;
    m.x = d.x;
    m.z = d.z;
  }
  return n;
}

// ---- Drawing (browser only) ----

const pool: DepositMark[] = [];

/** Marker icon box and halo (CSS pixels): the dots are 6 to 7 across, the silhouettes need a little more. */
export const DEPOSIT_ICON_PX = 9;
const DEPOSIT_HALO_PX = 1;
/** Silhouette colours: the dots' own fills. Metal's dark fill gets the pale stone halo so it shows on terrain. */
const STONE_FILL = '#dcd8cc';
const METAL_FILL = '#3c4046';
const GOLD_FILL = '#ffc62a';

/** The marker sprite of a deposit kind at `u` device pixels per CSS pixel, or null (oil, or not loaded). */
function depositSprite(kind: Deposit['kind'], u: number): HTMLCanvasElement | null {
  const px = DEPOSIT_ICON_PX * u;
  const halo = DEPOSIT_HALO_PX * u;
  if (kind === 'stone') return markerSprite('markers', 'deposit_stone', STONE_FILL, px, halo, HALO_DARK);
  if (kind === 'gold') return markerSprite('markers', 'deposit_gold', GOLD_FILL, px, halo, HALO_DARK);
  if (kind === 'metal') return markerSprite('markers', 'deposit_metal', METAL_FILL, px, halo, HALO_PALE);
  return null;
}

/** Draw the deposit marks `viewer` has explored; `toPx` maps world x or z to minimap pixels. */
export function drawDepositMarks(ctx: CanvasRenderingContext2D, world: World, viewer: number, toPx: (v: number) => number): void {
  const n = collectDepositMarks(world, viewer, pool);
  if (n === 0) return;
  const u = markUnit(world, toPx);
  if (u === 0) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  for (let i = 0; i < n; i++) {
    const m = pool[i]!;
    const px = toPx(m.x);
    const py = toPx(m.z);
    const sprite = depositSprite(m.kind, u);
    if (sprite !== null) {
      drawSprite(ctx, sprite, px, py);
      continue;
    }
    const gold = m.kind === 'gold';
    ctx.beginPath();
    ctx.arc(px, py, (gold ? 3.4 : 3.0) * u, 0, Math.PI * 2);
    ctx.fillStyle = gold ? GOLD_FILL : m.kind === 'metal' ? METAL_FILL : m.kind === 'oil' ? '#16130f' : STONE_FILL;
    ctx.fill();
    ctx.lineWidth = 1.1 * u;
    ctx.strokeStyle = gold ? 'rgba(60, 40, 0, 0.95)' : 'rgba(8, 10, 14, 0.9)';
    ctx.stroke();
    if (m.kind === 'metal') {
      ctx.beginPath();
      ctx.arc(px, py, 1.4 * u, 0, Math.PI * 2);
      ctx.fillStyle = '#e2843c';
      ctx.fill();
    } else if (gold) {
      ctx.beginPath();
      ctx.arc(px - 0.9 * u, py - 0.9 * u, 1.0 * u, 0, Math.PI * 2);
      ctx.fillStyle = '#fff3c0';
      ctx.fill();
    }
  }
  ctx.restore();
}
