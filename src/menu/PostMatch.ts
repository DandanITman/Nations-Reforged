// Post-match screen (docs/TECH.md section 28.4, GDD 17): how the match ended, graphs over time of army,
// economy, territory and age per player in player colours, the totals from PlayerState.stats, and the
// Main Menu and Rematch buttons.

import { ageDef } from '../data/ages';
import { NATIONS } from '../data/nations';
import { RESOURCES } from '../data/resources';
import type { MatchSummary, PlayerSummary } from '../game/summary';
import { cssColor, el, labelIcon, setText, withIcon } from '../ui/dom';
import { formatAmount } from '../ui/econText';
import { formatClock } from '../ui/TopBar';
import { drawChart, METRICS, sampleAt, type ChartSeries, type ChartSpec, type ChartTheme, type MetricDef } from './charts';

export interface PostMatchDeps {
  online?: boolean;
  onMenu(): void;
  onRematch(): void;
}

const THEME: ChartTheme = { ink: '#e6e9ed', muted: '#98a2ad', grid: 'rgba(255, 255, 255, 0.08)', surface: '#151a21' };
const CHART_H = 170;

/** "Victory", "Defeat" or "Match left". */
export function resultTitle(s: MatchSummary): string {
  return s.result === 'victory' ? 'Victory' : s.result === 'defeat' ? 'Defeat' : 'Match left';
}

/** One line under the title: who won, the match time and the map. */
export function resultLine(s: MatchSummary): string {
  const winners = s.players.filter((p) => p.won).map((p) => p.info.name);
  const who =
    s.winner < 0
      ? 'The match was not decided'
      : winners.length > 1
        ? `${winners.join(' and ')} win`
        : `${winners[0] ?? s.players.find((p) => p.info.id === s.winner)?.info.name ?? 'Nobody'} wins`;
  return `${who}. Match time ${formatClock(s.time)}. ${s.mapName}.`;
}

/** Total resources a player gathered. */
export function gatheredTotal(p: PlayerSummary): number {
  let sum = 0;
  for (const r of RESOURCES) sum += p.stats.gathered[r] ?? 0;
  return sum;
}

/** A table cell with its text, and a painted icon before it when given. */
function iconCell(text: string, icon: HTMLSpanElement | null): HTMLTableCellElement {
  const td = el('td');
  if (icon === null) {
    setText(td, text);
    return td;
  }
  const inner = el('div', 'rw-pm-cell rw-has-licon', text);
  inner.append(icon);
  td.append(inner);
  return td;
}

interface ChartView {
  canvas: HTMLCanvasElement;
  tip: HTMLDivElement;
  spec: ChartSpec;
  hover: number;
}

export class PostMatch {
  readonly root: HTMLDivElement;
  private readonly summary: MatchSummary;
  private readonly charts: ChartView[] = [];
  private readonly resizer: ResizeObserver | null;

