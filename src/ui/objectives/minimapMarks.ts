// Objective marks on the minimap (docs/TECH.md section 26.6). The minimap calls this after drawing its own
// layers. Each objective is a small icon of its kind in its holder's colour (grey for the neutral side and
// for nobody), relics are dots (a carried one at its carrier, a housed one at its temple), and the targets
// of a running countdown or event pulse in gold. The viewer sees objectives and relics only where it has
// explored, an enemy's carried relic only while the carrier is in sight, and who takes an objective only
// where it may see that; the targets of a running victory countdown (the Great Wonder, the housed relics)
// show to everyone.

import { allied } from '../../sim/cities/sides';
import type { Squad } from '../../sim/types';
import type { World } from '../../sim/World';
import { cssColor, NEUTRAL_COLOR, playerColor } from '../dom';
import { OBJECTIVE_PATHS, type ObjectiveGlyph } from './objectiveIcons';
import { contestSeen, damBroken, holdCapturer, questRaid, raidWarning } from './objectiveText';

/** CSS size of the minimap's longer side (Minimap SIZE): marks are sized in these pixels. */
export const MINIMAP_CSS = 220;
/** Icon size, relic dot radius and their outlines (CSS pixels). */
const ICON_PX = 10;
const OUTLINE_PX = 2.2;
const RELIC_DOT = 2.5;
/** Relics housed in one temple sit side by side this far apart (CSS pixels). */
const RELIC_GAP = 5.5;
/** Pulse period of highlighted marks and the blink period of contested ones (s, wall clock: they move while paused). */
const PULSE_S = 1.2;
const BLINK_S = 0.7;
/** Pale gold of a relic nobody holds. */
const LOOSE_RELIC = '#f3dc8c';
const HIGHLIGHT = '#f0c75e';

export type MarkKind = ObjectiveGlyph | 'relic';

/** One mark: what, where (map meters), whose, and how it is drawn. */
export interface ObjectiveMark {
  kind: MarkKind;
  /** Objective, relic or building id. */
  id: number;
  x: number;
  z: number;
  /** Holder, or -1 for nobody. */
  owner: number;
  /** The player filling its hold bar, or -1. */
  capturer: number;
  /** Target of a running countdown or event (pulses). */
  highlight: boolean;
  /** Spent: a broken dam (explored ruins are left out). */
  faded: boolean;
  /** A relic in a priest's hands. */
  carried: boolean;
  /** The temple a relic is housed in, or -1. */
  host: number;
  /** Relics in one temple: 0, 1, 2 ... drawn side by side. */
  slot: number;
}

function blankMark(): ObjectiveMark {
  return { kind: 'ruins', id: 0, x: 0, z: 0, owner: -1, capturer: -1, highlight: false, faded: false, carried: false, host: -1, slot: 0 };
}

/** The next mark of the pool (grown on demand, reused after). */
function take(out: ObjectiveMark[], n: number): ObjectiveMark {
  let m = out[n];
  if (m === undefined) {
    m = blankMark();
    out[n] = m;
  }
  m.capturer = -1;
  m.highlight = false;
  m.faded = false;
  m.carried = false;
  m.host = -1;
  m.slot = 0;
  return m;
}

/** The viewer has explored (x, z) (a negative viewer sees everything). */
function explored(world: World, viewer: number, x: number, z: number): boolean {
  return viewer < 0 || world.vision.explored(viewer, x, z);
}

/** True while a map event that pays the gold mine's holder is announced or running. */
function goldRushOn(world: World): boolean {
  for (const e of world.mapEvents) if (e.kind === 'goldRush' && e.state !== 'over') return true;
  return false;
}

/** True while a relic countdown runs for `player`'s side. */
function relicCountdownFor(world: World, player: number): boolean {
  if (player < 0) return false;
  for (const c of world.countdowns) if (c.kind === 'relic' && allied(world, c.player, player)) return true;
  return false;
}

/** Centre of a squad's living soldiers (its anchor when none live). Writes into `m`. */
function squadCentre(sq: Squad, m: ObjectiveMark): void {
  let sx = 0;
  let sz = 0;
  let n = 0;
  const list = sq.soldiers;
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!;
    if (!s.alive) continue;
    sx += s.pos.x;
    sz += s.pos.z;
    n++;
  }
  m.x = n > 0 ? sx / n : sq.anchor.x;
  m.z = n > 0 ? sz / n : sq.anchor.z;
}

/**
 * Fill `out` (a reused pool) with the marks `viewer` sees: objectives (not relic sites: their relic is the
 * dot), Great Wonders under countdown, then relics. Returns how many are set; out[0 .. n) are valid.
 */
