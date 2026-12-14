// Tutorial (docs/TECH.md section 29): 4 short guided skirmishes. A tutorial is a small scripted match (its
// GameOptions and setup) plus a list of steps, each with instruction text, an optional highlight and a
// condition that completes it. The parts live beside this file: defs (the lessons), options (their
// matches), setup (scripted units, the walled town, the raid), steps (the step lists), run (the step
// runner), hud and marks (the card and its pointers), menu (the lesson list) and progress.

import { TUTORIAL_SPECS, type TutorialDef } from './defs';

export type { TutorialDef, TutorialId } from './defs';
export { tutorialSpec } from './defs';
export { TutorialHud, type TutorialHudDeps } from './hud';
export { tutorialOptions } from './options';
export { finishedTutorials } from './progress';
export { TutorialRun, type TutorialRunDeps } from './run';
export { setupTutorial, tutorialSetupOf, type TutorialSetup } from './setup';

/** The lessons, in menu order. */
export const TUTORIALS: readonly TutorialDef[] = TUTORIAL_SPECS.map((s) => ({ id: s.id, name: s.name, help: s.help, minutes: s.minutes }));
