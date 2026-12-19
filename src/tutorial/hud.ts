// The tutorial card (docs/TECH.md section 29): near the top left, the lesson's name, the step number and
// a progress bar, the step's title and text, a live progress line, Next on read-only steps and Skip
// tutorial always. Between steps it says "Well done" for a moment; at the end a finish card offers Back to
// Menu or Keep Playing. A soft outline or a ring on the map points at what the step needs.

import { menuAction } from '../menu/menuAction';
import type { Selection } from '../input/Selection';
import type { RTSCamera } from '../render/camera/RTSCamera';
import type { Command } from '../sim/types';
import type { World } from '../sim/World';
import { el, isolatePointer, setText } from '../ui/dom';
import { iconOr } from '../ui/iconFiles';
import { tutorialSpec } from './defs';
import { TutorialMarks } from './marks';
import { markFinished } from './progress';
import { TutorialRun } from './run';
import { newHighlight } from './step';
import './tutorial.css';

export interface TutorialHudDeps {
  world: World;
  selection: Selection;
  camera: RTSCamera;
  humanPlayer: number;
  issue: (cmd: Command) => void;
  /** Back to Menu on the finish card (the game's exit to the main menu). */
  onExit?: () => void;
}

/** Seconds between step checks. */
const CHECK_PERIOD = 0.2;
/** Seconds the "Well done" line shows between steps. */
const FLASH_TIME = 1.3;

// The painted check (hud/check.png) where the file exists, else the SVG.
const CHECK_ICON = iconOr(
  'hud',
  'check',
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
);

type Mode = 'step' | 'flash' | 'end' | 'closed';

/** The instruction card, step progress and highlights of a running tutorial. */
export class TutorialHud {
  private readonly deps: TutorialHudDeps;
  private readonly run: TutorialRun | null;
  private readonly card: HTMLDivElement;
  private readonly count: HTMLSpanElement;
  private readonly fill: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private readonly note: HTMLDivElement;
  private readonly well: HTMLDivElement;
  private readonly stepActions: HTMLDivElement;
  private readonly endActions: HTMLDivElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly marks: TutorialMarks | null;
  private readonly hl = newHighlight();
  private mode: Mode = 'step';
  private flash = 0;
  private acc = CHECK_PERIOD;
  private shown = -1;

  constructor(root: HTMLElement, id: string, deps: TutorialHudDeps) {
    this.deps = deps;
    const spec = tutorialSpec(id);
    this.run = TutorialRun.create(id, {
      world: deps.world,
      selection: deps.selection,
      player: deps.humanPlayer,
      view: deps.camera,
      issue: deps.issue,
    });

    this.card = el('div', 'rw-panel rw-tut');
    const head = el('div', 'rw-tut-head');
    head.append(el('span', 'rw-tut-name', spec !== undefined ? `Tutorial: ${spec.name}` : 'Tutorial'));
    this.count = el('span', 'rw-tut-count');
    head.append(this.count);
    const bar = el('div', 'rw-tut-bar');
    this.fill = el('div', 'rw-tut-fill');
    bar.append(this.fill);
    this.title = el('div', 'rw-tut-title');
    this.text = el('div', 'rw-tut-text');
    this.note = el('div', 'rw-tut-note');
    this.note.hidden = true;
    this.well = el('div', 'rw-tut-well');
    this.well.innerHTML = CHECK_ICON;
    this.well.append(el('span', '', 'Well done'));
    this.well.hidden = true;

    this.stepActions = el('div', 'rw-tut-actions');
    this.nextBtn = this.button('Next', 'hud/play', 'rw-tut-primary', () => this.next());
    this.stepActions.append(this.nextBtn, this.button('Skip tutorial', 'hud/faster', 'rw-tut-quiet', () => this.skip()));
    this.endActions = el('div', 'rw-tut-actions');
    this.endActions.append(this.button('Back to Menu', 'menu/mainMenu', 'rw-tut-primary', () => this.exit()), this.button('Keep Playing', 'menu/resume', 'rw-tut-quiet', () => this.close()));
    this.endActions.hidden = true;

    this.card.append(head, bar, this.title, this.text, this.note, this.well, this.stepActions, this.endActions);
    isolatePointer(this.card);
    if (this.run === null) this.card.hidden = true;
    root.append(this.card);
    this.marks = this.run !== null ? new TutorialMarks(root, root, deps.camera, deps.world) : null;
    this.showStep();
  }