export function collectObjectiveMarks(world: World, viewer: number, out: ObjectiveMark[]): number {
  let n = 0;
  const rush = goldRushOn(world);
  const objectives = world.objectives;
  for (let i = 0; i < objectives.length; i++) {
    const o = objectives[i]!;
    if (o.kind === 'relicSite' || !explored(world, viewer, o.x, o.z)) continue;
    // Explored ruins crumble to dust and leave the map (play-test round 11), and so do finished thieves' camps.
    if ((o.kind === 'ruins' || o.kind === 'thievesCamp') && o.used) continue;
    const m = take(out, n++);
    m.kind = o.kind;
    m.id = o.id;
    m.x = o.x;
    m.z = o.z;
    m.owner = o.owner;
    const by = holdCapturer(world, o);
    m.capturer = by >= 0 && contestSeen(world, o, by, viewer) ? by : -1;
    m.faded = o.kind === 'dam' ? damBroken(world, o) : false;
    m.highlight =
      (o.kind === 'thievesCamp' && o.owner === viewer) ||
      (o.kind === 'goldMine' && rush && o.owner >= 0) ||
      (o.kind === 'cityState' && (o.questBy >= 0 || questRaid(world, o) !== null));
  }

  const countdowns = world.countdowns;
  for (let i = 0; i < countdowns.length; i++) {
    const c = countdowns[i]!;
    if (c.kind !== 'wonder' || c.building < 0) continue;
    const b = world.getBuilding(c.building);
    if (!b || b.state === 'razed') continue;
    const m = take(out, n++);
    m.kind = 'wonder';
    m.id = b.id;
    m.x = b.x;
    m.z = b.z;
    m.owner = b.owner;
    m.highlight = true;
  }

  const relics = world.relics;
  const first = n;
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i]!;
    let x = r.x;
    let z = r.z;
    let carrier: Squad | undefined;
    let host = -1;
    if (r.temple >= 0) {
      const t = world.getBuilding(r.temple);
      if (t) {
        x = t.x;
        z = t.z;
        host = t.id;
      }
    } else if (r.carrier >= 0) {
      carrier = world.getSquad(r.carrier);
    }
    // Housed relics of a side whose relic countdown runs are its targets: everyone sees them.
    const counting = host >= 0 && relicCountdownFor(world, r.owner);
    if (carrier) {
      const own = viewer < 0 || allied(world, carrier.owner, viewer);
      if (!own && !world.vision.squadVisible(viewer, carrier)) continue;
    } else if (!counting && !explored(world, viewer, x, z)) {
      continue;
    }
    const m = take(out, n++);
    m.kind = 'relic';
    m.id = r.id;
    m.owner = r.owner;
    m.carried = carrier !== undefined;
    m.host = host;
    if (carrier) squadCentre(carrier, m);
    else {
      m.x = x;
      m.z = z;
    }
    m.highlight = counting;
    // Relics in one temple line up: count the earlier ones there.
    if (host >= 0) for (let j = first; j < n - 1; j++) if (out[j]!.host === host) m.slot++;
  }
  return n;
}

/** Map meters to the minimap's CSS pixels, from `toPx` (which may work in device pixels). */
export function markUnit(world: World, toPx: (v: number) => number): number {
  const w = Math.abs(toPx(world.map.width) - toPx(0));
  const d = Math.abs(toPx(world.map.depth) - toPx(0));
  const u = Math.max(w, d) / MINIMAP_CSS;
  return Number.isFinite(u) && u > 0 ? Math.max(0.5, u) : 0;
}

/** Horizontal pixel offset of a relic dot in a temple row (centred on the temple). */
export function slotOffset(slot: number, count: number, unit: number): number {
  return (slot - (count - 1) / 2) * RELIC_GAP * unit;
}

// ---- Drawing (browser only) ----

