// The small mark over the player's own work elephant (sim/nations/workElephant.ts): it glows with the load
// while a log is on its way, and stays as a plain icon while it goes for the next one. Gone on the war map.

import { ScreenProjector } from '../input/ScreenProjector';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { World } from '../sim/World';
import { el, setText } from './dom';
import './helperMarks.css';
import { resourceIcon } from './icons';

/** Over the mahout's head (m). */
const HEIGHT = 4.9;
/** Hidden past this strategic zoom level. */
const ZOOM_OUT = 0.35;

interface Mark {
  root: HTMLDivElement;
  text: HTMLSpanElement;
  /** Where it hangs, following the squad's 20 steps a second smoothly. */
  x: number;
  z: number;
}

export interface HelperMarksDeps {
  world: World;
  camera: RTSCamera;
  humanPlayer: number;
}

export class HelperMarks {
  private readonly marks = new Map<number, Mark>();
  private readonly proj = new ScreenProjector();

  constructor(private readonly parent: HTMLElement, private readonly deps: HelperMarksDeps) {}

  update(dt: number): void {
    const { world, camera, humanPlayer } = this.deps;
    let begun = false;
    for (const [id, m] of this.marks) {
      if (world.getSquad(id)?.hauls === true) continue;
      m.root.remove();
      this.marks.delete(id);
    }
    for (const sq of world.squads) {
      const h = sq.haul;
      if (h === undefined || sq.owner !== humanPlayer) continue;
      const m = this.marks.get(sq.id) ?? this.make(sq.id, sq.anchor);
      const k = Math.min(1, dt * 10);
      m.x += (sq.anchor.x - m.x) * k;
      m.z += (sq.anchor.z - m.z) * k;
      if (!begun) this.proj.begin(camera.camera, window.innerWidth || 1, window.innerHeight || 1);
      begun = true;
      const works = !sq.destroyed && sq.garrison < 0 && h.phase !== 'told' && h.phase !== 'fled';
      const { proj } = this;
      const seen = works && camera.strategicT <= ZOOM_OUT && proj.project(m.x, world.groundY(m.x, m.z) + HEIGHT, m.z) && proj.onScreen();
      if (m.root.hidden === seen) m.root.hidden = !seen;
      if (!seen) continue;
      m.root.classList.toggle('rw-loaded', h.load > 0);
      setText(m.text, h.load > 0 ? String(h.load) : '');
      m.root.style.transform = `translate(${Math.round(proj.sx)}px,${Math.round(proj.sy)}px) translate(-50%,-100%)`;
    }
  }

  private make(id: number, at: { x: number; z: number }): Mark {
    const root = el('div', 'rw-helper');
    const icon = el('span', 'rw-helper-icon');
    icon.innerHTML = resourceIcon('timber');
    const text = el('span');
    root.hidden = true;
    root.append(icon, text);
    this.parent.append(root);
    const m = { root, text, x: at.x, z: at.z };
    this.marks.set(id, m);
    return m;
  }
}
