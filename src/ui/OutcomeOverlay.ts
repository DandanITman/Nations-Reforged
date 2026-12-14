// Victory and defeat overlay (docs/TECH.md section 23.4, GDD 13): shown when World.outcome is set or the
// human player is defeated. "Victory" or "Defeat", the match time, a short stats line, and a Close button
// that lets the player keep watching (the match keeps running underneath). With the game shell's actions
// (TECH 28.1) it also offers Post-match and Main Menu.

import type { World } from '../sim/World';
import { el, isolatePointer, setText, withIcon } from './dom';
import { iconOr } from './iconFiles';
import { outcomeOf, type VictoryKind } from './outcomeText';

/** Buttons the game shell adds to the overlay (each shown only when given). */
export interface OutcomeActions {
  postMatch?: () => void;
  mainMenu?: () => void;
}

export interface OutcomeDeps {
  world: World;
  humanPlayer: number;
  actions?: OutcomeActions;
}

export class OutcomeOverlay {
  readonly root: HTMLDivElement;
  private readonly deps: OutcomeDeps;
  private readonly card: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly titleIcon: HTMLSpanElement;
  private readonly titleText: HTMLSpanElement;
  private readonly sub: HTMLDivElement;
  private readonly time: HTMLDivElement;
  private readonly stats: HTMLDivElement;
  /** What was last shown ('' none), and what the player closed (it stays closed until that changes). */
  private shownKind = '';
  private shownHow: VictoryKind | '' = '';
  private closedKind = '';
  /** Sim time the human was first seen defeated, or -1. */
  private defeatedAt = -1;

  constructor(parent: HTMLElement, deps: OutcomeDeps) {
    this.deps = deps;
    this.root = el('div', 'rw-outcome');
    this.root.hidden = true;
    this.card = el('div', 'rw-panel rw-outcome-card');
    // How the match was won (victory/<kind>.png) beside "Victory" or "Defeat"; hidden while there is no file.
    this.title = el('div', 'rw-outcome-title');
    this.titleIcon = el('span', 'rw-outcome-icon');
    this.titleIcon.hidden = true;
    this.titleText = el('span', 'rw-outcome-name');
    this.title.append(this.titleIcon, this.titleText);
    this.sub = el('div', 'rw-outcome-sub');
    this.time = el('div', 'rw-outcome-time');
    this.stats = el('div', 'rw-outcome-stats');
    const close = withIcon(el('button', 'rw-btn rw-outcome-close', 'Close'), 'hud', 'close');
    close.type = 'button';
    close.tabIndex = -1;
    close.title = 'Close and keep watching';
    close.addEventListener('click', () => this.close());
    const buttons = el('div', 'rw-outcome-buttons');
    const action = (label: string, icon: string, title: string, run: (() => void) | undefined): void => {
      if (!run) return;
      const b = withIcon(el('button', 'rw-btn rw-outcome-close', label), 'menu', icon);
      b.type = 'button';
      b.tabIndex = -1;
      b.title = title;
      b.addEventListener('click', () => run());
      buttons.append(b);
    };
    action('Post-match', 'postMatch', 'Graphs and totals of the match', deps.actions?.postMatch);
    action('Main Menu', 'mainMenu', 'Leave the match', deps.actions?.mainMenu);
    buttons.append(close);
    this.card.append(this.title, this.sub, this.time, this.stats, buttons);
    this.root.append(this.card);
    isolatePointer(this.card);
    parent.append(this.root);
  }

  /** True while the overlay shows. */
  get visible(): boolean {
    return !this.root.hidden;
  }

  /** Check the match state (call at about 10 Hz; cheap while the match goes on). */
  update(): void {
    const { world, humanPlayer } = this.deps;
    const ps = world.playerStates[humanPlayer];
    if (ps?.defeated && this.defeatedAt < 0) this.defeatedAt = world.time;
    if (world.outcome === null && !(ps?.defeated ?? false)) return;
    const view = outcomeOf(world, humanPlayer, this.defeatedAt >= 0 ? this.defeatedAt : world.time);
    if (view === null) return;
    // A defeat seen first and a victory of someone else later are the same story: keep it closed.
    if (view.kind === this.closedKind) return;
    if (view.kind !== this.shownKind) {
      this.shownKind = view.kind;
      this.card.classList.toggle('rw-victory', view.kind === 'victory');
      this.card.classList.toggle('rw-defeat', view.kind === 'defeat');
      this.root.hidden = false;
    }
    if (view.how !== this.shownHow) {
      this.shownHow = view.how;
      const html = iconOr('victory', view.how, '');
      this.titleIcon.innerHTML = html;
      this.titleIcon.hidden = html === '';
    }
    setText(this.titleText, view.title);
    setText(this.sub, view.sub);
    setText(this.time, view.time);
    setText(this.stats, view.stats);
  }

  close(): void {
    this.closedKind = this.shownKind;
    this.root.hidden = true;
  }
}