/** The entry chevrons and yellow target stay put, even when a wave is moving under fog. */
export function drawRaidWarnings(
  ctx: CanvasRenderingContext2D, world: World, viewer: number, now: number, dpr: number, kx: number, kz: number,
): void {
  for (const event of world.mapEvents) {
    const warning = raidWarning(world, event, viewer);
    if (!warning) continue;
    const { city, fromX, fromZ, quest } = warning;
    const x = city.x * kx;
    const z = city.z * kz;
    const dx = (x - fromX * kx) / dpr;
    const dz = (z - fromZ * kz) / dpr;
    const distance = Math.hypot(dx, dz);
    const phase = (now % 1400) / 1400;
    const pulse = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    const arrow = quest ? '#ffa635' : '#ff6042';
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, x, z);
    ctx.rotate(Math.atan2(dz, dx));
    ctx.lineCap = ctx.lineJoin = 'round';
    // A moving dashed line gives the general approach, not the actual path around obstacles.
    if (distance > 28) {
      ctx.beginPath();
      ctx.moveTo(-distance + 12, 0);
      ctx.lineTo(-12, 0);
      ctx.setLineDash([3, 4]);
      ctx.lineDashOffset = -phase * 14;
      ctx.strokeStyle = '#321713';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = arrow;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // A double chevron at the actual entry, shortened to a single arrow for towns near the edge.
    ctx.beginPath();
    const start = -Math.max(15, distance) + 1;
    for (let i = 0; i < (distance > 23 ? 2 : 1); i++) {
      const base = start + 6 * i;
      ctx.moveTo(base, -5);
      ctx.lineTo(base + 5, 0);
      ctx.lineTo(base, 5);
    }
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#321713';
    ctx.stroke();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = arrow;
    ctx.stroke();
    // Keep the centre clear so the city's own colour and capital icon are still legible.
    ctx.beginPath();
    ctx.arc(0, 0, 9 + 1.5 * pulse, 0, 2 * Math.PI);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#342600';
    ctx.shadowBlur = (5 + 6 * pulse) * dpr;
    ctx.shadowColor = '#ffeb00';
    ctx.stroke();
    ctx.strokeStyle = '#fff339';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}

const pool: ObjectiveMark[] = [];
const paths = new Map<ObjectiveGlyph, Path2D>();
const colors = new Map<number, string>();

function pathOf(glyph: ObjectiveGlyph): Path2D {
  let p = paths.get(glyph);
  if (p === undefined) {
    p = new Path2D(OBJECTIVE_PATHS[glyph]);
    paths.set(glyph, p);
  }
  return p;
}

function colorOf(world: World, owner: number): string {
  const hex = owner >= 0 ? playerColor(world.players, owner) : NEUTRAL_COLOR;
  let c = colors.get(hex);
  if (c === undefined) {
    c = cssColor(hex);
    colors.set(hex, c);
  }
  return c;
}

/** Relics housed in the temple of mark `i` among out[0 .. n) (for centring the row). */
export function slotCount(out: readonly ObjectiveMark[], n: number, i: number): number {
  const host = out[i]!.host;
  if (host < 0) return 1;
  let count = 0;
  for (let j = 0; j < n; j++) if (out[j]!.kind === 'relic' && out[j]!.host === host) count++;
  return count;
}

/** Draw objective marks for `viewer`; `toPx` maps world x or z to minimap pixels. */
export function drawObjectiveMarks(ctx: CanvasRenderingContext2D, world: World, viewer: number, toPx: (v: number) => number): void {
  const n = collectObjectiveMarks(world, viewer, pool);
  if (n === 0) return;
  const u = markUnit(world, toPx);
  if (u === 0) return;
  const t = typeof performance !== 'undefined' ? performance.now() / 1000 : world.time;
  const pulse = 0.5 + 0.5 * Math.sin((t / PULSE_S) * Math.PI * 2);
  const blinkOn = Math.floor(t / BLINK_S) % 2 === 0;
  const half = (ICON_PX * u) / 2;
  const scale = (ICON_PX * u) / 16;

  ctx.save();
  ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const m = pool[i]!;
    if (m.kind === 'relic') continue;
    const px = toPx(m.x);
    const py = toPx(m.z);
    if (m.highlight) ring(ctx, px, py, half + (2 + 2 * pulse) * u, 1.6 * u, HIGHLIGHT, 0.55 + 0.45 * pulse);
    // City-states blink in the minimap's own contested-city ring.
    if (m.capturer >= 0 && blinkOn && m.kind !== 'cityState') ring(ctx, px, py, half + 1.6 * u, 1.6 * u, colorOf(world, m.capturer), 1);
    ctx.save();
    ctx.translate(px, py);
    ctx.scale(scale, scale);
    ctx.translate(-8, -8);
    const p = pathOf(m.kind);
    ctx.globalAlpha = m.faded ? 0.45 : 1;
    ctx.lineWidth = (OUTLINE_PX * u) / scale;
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
    ctx.stroke(p);
    ctx.fillStyle = colorOf(world, m.owner);
    ctx.fill(p, 'evenodd');
    ctx.restore();
  }

  // Relic dots on top.
  const r = RELIC_DOT * u;
  for (let i = 0; i < n; i++) {
    const m = pool[i]!;
    if (m.kind !== 'relic') continue;
    let px = toPx(m.x);
    const py = toPx(m.z);
    if (m.host >= 0) {
      const count = slotCount(pool, n, i);
      if (count > 1) px += slotOffset(m.slot, count, u);
    }
    if (m.highlight) ring(ctx, px, py, r + (1.5 + 1.5 * pulse) * u, 1.3 * u, HIGHLIGHT, 0.55 + 0.45 * pulse);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = m.owner >= 0 ? colorOf(world, m.owner) : LOOSE_RELIC;
    ctx.fill();
    ctx.lineWidth = 1 * u;
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
    ctx.stroke();
    if (m.carried) ring(ctx, px, py, r + 1.3 * u, 1 * u, '#ffffff', 0.9);
  }
  ctx.restore();
}

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, width: number, color: string, alpha: number): void {
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.globalAlpha = 1;
}
