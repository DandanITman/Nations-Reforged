// The step lists of the 4 tutorials (docs/TECH.md section 29), by tutorial id.

import { BUILD } from './build';
import type { TutorialScript } from './common';
import { COMMAND } from './command';
import { CONQUER } from './conquer';
import { DEFEND } from './defend';

export type { TutorialScript } from './common';

const SCRIPTS: Record<string, TutorialScript> = {
  command: COMMAND,
  build: BUILD,
  conquer: CONQUER,
  defend: DEFEND,
};

/** The steps of tutorial `id`, or undefined. */
export function scriptOf(id: string): TutorialScript | undefined {
  return Object.prototype.hasOwnProperty.call(SCRIPTS, id) ? SCRIPTS[id] : undefined;
}
