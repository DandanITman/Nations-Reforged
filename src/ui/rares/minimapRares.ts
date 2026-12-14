// Rare resource marks on the minimap (docs/TECH.md section 31). The minimap calls this after its own layers.
// Each rare site the viewer has explored is a small diamond in its kind's colour; a site worked by a
// merchant the viewer may see (fog of war) gets a ring in the worker's colour; the selected site gets a
// white outline. Pools are reused: no allocation per draw. Icon round: the diamond is the MONO rare site
// marker (a cut gem, src/assets/icons/markers/rare_site.png) in the kind's colour once the file loads, with a
// dark outline (white when selected); the diamond stays until then.

import { RARE_RADIUS, type RareKind } from '../../data/rares';
import { fillRareWorkers, rareExplored, raresOf, seenWorkerOwner } from '../../input/rarePick';
import type { World } from '../../sim/World';
import { cssColor, playerColor } from '../dom';
import { HALO_DARK, HALO_WHITE, drawSprite, markerSprite } from '../minimapIcons';
import { markUnit } from '../objectives/minimapMarks';
import { RARE_COLORS } from './rareText';

/** Diamond half size, ring gap and widths (CSS pixels of the minimap). */
const DIAMOND_PX = 4;
const RING_GAP = 2;
const RING_W = 1.6;
const OUTLINE_W = 1.1;
/** Marker icon box (CSS pixels): a little over the diamond's 8 so the gem's facets show. */
export const RARE_ICON_PX = 9;
/** A right click on the minimap hits a rare site within this many CSS pixels of its mark. */
export const RARE_MARK_PICK_PX = 7;

/** One mark: which site, where (map meters), its kind, and the worker's owner the viewer sees (-1 none). */
export interface RareMark {
  site: number;
  kind: RareKind;
  x: number;
  z: number;
  /** Owner of the merchant working it as the viewer may see it, or -1 (nobody, or not in sight). */
  worker: number;
  selected: boolean;
}

/**
 * Fill `out` (a reused pool) with the rare sites `viewer` has explored. `workers` is scratch for
 * fillRareWorkers; `selected` is the selected site or -1. Returns how many are set; out[0 .. n) are valid.
 */
export function collectRareMarks(world: World, viewer: number, out: RareMark[], workers: number[], selected = -1): number {
  const sites = raresOf(world);
  if (sites.length === 0) return 0;
  fillRareWorkers(world, workers);
  let n = 0;
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i]!;
    if (!rareExplored(world, viewer, s)) continue;
    let m = out[n];
    if (m === undefined) {
      m = { site: 0, kind: s.kind, x: 0, z: 0, worker: -1, selected: false };
      out[n] = m;
    }
    n++;
    m.site = i;
    m.kind = s.kind;
    m.x = s.x;
    m.z = s.z;
    const id = workers[i]!;
    const sq = id >= 0 ? world.getSquad(id) : undefined;
    const owner = seenWorkerOwner(world, s, sq ?? null, viewer);
    m.worker = owner >= 0 ? owner : -1;
    m.selected = i === selected;
  }
  return n;
}

/**
 * Pick radius in map meters for a right click on the minimap: the mark's size, at least the site's own
 * pick radius. `metersPerPx` is map meters per CSS pixel of the minimap.
 */
export function rareMarkPad(metersPerPx: number): number {
  return Math.max(0, RARE_MARK_PICK_PX * metersPerPx - RARE_RADIUS);
}

// ---- Drawing (browser only) ----

const pool: RareMark[] = [];
const workers: number[] = [];
const kindCss = new Map<RareKind, string>();
const playerCss = new Map<number, string>();

function kindColor(kind: RareKind): string {
  let c = kindCss.get(kind);
  if (c === undefined) {
    c = cssColor(RARE_COLORS[kind]);
    kindCss.set(kind, c);
  }
  return c;
}

function ownerColor(world: World, owner: number): string {
  const hex = playerColor(world.players, owner);
  let c = playerCss.get(hex);
  if (c === undefined) {
    c = cssColor(hex);
    playerCss.set(hex, c);
  }
  return c;
}

/** Draw the rare marks `viewer` sees; `toPx` maps world x or z to minimap pixels; `selected` site or -1. */
export function drawRareMarks(
  ctx: CanvasRenderingContext2D,
  world: World,
  viewer: number,
  toPx: (v: number) => number,
  selected = -1,
): void {
  const n = collectRareMarks(world, viewer, pool, workers, selected);
  if (n === 0) return;
  const u = markUnit(world, toPx);
  if (u === 0) return;
  const h = DIAMOND_PX * u;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const m = pool[i]!;
    const px = toPx(m.x);
    const py = toPx(m.z);
    if (m.worker >= 0) {
      ctx.beginPath();
      ctx.arc(px, py, h + RING_GAP * u, 0, Math.PI * 2);
      ctx.lineWidth = RING_W * u;
      ctx.strokeStyle = ownerColor(world, m.worker);
      ctx.stroke();
    }
    const sprite = markerSprite(
      'markers',
      'rare_site',
      kindColor(m.kind),
      RARE_ICON_PX * u,
      (m.selected ? 1.6 : OUTLINE_W) * u,
      m.selected ? HALO_WHITE : HALO_DARK,
    );
    if (sprite !== null) {
      drawSprite(ctx, sprite, px, py);
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(px, py - h);
    ctx.lineTo(px + h, py);
    ctx.lineTo(px, py + h);
    ctx.lineTo(px - h, py);
    ctx.closePath();
    ctx.fillStyle = kindColor(m.kind);
    ctx.fill();
    ctx.lineWidth = (m.selected ? 1.6 : OUTLINE_W) * u;
    ctx.strokeStyle = m.selected ? '#ffffff' : 'rgba(8, 10, 14, 0.9)';
    ctx.stroke();
  }
  ctx.restore();
}