  constructor(parent: HTMLElement, summary: MatchSummary, deps: PostMatchDeps) {
    this.summary = summary;
    this.root = el('div', 'rw-menu-screen rw-postmatch');
    const card = el('div', 'rw-panel rw-menu-card rw-postmatch-card');
    const head = el('div', `rw-postmatch-head rw-${summary.result}`);
    // The title with how the match was won (victory/<kind>.png), or the post-match icon when it was not decided.
    const title = el('div', 'rw-postmatch-title', resultTitle(summary));
    if (summary.how !== null) withIcon(title, 'victory', summary.how);
    else withIcon(title, 'menu', 'postMatch');
    head.append(title, el('div', 'rw-postmatch-line', resultLine(summary)));
    card.append(head);

    const series: ChartSeries[] = summary.players.map((p) => ({ id: p.info.id, name: p.info.name, color: cssColor(p.info.color) }));
    const legend = el('div', 'rw-postmatch-legend');
    for (const s of series) {
      const item = el('span', 'rw-legend-item');
      const sw = el('span', 'rw-legend-swatch');
      sw.style.background = s.color;
      item.append(sw, el('span', '', s.name));
      legend.append(item);
    }
    card.append(legend);

    const grid = el('div', 'rw-postmatch-charts');
    for (const metric of METRICS) grid.append(this.chart(metric, series));
    card.append(grid);
    card.append(this.table());

    const bar = el('div', 'rw-menu-actions');
    const menu = withIcon(el('button', 'rw-menu-btn', 'Main Menu'), 'menu', 'mainMenu');
    menu.type = 'button';
    menu.addEventListener('click', () => deps.onMenu());
    const again = withIcon(el('button', 'rw-menu-btn rw-menu-btn-primary', deps.online ? 'Multiplayer' : 'Rematch'), 'menu', 'rematch');
    again.type = 'button';
    again.title = 'Play again with the same options';
    again.addEventListener('click', () => deps.onRematch());
    bar.append(menu, again);
    card.append(bar);

    this.root.append(card);
    parent.append(this.root);
    this.resizer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.redraw()) : null;
    for (const c of this.charts) this.resizer?.observe(c.canvas);
    this.redraw();
  }

  dispose(): void {
    this.resizer?.disconnect();
    this.root.remove();
  }

  private chart(metric: MetricDef, series: ChartSeries[]): HTMLDivElement {
    const s = this.summary;
    const box = el('div', 'rw-chart');
    box.append(el('div', 'rw-chart-title', metric.title));
    const wrap = el('div', 'rw-chart-plot');
    const canvas = el('canvas', 'rw-chart-canvas');
    canvas.style.height = `${CHART_H}px`;
    const tip = el('div', 'rw-chart-tip');
    tip.hidden = true;
    wrap.append(canvas, tip);
    box.append(wrap);
    const view: ChartView = {
      canvas,
      tip,
      spec: { metric, history: s.history, series, mapCells: s.mapCells, lastAge: s.lastAge },
      hover: -1,
    };
    this.charts.push(view);
    canvas.addEventListener('pointermove', (e) => {
      const rect = canvas.getBoundingClientRect();
      const i = sampleAt(s.history, e.clientX - rect.left, rect.width, rect.height);
      if (i !== view.hover) {
        view.hover = i;
        this.draw(view);
        this.showTip(view, e.clientX - rect.left, rect.width);
      }
    });
    canvas.addEventListener('pointerleave', () => {
      view.hover = -1;
      view.tip.hidden = true;
      this.draw(view);
    });
    return box;
  }

  private showTip(view: ChartView, x: number, w: number): void {
    const h = this.summary.history[view.hover];
    if (h === undefined) {
      view.tip.hidden = true;
      return;
    }
    const rows = view.spec.series
      .map((s) => ({ s, v: h.players[s.id] !== undefined ? view.spec.metric.read(h.players[s.id]!, view.spec.mapCells) : 0 }))
      .sort((a, b) => b.v - a.v);
    view.tip.replaceChildren(el('div', 'rw-chart-tip-time', formatClock(h.time)));
    for (const { s, v } of rows) {
      const row = el('div', 'rw-chart-tip-row');
      const sw = el('span', 'rw-legend-swatch');
      sw.style.background = s.color;
      row.append(sw, el('span', 'rw-chart-tip-name', s.name), el('span', 'rw-chart-tip-val', view.spec.metric.format(v)));
      view.tip.append(row);
    }
    view.tip.hidden = false;
    // Keep the tip on the side away from the cursor.
    const left = x > w / 2;
    view.tip.style.left = left ? '' : `${Math.round(x + 14)}px`;
    view.tip.style.right = left ? `${Math.round(w - x + 14)}px` : '';
  }

  private redraw(): void {
    for (const c of this.charts) this.draw(c);
  }

  private draw(view: ChartView): void {
    const c = view.canvas;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (w <= 0 || h <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (c.width !== bw || c.height !== bh) {
      c.width = bw;
      c.height = bh;
    }
    const ctx = c.getContext('2d');
    if (ctx === null) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawChart(ctx, w, h, view.spec, THEME, view.hover);
  }

  private table(): HTMLTableElement {
    const s = this.summary;
    const t = el('table', 'rw-postmatch-table');
    const head = el('tr');
    for (const h of ['Player', 'Nation', 'Result', 'Age', 'Kills', 'Lost', 'Trained', 'Buildings', 'Gathered']) head.append(el('th', '', h));
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    for (const p of s.players) {
      const tr = el('tr', p.info.id === s.humanPlayer ? 'rw-you' : '');
      const name = el('td');
      const inner = el('div', 'rw-pm-name');
      const sw = el('span', 'rw-legend-swatch');
      sw.style.background = cssColor(p.info.color);
      inner.append(sw, el('span', '', p.info.name));
      name.append(inner);
      const result = p.won ? 'Won' : p.defeated ? 'Defeated' : s.winner >= 0 ? 'Lost' : 'Playing';
      tr.append(name);
      // Nation crest and age icon beside their names (nations/<id>.png, ages/age_<n>.png).
      tr.append(
        iconCell(NATIONS[p.info.nation].name, labelIcon('nations', p.info.nation)),
        iconCell(result, null),
        iconCell(ageDef(p.age).name.replace(' Age', ''), labelIcon('ages', `age_${p.age}`)),
      );
      const cells = [
        String(p.stats.kills),
        String(p.stats.lost),
        String(p.stats.trained),
        String(p.stats.buildings),
        formatAmount(gatheredTotal(p)),
      ];
      for (const c of cells) {
        const td = el('td');
        setText(td, c);
        tr.append(td);
      }
      body.append(tr);
    }
    t.append(thead, body);
    return t;
  }
}
