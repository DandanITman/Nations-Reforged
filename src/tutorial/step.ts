// A tutorial step (docs/TECH.md section 29): instruction text, an optional highlight, and the condition
// that completes it, read from the world (state and the command record), the selection, the camera or
// sim events. Never a timer alone. Plain data and functions, no DOM.

import type { Selection } from '../input/Selection';
import type { Command, SimEvent } from '../sim/types';
import type { World } from '../sim/World';
import type { TutorialSetup } from './setup';

/** What a step needs of the camera: the ground point it looks at. */
export interface TutorialView {
  readonly target: { readonly x: number; readonly z: number };
}

/** Per-step scratch, reset when the step starts. */
export interface StepMem {
  /** Sim time and camera target when the step started. */
  t0: number;
  x0: number;
  z0: number;
  /** Sim time a step script last acted. */
  acted: number;
}

export interface StepCtx {
  readonly world: World;
  readonly selection: Selection;
  /** The human player. */
  readonly player: number;
  readonly view: TutorialView;
  /** What the tutorial's setup made, or null when the match has no setup. */
  readonly setup: TutorialSetup | null;
  /** Issue a scripted order (dropped while a save replays). */
  readonly issue: (cmd: Command) => void;
  readonly mem: StepMem;
}

/** Where the HUD points: a UI element (CSS selector and text it contains) or a spot on the map. */
export interface Highlight {
  kind: 'none' | 'ui' | 'map';
  selector: string;
  /** Text the element must contain ('' for any). */
  text: string;
  /** Map spot and ring radius (m). */
  x: number;
  z: number;
  r: number;
}

export interface StepDef {
  /** Short title over the text. */
  title: string;
  /** The instruction; a function when it names something of the match (a unit, a place). */
  text: string | ((c: StepCtx) => string);
  /** Read-only: the Next button completes it. */
  next?: true;
  /** Completed by UI state only (camera, selection, open panels): a resumed save counts it as done. */
  ui?: true;
  /** Runs when the step starts (scripted orders). */
  enter?(c: StepCtx): void;
  /** Runs about once a sim second while the step is current (scripted enemies). */
  tick?(c: StepCtx): void;
  /** Runs when the step completes. */
  exit?(c: StepCtx): void;
  /** True when an applied command (from the world's record) completes the step. */
  command?(c: StepCtx, cmd: Command): boolean;
  /** True when a sim event completes the step. */
  event?(c: StepCtx, e: SimEvent): boolean;
  /** True when the world, the selection or the camera says the step is done. */
  done?(c: StepCtx): boolean;
  /** Live progress line under the text, or null for none. */
  note?(c: StepCtx): string | null;
  /** Point at what the step needs (leave `out.kind` 'none' for nothing). */
  highlight?(c: StepCtx, out: Highlight): void;
}

export function newHighlight(): Highlight {
  return { kind: 'none', selector: '', text: '', x: 0, z: 0, r: 0 };
}

/** Point at a UI element: the first visible match of `selector` whose text contains `text`. */
export function pointUi(out: Highlight, selector: string, text = ''): void {
  out.kind = 'ui';
  out.selector = selector;
  out.text = text;
}

/** Point at a map spot with a ring of radius `r` (m). */
export function pointMap(out: Highlight, x: number, z: number, r: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  out.kind = 'map';
  out.x = x;
  out.z = z;
  out.r = r;
}
