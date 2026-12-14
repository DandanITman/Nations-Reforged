// Debug readout in the top-left corner when ?debug=1 (docs/TECH.md sections 14 and 19).

import { el, setText } from './dom';

export class DebugReadout {
  readonly root: HTMLDivElement;
  private readonly fps: HTMLSpanElement;
  private readonly sim: HTMLSpanElement;
  private readonly squads: HTMLSpanElement;
  private readonly soldiers: HTMLSpanElement;
  private readonly cam: HTMLSpanElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'rw-panel rw-debug');
    const row = (label: string): HTMLSpanElement => {
      const value = el('span', 'rw-debug-val', '0');
      this.root.append(el('span', 'rw-debug-key', label), value);
      return value;
    };
    this.fps = row('FPS');
    this.sim = row('Sim');
    this.squads = row('Squads');
    this.soldiers = row('Soldiers');
    this.cam = row('Camera');
    parent.append(this.root);
  }

  /** cameraHeight: meters above the camera target. */
  update(fps: number, simMs: number, squads: number, soldiers: number, cameraHeight: number): void {
    setText(this.fps, fps.toFixed(0));
    setText(this.sim, `${simMs.toFixed(2)} ms`);
    setText(this.squads, String(squads));
    setText(this.soldiers, String(soldiers));
    setText(this.cam, `${cameraHeight.toFixed(0)} m`);
  }
}
