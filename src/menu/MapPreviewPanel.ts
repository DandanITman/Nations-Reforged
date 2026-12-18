// Map preview on the skirmish setup screen (play-test round 11, like the lobby maps of Rise of Nations and
// Age of Empires IV): a top-down picture of the map the lobby will play, with its name, hook line and size.
// The terrain is the minimap's own painter (ui/minimapTerrain.ts), the stone, metal and gold marks are the
// minimap's deposit marks (ui/minimapDeposits.ts), the sites use the objective glyphs of the minimap
// (ui/objectives/objectiveIcons.ts) in the neutral grey, and each start is a numbered disc in its player's
// colour (the number matches the player row). Maps are built off the main thread (mapPreview.ts).

import { MAP_SIDE, MAPS } from '../data/maps';
import type { MapSite } from '../sim/map/types';
import type { World } from '../sim/World';
import { cssColor, el, NEUTRAL_COLOR, setText } from '../ui/dom';
import { drawDepositMarks } from '../ui/minimapDeposits';
import { renderMinimapTerrain } from '../ui/minimapTerrain';
import { MINIMAP_CSS } from '../ui/objectives/minimapMarks';
import { OBJECTIVE_PATHS } from '../ui/objectives/objectiveIcons';
import { SIZE_NAMES, teamName, type LobbyState } from './lobby';
import { keyString, PreviewCache, PreviewLoader, previewKeyOf, workerRunner, type PreviewMap } from './mapPreview';

/** Oversample the small view so the same canvas also serves the enlarged view. */
const PREVIEW_PX = 720;
/** Site glyph size, start disc radius and its number size (CSS pixels at the minimap's scale). */
const SITE_PX = 7.5;
const START_R = 7.5;
const START_FONT = 10;
/** Repaints after the first paint of a map, so the deposit marker icons show once their files load (ms apart). */
const ICON_REFRESHES = 2;
const ICON_REFRESH_MS = 500;

/** Painted terrain per map key and pixel size (painting a large map takes a few milliseconds). */
const terrains = new PreviewCache<HTMLCanvasElement>(8);
const paths = new Map<string, Path2D>();

function sitePath(kind: MapSite['kind']): Path2D {
  let p = paths.get(kind);
  if (p === undefined) {
    p = new Path2D(OBJECTIVE_PATHS[kind]);
    paths.set(kind, p);
  }
  return p;
}

export class MapPreviewPanel {
  readonly root: HTMLElement;
  private readonly frame: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly status: HTMLDivElement;
  private readonly enlarge = el('button', 'rw-mapprev-enlarge');
  private readonly name: HTMLDivElement;
  private readonly hook: HTMLDivElement;
  readonly caption = el('div', 'rw-mapprev-caption');
  readonly teams = el('div', 'rw-mapprev-teams');
  private readonly dialog = el('dialog', 'rw-mapprev-dialog');
  private readonly facts: HTMLDivElement;
  /** Null without a 2D canvas (tests): the panel then shows only its text. */
  private readonly loader: PreviewLoader | null;
  /** Key string of the map wanted now, and of the one drawn. */
  private wantKey = '';
  private drawnKey = '';
  private map: PreviewMap | null = null;
  private colors: number[] = [];
  /** Key and colours of the last paint (a name change repaints nothing). */
  private painted = '';
  private refreshes = 0;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.root = el('div', 'rw-mapprev');
    this.frame = el('div', 'rw-mapprev-frame');
    this.canvas = el('canvas', 'rw-mapprev-canvas');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Battlefield preview with numbered player starting positions');
    this.canvas.width = this.canvas.height = PREVIEW_PX;
    this.status = el('div', 'rw-mapprev-status');
    const enlarge = this.enlarge;
    enlarge.type = 'button';
    enlarge.title = 'Inspect battlefield';
    enlarge.setAttribute('aria-label', enlarge.title);
    enlarge.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 8V3h5m4 0h5v5M3 12v5h5m4 0h5v-5"/></svg>';
    this.frame.append(this.canvas, this.status, enlarge);

    this.name = el('div', 'rw-mapprev-name');
    this.hook = el('div', 'rw-mapprev-hook');
    this.facts = el('div', 'rw-mapprev-facts');
    this.caption.append(this.name, this.hook);

