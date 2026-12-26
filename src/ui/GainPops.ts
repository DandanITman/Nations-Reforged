// "+30" with the resource's icon, rising over the place where goods were handed in ('delivered' events): who
// carries what, and what it is worth, seen in the world and not only in the top bar. Own goods only.

import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import { el } from './dom';
import './gainPops.css';
import { resourceIcon } from './icons';

/** Labels on screen at most: the oldest one gives way. */
export const MAX_POPS = 12;
/** Seconds one lives, and how far it rises (m). */
const LIFE = 1.7;
const RISE = 2.4;
const FROM = 2.2;
/** Hidden past this strategic zoom level. */
const ZOOM_OUT = 0.35;
/** Goods for the same place within this distance (m) of a label this young (s) add up on it. */
const JOIN = 3;
const JOIN_AGE = 0.4;

interface Pop {
  root: HTMLDivElement;
  icon: HTMLSpanElement;
  text: HTMLSpanElement;
  res: string;
  amount: number;
  x: number;
  y: number;
  z: number;
  /** Seconds old; LIFE or more when free. */
  age: number;
}

export interface GainPopsDeps {
  world: World;
  camera: RTSCamera;
  humanPlayer: number;
}

export class GainPops {
  private readonly layer = el('div', 'rw-gains');
  private readonly pops: Pop[] = [];
  private readonly proj = new ScreenProjector();
  private seq: number;

  constructor(parent: HTMLElement, private readonly deps: GainPopsDeps) {
    this.seq = deps.world.events.lastSeq;
    parent.append(this.layer);
  }

  /** Labels shown now (tests). */
  get shown(): number {
    return this.pops.filter((p) => p.age < LIFE).length;
  }

  update(dt: number): void {
    const { world, camera } = this.deps;
    if (world.events.lastSeq !== this.seq) this.seq = world.events.forEachSince(this.seq, this.onEvent);
    if (!this.pops.some((p) => p.age < LIFE)) return;
    const far = camera.strategicT > ZOOM_OUT;
    const { proj } = this;
    proj.begin(camera.camera, window.innerWidth || 1, window.innerHeight || 1);
    for (const p of this.pops) {
      if (p.age >= LIFE) continue;
      p.age += dt;
      const t = p.age / LIFE;
      const seen = t < 1 && !far && proj.project(p.x, p.y + FROM + RISE * (1 - (1 - t) * (1 - t)), p.z) && proj.onScreen();
      if (p.root.hidden === seen) p.root.hidden = !seen;
      if (!seen) continue;
      p.root.style.transform = `translate(${Math.round(proj.sx)}px,${Math.round(proj.sy)}px) translate(-50%,-100%)`;
      p.root.style.opacity = String(Math.min(1, (1 - t) * 3).toFixed(2));
    }
  }

  private readonly onEvent = (e: SimEvent): void => {
    if (e.kind !== 'delivered' || e.owner !== this.deps.humanPlayer || e.amount < 0.5) return;
    const near = this.pops.find((p) => p.age < JOIN_AGE && p.res === e.res && Math.hypot(p.x - e.x, p.z - e.z) < JOIN);
    const p = near ?? this.free();
    if (near === undefined) {
      p.res = e.res;
      p.amount = 0;
      p.x = e.x;
      p.z = e.z;
      p.y = this.deps.world.groundY(e.x, e.z);
      p.age = 0;
      p.icon.innerHTML = resourceIcon(e.res);
    }
    p.amount += e.amount;
    p.text.textContent = `+${Math.round(p.amount)}`;
  };

  private free(): Pop {
    let old = this.pops.find((p) => p.age >= LIFE);
    if (old !== undefined) return old;
    if (this.pops.length >= MAX_POPS) {
      old = this.pops[0]!;
      for (const p of this.pops) if (p.age > old.age) old = p;
      return old;
    }
    const root = el('div', 'rw-gain');
    const icon = el('span', 'rw-gain-icon');
    const text = el('span');
    root.hidden = true;
    root.append(icon, text);
    this.layer.append(root);
    const p: Pop = { root, icon, text, res: '', amount: 0, x: 0, y: 0, z: 0, age: LIFE };
    this.pops.push(p);
    return p;
  }
}
