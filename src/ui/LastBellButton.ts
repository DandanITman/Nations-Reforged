// The Last Bell button (play-test round 17, sim/capture/lastBell.ts): one big button under the top edge while
// an enemy's countdown runs on the player's capital. It says what this nation's bell does. Gone once it
// rang, and gone with the countdown.

import { LAST_BELL } from '../data/lastBell';
import type { UiState } from '../input/UiState';
import { lastBellProblem } from '../sim/capture';
import { hallInfo, newHallInfo } from '../sim/capture/hall';
import { nationOf } from '../sim/economy/players';
import type { Command } from '../sim/types';
import type { World } from '../sim/World';
import { el, isolatePointer, setText } from './dom';
import { iconOr } from './iconFiles';
import { BELL_ICON } from './icons';
import { panelButton, svgSpan } from './panelKit';

/** No letter is free: F2 rings (input/hotkeys.ts). */
export const LAST_BELL_KEY = 'F2';
/** Seconds the button waits for the sim after a press before it can be pressed again. */
const RESEND = 1.5;

export interface LastBellDeps {
  world: World;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  ui: UiState;
}

export class LastBellButton {
  readonly root: HTMLButtonElement;
  private readonly deps: LastBellDeps;
  private readonly when: HTMLSpanElement;
  private readonly help: HTMLSpanElement;
  private readonly hall = newHallInfo();
  private readonly keys = new Map([[LAST_BELL_KEY, () => this.ring()]]);
  private sentAt = -Infinity;
  private bound = false;

  constructor(parent: HTMLElement, deps: LastBellDeps) {
    this.deps = deps;
    const def = LAST_BELL[nationOf(deps.world, deps.humanPlayer)];
    this.root = panelButton('rw-lastbell');
    this.root.hidden = true;
    const [category, id] = def.icon.split('/');
    const art = svgSpan('rw-lastbell-art', iconOr(category!, id!, BELL_ICON));
    const text = el('span', 'rw-lastbell-text');
    this.when = el('span', 'rw-lastbell-when');
    this.help = el('span', 'rw-lastbell-help');
    text.append(this.when, el('strong', 'rw-lastbell-name', def.name), this.help);
    this.root.append(art, text, el('kbd', 'rw-lastbell-key', LAST_BELL_KEY));
    this.root.title = `The Last Bell: ${def.name}\nOnce a match, while an enemy takes your capital.`;
    this.root.addEventListener('click', () => this.ring());
    isolatePointer(this.root);
    parent.append(this.root);
  }

  private ring(): void {
    const { world, humanPlayer, issue } = this.deps;
    if (this.root.hidden || this.root.disabled) return;
    this.sentAt = world.time;
    issue({ kind: 'lastBell', player: humanPlayer, city: world.player(humanPlayer).capital });
    this.update();
  }

  /** Call every frame. */
  update(): void {
    const { world, humanPlayer, ui } = this.deps;
    const ps = world.playerStates[humanPlayer];
    const city = world.getCity(ps?.capital ?? -1);
    const show = ps !== undefined && !ps.bellUsed && !ps.defeated && world.outcome === null &&
      city !== undefined && city.owner === humanPlayer && hallInfo(world, city, this.hall) && this.hall.by >= 0;
    if (show !== this.bound) {
      this.bound = show;
      this.root.hidden = !show;
      ui.setHotkeys('lastBell', show ? this.keys : null);
    }
    if (!show) return;
    const why = lastBellProblem(world, humanPlayer);
    const s = Math.max(0, Math.ceil(this.hall.left - 1e-9));
    setText(this.when, this.hall.contested ? `${city.name} still stands` : `${city.name} falls in ${s} s`);
    setText(this.help, why ?? LAST_BELL[nationOf(world, humanPlayer)].help);
    this.root.disabled = why !== null || world.time - this.sentAt < RESEND;
  }
}