    const close = el('button', 'rw-menu-btn', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => this.dialog.close());
    const title = el('h3', 'rw-menu-heading');
    title.id = 'rw-map-title';
    const header = el('div', 'rw-setup-section-heading');
    header.append(title, close);
    const detail = el('div', 'rw-mapprev-detail');
    this.dialog.setAttribute('aria-labelledby', title.id);
    this.dialog.append(header, detail, this.facts,
      el('div', 'rw-mapprev-legend', 'Numbers mark starting positions. Icons show resources and neutral sites.'));
    this.dialog.addEventListener('click', (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    enlarge.addEventListener('click', () => {
      if (this.wantKey !== this.drawnKey || !this.map) return;
      title.textContent = this.name.textContent;
      // Keep the preview in place and take a full-resolution snapshot for the dialog.
      const large = el('canvas', 'rw-mapprev-canvas');
      large.width = large.height = PREVIEW_PX;
      large.getContext('2d')?.drawImage(this.canvas, 0, 0);
      detail.replaceChildren(large);
      this.dialog.showModal();
    });
    this.root.append(this.frame, this.dialog);

    this.ctx = this.canvas.getContext('2d');
    this.loader = this.ctx === null ? null : new PreviewLoader(workerRunner(), (key, map) => this.ready(keyString(key), map));
  }

  /** Show the map `state` will play: the text at once, the picture from the cache or when it is built. */
  update(state: LobbyState): void {
    const key = previewKeyOf(state);
    this.colors = state.players.map((p) => p.color);
    const groups = new Map<number, HTMLElement>();
    state.players.forEach((player, i) => {
      const group = groups.get(player.team) ?? el('span', 'rw-team', player.team ? teamName(player.team) : 'Solo');
      const marker = el('span', 'rw-team-marker', String(i + 1));
      marker.style.background = cssColor(player.color);
      marker.title = player.name;
      group.append(marker);
      groups.set(player.team, group);
    });
    this.teams.replaceChildren(...groups.values());
    if (key === null) {
      this.wantKey = '';
      setText(this.name, state.map === 'random' ? 'Random' : MAPS[state.map].name);
      setText(this.hook, state.map === 'random' ? 'Picked from the seed.' : MAPS[state.map].hook);
      setText(this.facts, `${SIZE_NAMES[state.size]}, ${MAP_SIDE[state.size]} m, ${state.players.length} players`);
      this.setStatus('Enter a valid seed to see the map.');
      return;
    }
    const def = MAPS[key.kind];
    setText(this.name, def.name);
    setText(this.hook, def.hook);
    const random = state.map === 'random' ? '. Random pick from the seed' : '';
    setText(this.facts, `${SIZE_NAMES[key.size]}, ${MAP_SIDE[key.size]} m, ${key.players} players, seed ${key.seed}${random}.`);
    const target = keyString(key);
    if (this.wantKey === target) {
      if (this.drawnKey === target) this.paint();
      return;
    }
    this.wantKey = target;
    if (this.loader === null) return;
    const hit = this.loader.request(key);
    if (hit !== null) this.show(this.wantKey, hit);
    else this.setStatus('Drawing the map...');
  }

  dismiss(): boolean {
    if (!this.dialog.open) return false;
    this.dialog.close();
    return true;
  }

  dispose(): void {
    this.dismiss();
    this.loader?.dispose();
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.root.remove();
  }

  private ready(key: string, map: PreviewMap): void {
    if (key === this.wantKey) this.show(key, map);
  }

  private show(key: string, map: PreviewMap): void {
    if (key !== this.drawnKey) {
      this.drawnKey = key;
      this.map = map;
      this.refreshes = 0;
    }
    this.setStatus('');
    this.paint();
  }

  private setStatus(text: string): void {
    setText(this.status, text);
    this.frame.classList.toggle('busy', text !== '');
    this.enlarge.disabled = text !== '';
  }

  private paint(force = false): void {
    const ctx = this.ctx;
    const map = this.map;
    if (ctx === null || map === null) return;
    const sig = `${this.drawnKey}|${this.colors.join(',')}`;
    if (!force && sig === this.painted) return;
    this.painted = sig;
    const px = this.canvas.width;
    const tKey = `${this.drawnKey}@${px}`;
    let terrain = terrains.get(tKey);
    if (terrain === undefined) {
      terrain = renderMinimapTerrain(map, px, px);
      terrains.set(tKey, terrain);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(terrain, 0, 0);
    const k = px / map.width;
    const toPx = (v: number): number => v * k;
    // The deposit marks read only world.map when drawn for every viewer (viewer -1).
    drawDepositMarks(ctx, { map } as unknown as World, -1, toPx);
    const u = Math.max(0.5, px / MINIMAP_CSS);
    this.drawSites(ctx, map.sites, toPx, u);
    this.drawStarts(ctx, map, toPx, u);

    if (this.refreshes < ICON_REFRESHES && this.refreshTimer === null) {
      this.refreshes++;
      this.refreshTimer = setTimeout(() => {
        this.refreshTimer = null;
        this.paint(true);
      }, ICON_REFRESH_MS);
    }
  }

  /** Objective sites in the neutral grey with a dark outline (the minimap's objective look). */
  private drawSites(ctx: CanvasRenderingContext2D, sites: readonly MapSite[], toPx: (v: number) => number, u: number): void {
    const scale = (SITE_PX * u) / 16;
    const fill = cssColor(NEUTRAL_COLOR);
    ctx.save();
    ctx.lineJoin = 'round';
    for (const s of sites) {
      const p = sitePath(s.kind);
      ctx.save();
      ctx.translate(toPx(s.x), toPx(s.z));
      ctx.scale(scale, scale);
      ctx.translate(-8, -8);
      ctx.lineWidth = (2.2 * u) / scale;
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.9)';
      ctx.stroke(p);
      ctx.fillStyle = fill;
      ctx.fill(p, 'evenodd');
      ctx.restore();
    }
    ctx.restore();
  }

  /** Each start: its area as a tinted ring, then a disc in the player's colour with the slot number. */
  private drawStarts(ctx: CanvasRenderingContext2D, map: PreviewMap, toPx: (v: number) => number, u: number): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(START_FONT * u)}px system-ui, "Segoe UI", sans-serif`;
    map.starts.forEach((s, i) => {
      const color = cssColor(this.colors[i] ?? NEUTRAL_COLOR);
      const x = toPx(s.x);
      const y = toPx(s.z);
      const area = Math.max(START_R * u * 1.6, toPx(s.radius));
      ctx.beginPath();
      ctx.arc(x, y, area, 0, Math.PI * 2);
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.5 * u;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, START_R * u, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.6 * u;
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.92)';
      ctx.stroke();
      const label = String(i + 1);
      ctx.lineWidth = 2.4 * u;
      ctx.strokeStyle = 'rgba(8, 10, 14, 0.75)';
      ctx.strokeText(label, x, y + 0.5 * u);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, x, y + 0.5 * u);
    });
    ctx.restore();
  }
}
