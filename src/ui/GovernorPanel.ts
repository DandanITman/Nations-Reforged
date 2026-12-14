// Economy Governor panel (docs/TECH.md section 22.2, GDD 6.2): a small drop-down under the top bar with the
// presets (Boom, Military, Balanced, Custom, Off) and a slider per resource for Custom. Issues setGovernor.

import { RESOURCE_NAMES, type Resource } from '../data/resources';
import type { Command, GovernorFocus, PlayerState } from '../sim/types';
import { CLOSE_ICON, el, isolatePointer, setText, withIcon } from './dom';
import { OIL_AGE } from './econText';
import { resourceIcon } from './icons';
import { GOVERNOR_LABEL } from './TopBar';

const FOCI: readonly GovernorFocus[] = ['boom', 'military', 'balanced', 'custom', 'off'];

const FOCUS_HINT: Record<GovernorFocus, string> = {
  boom: 'Idle citizens favour food and timber.',
  military: 'Idle citizens favour food, metal and wealth.',
  balanced: 'Idle citizens spread over every resource.',
  custom: 'Idle citizens follow your sliders.',
  off: 'Idle citizens wait for your orders.',
};

/**
 * Resources with a slider (oil joins from the Industrial age). Knowledge steers the scholars: at 0 the
 * governor leaves idle scholars alone.
 */
const SLIDER_RES: readonly Resource[] = ['food', 'timber', 'stone', 'metal', 'wealth', 'knowledge', 'oil'];

interface Slider {
  res: Resource;
  row: HTMLDivElement;
  input: HTMLInputElement;
  value: HTMLSpanElement;
  /** Last weight shown from the player state (NaN = not yet). */
  shown: number;
}

export interface GovernorDeps {
  player: number;
  issue: (cmd: Command) => void;
  /** Close the panel (the HUD owns the open flag). */
  close: () => void;
}

export class GovernorPanel {
  readonly root: HTMLDivElement;
  private readonly deps: GovernorDeps;
  private readonly buttons = new Map<GovernorFocus, HTMLButtonElement>();
  private readonly hint: HTMLDivElement;
  private readonly sliders: Slider[] = [];
  private readonly sliderBox: HTMLDivElement;
  private focus: GovernorFocus | null = null;
  /** True while the player drags a slider: the state echo must not move it under the hand. */
  private dragging = false;
  private ps: PlayerState | null = null;

  constructor(parent: HTMLElement, deps: GovernorDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-panel rw-gov');
    this.root.hidden = true;
    const head = el('div', 'rw-gov-head');
    head.append(el('span', 'rw-gov-title', 'Economy Governor'));
    const close = el('button', 'rw-x', '');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close (Esc)';
    close.innerHTML = CLOSE_ICON;
    close.addEventListener('click', () => deps.close());
    head.append(close);

    const row = el('div', 'rw-gov-foci');
    for (const f of FOCI) {
      // The focus's painted icon (governor/<focus>.png) over the label, when the file exists.
      const b = withIcon(el('button', 'rw-gov-focus', GOVERNOR_LABEL[f]), 'governor', f);
      b.type = 'button';
      b.tabIndex = -1;
      b.title = FOCUS_HINT[f];
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => this.setFocus(f));
      row.append(b);
      this.buttons.set(f, b);
    }
    this.hint = el('div', 'rw-gov-hint');

    this.sliderBox = el('div', 'rw-gov-sliders');
    for (const res of SLIDER_RES) {
      const r = el('div', 'rw-gov-row');
      const icon = el('span', 'rw-ico');
      icon.innerHTML = resourceIcon(res);
      const name = el('span', 'rw-gov-name', RESOURCE_NAMES[res]);
      const input = el('input', 'rw-gov-range');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '5';
      input.tabIndex = -1;
      input.title =
        res === 'knowledge'
          ? 'How much idle scholars favour study (0: they wait for your orders)'
          : `How much idle citizens favour ${RESOURCE_NAMES[res].toLowerCase()}`;
      const value = el('span', 'rw-gov-val', '50');
      const slider: Slider = { res, row: r, input, value, shown: NaN };
      // The release may land outside the slider, so it is caught on the window. A focused range input
      // would swallow the camera keys, so it lets go of the focus then.
      const release = (): void => {
        this.dragging = false;
        input.blur();
      };
      input.addEventListener('pointerdown', () => {
        this.dragging = true;
        window.addEventListener('pointerup', release, { once: true });
        window.addEventListener('pointercancel', release, { once: true });
      });
      input.addEventListener('input', () => setText(value, input.value));
      input.addEventListener('change', () => {
        release();
        this.applyCustom();
      });
      r.append(icon, name, input, value);
      this.sliderBox.append(r);
      this.sliders.push(slider);
    }

    this.root.append(head, row, this.hint, this.sliderBox);
    isolatePointer(this.root);
    parent.append(this.root);
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  setOpen(open: boolean): void {
    if (this.root.hidden === !open) return;
    this.root.hidden = !open;
    if (open && this.ps) this.update(this.ps);
  }

  /** Show the player's current focus and weights (call at about 10 Hz; cheap when closed). */
  update(ps: PlayerState): void {
    this.ps = ps;
    if (this.root.hidden) return;
    if (ps.governor !== this.focus) {
      this.focus = ps.governor;
      for (const [f, b] of this.buttons) b.classList.toggle('on', f === ps.governor);
      setText(this.hint, FOCUS_HINT[ps.governor]);
      this.sliderBox.classList.toggle('dim', ps.governor !== 'custom');
    }
    const oil = ps.age >= OIL_AGE;
    for (const s of this.sliders) {
      if (s.res === 'oil') s.row.hidden = !oil;
      if (this.dragging) continue;
      const w = Math.round((ps.weights[s.res] ?? 0) * 100);
      if (w === s.shown) continue;
      s.shown = w;
      s.input.value = String(w);
      setText(s.value, String(w));
    }
  }

  private setFocus(focus: GovernorFocus): void {
    this.deps.issue({
      kind: 'setGovernor',
      player: this.deps.player,
      focus,
      weights: focus === 'custom' ? this.readWeights() : null,
    });
  }

  /** Moving any slider switches to Custom with the slider values. */
  private applyCustom(): void {
    this.deps.issue({ kind: 'setGovernor', player: this.deps.player, focus: 'custom', weights: this.readWeights() });
  }

  /** Weights 0 to 1 from the sliders; resources without a slider keep the player's value. */
  private readWeights(): Record<Resource, number> {
    const base = this.ps?.weights;
    const out: Record<Resource, number> = {
      food: base?.food ?? 0.5,
      timber: base?.timber ?? 0.5,
      stone: base?.stone ?? 0.5,
      metal: base?.metal ?? 0.5,
      wealth: base?.wealth ?? 0.5,
      knowledge: base?.knowledge ?? 0.5,
      oil: base?.oil ?? 0.5,
    };
    for (const s of this.sliders) out[s.res] = Number(s.input.value) / 100;
    return out;
  }
}
