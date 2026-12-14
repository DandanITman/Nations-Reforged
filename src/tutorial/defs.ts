// The 4 tutorials (docs/TECH.md section 29, GDD 17): what the menu lists and the small match each one
// plays on. Plain data, no DOM.

import type { MapKind, StartResources } from '../data/maps';

export interface TutorialDef {
  id: string;
  name: string;
  /** One line for the tutorial menu. */
  help: string;
  /** Rough length in minutes, for the menu. */
  minutes: number;
}

/** The match a tutorial plays on: a small map of a fitting kind, its seed, start age and resources. */
export interface TutorialMatch {
  map: MapKind;
  seed: number;
  startAge: number;
  resources: StartResources;
}

/** Tutorial ids, in menu order. */
export type TutorialId = 'command' | 'build' | 'conquer' | 'defend';

export interface TutorialSpec extends TutorialDef {
  id: TutorialId;
  match: TutorialMatch;
}

export const TUTORIAL_SPECS: readonly TutorialSpec[] = [
  {
    id: 'command',
    name: 'Command',
    help: 'Move the camera, select and move squads, form a line, fight raiders and set a stance.',
    minutes: 5,
    match: { map: 'goldenBasin', seed: 2101, startAge: 1, resources: 'normal' },
  },
  {
    id: 'build',
    name: 'Build',
    help: 'Citizens, farms, a woodcutter and a mine, training on repeat, the Library, the next age at the Town Hall and the governor.',
    minutes: 8,
    match: { map: 'nileValley', seed: 2202, startAge: 1, resources: 'high' },
  },
  {
    id: 'conquer',
    name: 'Conquer',
    help: 'Make an army with a general and siege engines, then conquer a small walled town.',
    minutes: 8,
    match: { map: 'twinRivers', seed: 2303, startAge: 2, resources: 'high' },
  },
  {
    id: 'defend',
    name: 'Defend',
    help: 'Fortify your city, set a gate trap, ring the town bell and hold off a raid.',
    minutes: 8,
    match: { map: 'mountainPasses', seed: 2404, startAge: 3, resources: 'high' },
  },
];

/** The spec of tutorial `id`, or undefined. */
export function tutorialSpec(id: string): TutorialSpec | undefined {
  for (const s of TUTORIAL_SPECS) if (s.id === id) return s;
  return undefined;
}
