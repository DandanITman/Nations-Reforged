// Floating capture bars (docs/TECH.md section 23.4): a small bar over the Town Hall of every contested city
// (City.capture > 0), filled in the capturer's colour, with the city's name and percent. Projected to screen
// space each frame from a pool of DOM elements; they fade out as strategic zoom rises and hide beyond it.
// Play-test round 2: a broken Town Hall's capture countdown shows instead ("Bree falls in 23 s", a draining
// bar), "contested" while defenders hold it and "waiting" while the capturer has nobody near.

import { ScreenProjector } from '../input/ScreenProjector';
import { BUILDING_PICK_HEIGHT } from '../input/buildingPick';
import type { RTSCamera } from '../render/camera/RTSCamera';
import { hallInfo, newHallInfo } from '../sim/capture/hall';
import type { World } from '../sim/World';
import { cssColor, el, playerColor, setText } from './dom';
import { LastBellButton, type LastBellDeps } from './LastBellButton';

/** Bars fade out between these strategic zoom levels and are hidden above the second. */
export const BAR_FADE_FROM = 0.4;
export const BAR_FADE_TO = 0.65;
/** Height of the bar above the Town Hall's ground (m): just over its roof and banner. */
export const BAR_LIFT = BUILDING_PICK_HEIGHT.town_hall + 3;
/** Bars this far past the screen edge (px) still count as on screen, so they slide out instead of popping. */
export const BAR_MARGIN = 60;

/** Opacity of the bars at strategic zoom `t`: 1 close up, 0 from BAR_FADE_TO. */
export function captureBarOpacity(t: number): number {
  if (t <= BAR_FADE_FROM) return 1;
  if (t >= BAR_FADE_TO) return 0;
  return 1 - (t - BAR_FADE_FROM) / (BAR_FADE_TO - BAR_FADE_FROM);
}

/**
 * Screen point (CSS px, y down) of a bar over a Town Hall at (x, z) with its ground at `groundY`, into `out`.
 * False when the point is behind the camera or off screen beyond BAR_MARGIN.
 */
export function barScreenPos(
  proj: ScreenProjector,
  x: number,
  groundY: number,
  z: number,
  out: { x: number; y: number },
): boolean {
  if (!proj.project(x, groundY + BAR_LIFT, z)) return false;
  const sx = proj.sx;
  const sy = proj.sy;
  if (sx < -BAR_MARGIN || sy < -BAR_MARGIN || sx > proj.width + BAR_MARGIN || sy > proj.height + BAR_MARGIN) return false;
  out.x = sx;
  out.y = sy;
  return true;
}

/** A broken Town Hall countdown's label: "Bree falls in 23 s", "Bree contested", "Bree: 23 s, waiting" or, stopped by the Last Bell, "Bree: 23 s, stopped". */
export function hallLabel(name: string, left: number, contested: boolean, waiting: boolean, stopped = false): string {
  const s = Math.max(0, Math.ceil(left - 1e-9));
  if (stopped) return `${name}: ${s} s, stopped`;
  if (waiting) return `${name}: ${s} s, waiting`;
  return contested ? `${name} contested` : `${name} falls in ${s} s`;
}

export interface CaptureBarsDeps {
  world: World;
  camera: RTSCamera;
  /** The human's Last Bell button (none in tests and for spectators). */
  bell?: LastBellDeps;
}

interface Bar {
  root: HTMLDivElement;
  fill: HTMLDivElement;
  label: HTMLSpanElement;
  city: number;
  x: number;
  y: number;
  pct: number;
  text: string;
  color: number;
  shown: boolean;
}

export class CaptureBars {
  readonly root: HTMLDivElement;
  private readonly deps: CaptureBarsDeps;
  private readonly bars: Bar[] = [];
  private readonly proj = new ScreenProjector();
  private readonly pos = { x: 0, y: 0 };
  private readonly hall = newHallInfo();
  private readonly bell: LastBellButton | null;
  private opacity = -1;

  constructor(parent: HTMLElement, deps: CaptureBarsDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-capbars');
    parent.append(this.root);
    this.bell = deps.bell ? new LastBellButton(parent, deps.bell) : null;
  }

  /** Number of bars on screen (tests and debug). */
  get shown(): number {
    let n = 0;
    for (const b of this.bars) if (b.shown) n++;
    return n;
  }

  /** Place a bar over every contested city (call every frame after the camera moved). */
  update(): void {
    this.bell?.update();
    const { world, camera } = this.deps;
    const opacity = captureBarOpacity(camera.strategicT);
    let n = 0;
    if (opacity > 0) {
      if (opacity !== this.opacity) {
        this.opacity = opacity;
        this.root.style.opacity = String(opacity);
      }
      this.proj.begin(camera.camera, window.innerWidth || 1, window.innerHeight || 1);
      const cities = world.cities;
      for (let i = 0; i < cities.length; i++) {
        const c = cities[i]!;
        if (c.ruined) continue;
        const h = this.hall;
        const countdown = hallInfo(world, c, h) && h.by >= 0;
        if (!countdown && (!(c.capture > 0) || c.capturer < 0)) continue;
        const hall = world.getBuilding(c.townHall);
        const x = hall ? hall.x : c.x;
        const z = hall ? hall.z : c.z;
        if (!barScreenPos(this.proj, x, world.groundY(x, z), z, this.pos)) continue;
        if (countdown) {
          this.place(this.bar(n++), c.id, hallLabel(c.name, h.left, h.contested, h.waiting, h.stopped), h.left / h.total, playerColor(world.players, h.by));
        } else {
          const pct = Math.floor(Math.min(1, Math.max(0, c.capture)) * 100);
          this.place(this.bar(n++), c.id, `${c.name} ${pct}%`, c.capture, playerColor(world.players, c.capturer));
        }
      }
    }
    for (let i = n; i < this.bars.length; i++) {
      const b = this.bars[i]!;
      if (!b.shown) continue;
      b.shown = false;
      b.root.hidden = true;
    }
  }

  private place(b: Bar, city: number, text: string, capture: number, color: number): void {
    if (!b.shown) {
      b.shown = true;
      b.root.hidden = false;
    }
    const x = Math.round(this.pos.x);
    const y = Math.round(this.pos.y);
    if (x !== b.x || y !== b.y) {
      b.x = x;
      b.y = y;
      b.root.style.transform = `translate(${x}px, ${y}px)`;
    }
    const pct = Math.floor(Math.min(1, Math.max(0, capture)) * 100);
    if (pct !== b.pct || city !== b.city) {
      b.pct = pct;
      b.fill.style.width = `${pct}%`;
    }
    if (text !== b.text) {
      b.text = text;
      setText(b.label, text);
    }
    b.city = city;
    if (color !== b.color) {
      b.color = color;
      b.fill.style.background = cssColor(color);
      b.root.style.setProperty('--rw-capturer', cssColor(color));
    }
  }

  private bar(i: number): Bar {
    let b = this.bars[i];
    if (b) return b;
    const root = el('div', 'rw-capbar');
    const label = el('span', 'rw-capbar-label');
    const track = el('div', 'rw-capbar-track');
    const fill = el('div', 'rw-capbar-fill');
    track.append(fill);
    root.append(label, track);
    root.hidden = true;
    this.root.append(root);
    b = { root, fill, label, city: -1, x: NaN, y: NaN, pct: -1, text: '', color: -1, shown: false };
    this.bars.push(b);
    return b;
  }
}