  update(dt: number): void {
    const run = this.run;
    if (run === null || this.mode === 'closed') return;
    if (this.mode === 'step' || this.mode === 'flash') {
      this.acc += dt;
      if (this.acc >= CHECK_PERIOD) {
        this.acc = 0;
        if (run.update() > 0) this.startFlash();
        if (this.mode === 'step') this.refresh();
      }
      if (this.mode === 'flash') {
        this.flash -= dt;
        if (this.flash <= 0) {
          if (run.finished) this.showEnd(true);
          else this.showStep();
        }
      }
    }
    this.marks?.update(dt);
  }

  dispose(): void {
    this.card.remove();
    this.marks?.dispose();
  }

  // ---- States ----

  /** Show the current step's title and text. */
  private showStep(): void {
    const run = this.run;
    if (run === null) return;
    const s = run.current;
    if (s === null) {
      if (run.finished) this.showEnd(true);
      return;
    }
    this.mode = 'step';
    this.well.hidden = true;
    this.title.hidden = false;
    this.text.hidden = false;
    this.nextBtn.hidden = s.next !== true;
    const i = run.stepIndex;
    const n = run.steps.length;
    if (i !== this.shown) {
      this.shown = i;
      setText(this.count, `Step ${i + 1} of ${n}`);
      this.fill.style.width = `${Math.round((i / n) * 100)}%`;
      setText(this.title, s.title);
      // The card slides in again for each new step.
      this.card.classList.remove('rw-tut-in');
      void this.card.offsetWidth;
      this.card.classList.add('rw-tut-in');
    }
    setText(this.text, run.text());
    this.refresh();
  }

  /** The live note and the pointer of the current step. */
  private refresh(): void {
    const run = this.run;
    const s = run?.current ?? null;
    const note = run !== null ? run.note() : null;
    if (note !== null) setText(this.note, note);
    this.note.hidden = note === null;
    const hl = this.hl;
    hl.kind = 'none';
    if (run !== null && s !== null && s.highlight !== undefined) s.highlight(run.ctx, hl);
    this.marks?.set(hl);
  }

  private startFlash(): void {
    this.mode = 'flash';
    this.flash = FLASH_TIME;
    this.note.hidden = true;
    this.title.hidden = true;
    this.text.hidden = true;
    this.nextBtn.hidden = true;
    this.well.hidden = false;
    const run = this.run;
    if (run !== null) this.fill.style.width = `${Math.round((run.stepIndex / run.steps.length) * 100)}%`;
    this.hl.kind = 'none';
    this.marks?.set(this.hl);
  }

  /** The finish card: done (`complete`) or skipped. */
  private showEnd(complete: boolean): void {
    const run = this.run;
    this.mode = 'end';
    this.well.hidden = true;
    this.note.hidden = true;
    this.title.hidden = false;
    this.text.hidden = false;
    this.stepActions.hidden = true;
    this.endActions.hidden = false;
    setText(this.count, complete ? 'Complete' : 'Skipped');
    if (complete) this.fill.style.width = '100%';
    setText(this.title, complete ? 'Lesson complete' : 'Tutorial skipped');
    setText(this.text, complete && run !== null ? run.script.finish : 'You can keep playing on this map, or go back to the menu.');
    this.card.classList.toggle('rw-tut-end', complete);
    this.hl.kind = 'none';
    this.marks?.set(this.hl);
    if (complete && run !== null) markFinished(run.id);
  }

  private close(): void {
    this.mode = 'closed';
    this.card.hidden = true;
    this.hl.kind = 'none';
    this.marks?.set(this.hl);
    this.marks?.update(0);
  }

  // ---- Buttons ----

  private next(): void {
    const run = this.run;
    if (run === null || this.mode !== 'step') return;
    run.next();
    // Steps right after may already be done: check them now, without the "Well done" pause.
    run.update();
    this.acc = 0;
    if (run.finished) this.showEnd(true);
    else this.showStep();
  }

  private skip(): void {
    const run = this.run;
    if (run === null || this.mode === 'end' || this.mode === 'closed') return;
    // Skip pressed during the last "Well done": the lesson is already complete.
    if (run.finished) {
      this.showEnd(true);
      return;
    }
    run.skip();
    this.showEnd(false);
  }

  /** Back to Menu: the game's exit (the shell's own when the game did not pass one). */
  private exit(): void {
    if (this.deps.onExit !== undefined) {
      this.deps.onExit();
      return;
    }
    // The shell keeps the match being played on window.game; leave through its exit hook.
    const game = (globalThis as { game?: { world?: unknown; onExit?: ((how: 'menu') => void) | null } | null }).game;
    if (game !== undefined && game !== null && game.world === this.deps.world) game.onExit?.('menu');
  }

  private button(label: string, art: string, extra: string, onClick: () => void): HTMLButtonElement {
    const b = menuAction(label, art, onClick, 'rw-tut-btn ' + extra);
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    return b;
  }
}
