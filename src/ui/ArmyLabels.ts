// Floating army labels (docs/TECH.md section 24.7, GDD 10.1): over each own army's centre, its name and
// what it is doing ("1st Army: Marching to Red Ford"). Projected to screen space each frame from a pool of
// DOM elements, eased so they glide with the army; they fade out in deep strategic zoom.

import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { World } from '../sim/World';
import { armyStateText } from './armyText';
import { el, setText } from './dom';

/** Labels fade out between these strategic zoom levels and are hidden above the second. */
export const LABEL_FADE_FROM = 0.8;
export const LABEL_FADE_TO = 0.95;
/** Height of a label above the ground at the army centre (m). */
export const LABEL_LIFT = 9;
/** Labels this far past the screen edge (px) still count as on screen. */
const MARGIN = 80;
/** Easing rate of a label toward its army's centre (1/s). */
const EASE = 10;

/** Opacity of the labels at strategic zoom `t`. */
export function armyLabelOpacity(t: number): number {
  if (t <= LABEL_FADE_FROM) return 1;
  if (t >= LABEL_FADE_TO) return 0;
  return 1 - (t - LABEL_FADE_FROM) / (LABEL_FADE_TO - LABEL_FADE_FROM);
}

export interface ArmyLabelsDeps {
  world: World;
  camera: RTSCamera;
  humanPlayer: number;
}

interface Label {
  root: HTMLDivElement;
  name: HTMLSpanElement;
  state: HTMLSpanElement;
  /** Eased world centre. */
  wx: number;
  wz: number;
  sx: number;
  sy: number;
  shown: boolean;
  /** Frame it was last placed in. */
  frame: number;
}

export class ArmyLabels {
  readonly root: HTMLDivElement;
  private readonly deps: ArmyLabelsDeps;
  /** Label per army id. */
  private readonly labels = new Map<number, Label>();
  private readonly proj = new ScreenProjector();
  private opacity = -1;
  private frame = 0;

  constructor(parent: HTMLElement, deps: ArmyLabelsDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-armylabels');
    parent.append(this.root);
  }

  /** Labels on screen (tests and debug). */
  get shown(): number {
    let n = 0;
    for (const l of this.labels.values()) if (l.shown) n++;
    return n;
  }

  /** Place a label over every own army (call every frame after the camera moved). */
  update(dt: number): void {
    const { world, camera, humanPlayer } = this.deps;
    const opacity = armyLabelOpacity(camera.strategicT);
    const frame = ++this.frame;
    if (opacity > 0) {
      if (opacity !== this.opacity) {
        this.opacity = opacity;
        this.root.style.opacity = String(opacity);
      }
      this.proj.begin(camera.camera, window.innerWidth || 1, window.innerHeight || 1);
      const k = 1 - Math.exp(-EASE * dt);
      const armies = world.armies;
      for (let i = 0; i < armies.length; i++) {
        const a = armies[i]!;
        if (a.owner !== humanPlayer) continue;
        let x = 0;
        let z = 0;
        let m = 0;
        for (let j = 0; j < a.squads.length; j++) {
          const sq = world.getSquad(a.squads[j]!);
          if (!sq || sq.garrison >= 0) continue;
          x += sq.anchor.x;
          z += sq.anchor.z;
          m++;
        }
        if (m === 0) continue;
        x /= m;
        z /= m;
        const l = this.label(a.id, x, z);
        l.wx += (x - l.wx) * k;
        l.wz += (z - l.wz) * k;
        if (!this.proj.project(l.wx, world.surfaceY(l.wx, l.wz) + LABEL_LIFT, l.wz)) continue;
        const sx = this.proj.sx;
        const sy = this.proj.sy;
        if (sx < -MARGIN || sy < -MARGIN || sx > this.proj.width + MARGIN || sy > this.proj.height + MARGIN) continue;
        l.frame = frame;
        this.place(l, a.name, armyStateText(a), sx, sy);
      }
    }
    this.labels.forEach(this.sweep);
  }

  /** Hide labels not placed this frame; a disbanded army's label goes for good. */
  private readonly sweep = (l: Label, id: number): void => {
    if (l.frame === this.frame) return;
    if (l.shown) {
      l.shown = false;
      l.root.hidden = true;
    }
    if (!this.deps.world.getArmy(id)) {
      l.root.remove();
      this.labels.delete(id);
    }
  };

  private place(l: Label, name: string, state: string, sx: number, sy: number): void {
    if (!l.shown) {
      l.shown = true;
      l.root.hidden = false;
    }
    setText(l.name, name);
    setText(l.state, state);
    const x = Math.round(sx);
    const y = Math.round(sy);
    if (x !== l.sx || y !== l.sy) {
      l.sx = x;
      l.sy = y;
      l.root.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  /** The label of army `army` (a new one starts at the army's centre). */
  private label(army: number, x: number, z: number): Label {
    let l = this.labels.get(army);
    if (l) return l;
    const root = el('div', 'rw-armylabel');
    const name = el('span', 'rw-armylabel-name');
    const state = el('span', 'rw-armylabel-state');
    root.append(name, state);
    root.hidden = true;
    this.root.append(root);
    l = { root, name, state, wx: x, wz: z, sx: NaN, sy: NaN, shown: false, frame: -1 };
    this.labels.set(army, l);
    return l;
  }
}
