// Line charts for the post-match screen (docs/TECH.md section 28.4): one small chart per measure (army,
// economy, territory, age), one line per player in the player's colour, thin lines with the player's
// name at the line end, a recessive grid, and a hover crosshair. Canvas 2D.

import { ageDef } from '../data/ages';
import type { HistoryEntry, HistorySample } from '../sim/history';
import { formatClock } from '../ui/TopBar';

export type Metric = 'soldiers' | 'gatherRate' | 'territory' | 'age';

export interface MetricDef {
  key: Metric;
  title: string;
  /** Axis and tooltip text for a value. */
  format: (v: number) => string;
  /** Read the value from a sample entry (territory as a share of the map, in percent). */
  read: (e: HistoryEntry, mapCells: number) => number;
}

export const METRICS: readonly MetricDef[] = [
  { key: 'soldiers', title: 'Army (soldiers)', format: (v) => String(Math.round(v)), read: (e) => e.soldiers },
  { key: 'gatherRate', title: 'Economy (gathered per minute)', format: (v) => String(Math.round(v)), read: (e) => e.gatherRate },
  {
    key: 'territory',
    title: 'Territory (share of the map)',
    format: (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)}%`,
    read: (e, cells) => (cells > 0 ? (100 * e.territory) / cells : 0),
  },
  { key: 'age', title: 'Age', format: (v) => ageDef(Math.round(v)).name.replace(' Age', ''), read: (e) => e.age },
];

/** The smallest "nice" number (1, 2, 2.5 or 5 times a power of ten) at or above `v`. */
export function niceCeil(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v - 1e-9) return m * p;
  return 10 * p;
}

export interface ChartSeries {
  id: number;
  name: string;
  color: string;
}

export interface ChartSpec {
  metric: MetricDef;
  history: readonly HistorySample[];
  series: readonly ChartSeries[];
  mapCells: number;
  /** Highest age on the age chart's axis. */
  lastAge: number;
}

export interface ChartTheme {
  ink: string;
  muted: string;
  grid: string;
  surface: string;
}

const PAD_L = 46;
const PAD_R = 76;
const PAD_T = 10;
const PAD_B = 22;

/** Axis maximum for a chart (whole ages for the age chart). */
export function axisMax(spec: ChartSpec): number {
  if (spec.metric.key === 'age') return Math.max(2, spec.lastAge);
  let max = 0;
  for (const h of spec.history) {
    for (const s of spec.series) {
      const e = h.players[s.id];
      if (e !== undefined) max = Math.max(max, spec.metric.read(e, spec.mapCells));
    }
  }
  return niceCeil(max);
}

/** Plot rectangle inside a chart of css size w x h. */
export const plotRect = (w: number, h: number): { x: number; y: number; w: number; h: number } => ({
  x: PAD_L,
  y: PAD_T,
  w: Math.max(10, w - PAD_L - PAD_R),
  h: Math.max(10, h - PAD_T - PAD_B),
});

/** Index of the sample nearest css x in a chart of css width w (-1 without samples). */
export function sampleAt(history: readonly HistorySample[], x: number, w: number, h: number): number {
  if (history.length === 0) return -1;
  const r = plotRect(w, h);
  const t1 = history[history.length - 1]!.time;
  const t = t1 > 0 ? ((x - r.x) / r.w) * t1 : 0;
  let best = 0;
  for (let i = 1; i < history.length; i++) if (Math.abs(history[i]!.time - t) < Math.abs(history[best]!.time - t)) best = i;
  return best;
}

/** Draw a chart into `ctx` (css pixels; the caller scales for the device pixel ratio). `hover` is a sample index or -1. */
export function drawChart(ctx: CanvasRenderingContext2D, w: number, h: number, spec: ChartSpec, theme: ChartTheme, hover: number): void {
  ctx.clearRect(0, 0, w, h);
  const r = plotRect(w, h);
  const hist = spec.history;
  const t1 = Math.max(1, hist.length > 0 ? hist[hist.length - 1]!.time : 1);
  const isAge = spec.metric.key === 'age';
  const vMin = isAge ? 1 : 0;
  const vMax = axisMax(spec);
  const xOf = (t: number): number => r.x + (t / t1) * r.w;
  const yOf = (v: number): number => r.y + r.h - ((v - vMin) / Math.max(1e-9, vMax - vMin)) * r.h;

  ctx.font = '11px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.lineWidth = 1;
  // Grid and value labels.
  const ticks = isAge ? vMax - vMin : 4;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= ticks; i++) {
    const v = vMin + ((vMax - vMin) * i) / ticks;
    const y = Math.round(yOf(v)) + 0.5;
    ctx.strokeStyle = theme.grid;
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
    ctx.fillStyle = theme.muted;
    ctx.fillText(spec.metric.format(v), r.x - 6, y);
  }
  // Time labels.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const t = (t1 * i) / steps;
    ctx.fillStyle = theme.muted;
    ctx.fillText(formatClock(t), xOf(t), r.y + r.h + 6);
  }
  if (hist.length === 0) return;

  // Lines (age as steps), 2 px, in the player's colour, each with its name at the end.
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const ends: { y: number; s: ChartSeries }[] = [];
  for (const s of spec.series) {
    ctx.strokeStyle = s.color;
    ctx.beginPath();
    let started = false;
    let lastY = 0;
    for (let i = 0; i < hist.length; i++) {
      const e = hist[i]!.players[s.id];
      if (e === undefined) continue;
      const x = xOf(hist[i]!.time);
      const y = yOf(spec.metric.read(e, spec.mapCells));
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else if (isAge) {
        ctx.lineTo(x, lastY);
        ctx.lineTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      lastY = y;
    }
    ctx.stroke();
    if (started) ends.push({ y: lastY, s });
  }
  // End labels, nudged apart so they never overlap.
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 13) ends[i]!.y = ends[i - 1]!.y + 13;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const e of ends) {
    ctx.fillStyle = e.s.color;
    ctx.fillRect(r.x + r.w + 6, e.y - 1, 8, 2);
    ctx.fillStyle = theme.ink;
    const name = e.s.name.length > 9 ? `${e.s.name.slice(0, 8).trimEnd()}.` : e.s.name;
    ctx.fillText(name, r.x + r.w + 18, e.y);
  }

  // Hover crosshair with a marker on each line.
  if (hover >= 0 && hover < hist.length) {
    const x = Math.round(xOf(hist[hover]!.time)) + 0.5;
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
    ctx.stroke();
    for (const s of spec.series) {
      const e = hist[hover]!.players[s.id];
      if (e === undefined) continue;
      const y = yOf(spec.metric.read(e, spec.mapCells));
      ctx.fillStyle = theme.surface;
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
