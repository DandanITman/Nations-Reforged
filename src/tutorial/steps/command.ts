// Tutorial 1, Command (docs/TECH.md section 29): the camera, selecting, moving, a line drawn by
// a right drag, an attack on a band of neutral raiders, and the stances.

import type { Squad } from '../../sim/types';
import type { Spot } from '../places';
import { allBeaten, aliveIn, anyOwn, centreOf, hasOwn, isEnemy, selectedOwn } from '../query';
import { pointMap, pointUi, type Highlight, type StepCtx, type StepDef } from '../step';
import { RING_SQUADS, troopsRing, type TutorialScript } from './common';

/** The camera counts as moved after this many meters (m). */
export const CAMERA_MOVE = 20;

const at: Spot = { x: 0, z: 0 };
const NONE: readonly number[] = [];

/** Meters the camera target moved since the step started. */
const cameraMoved = (c: StepCtx): number => Math.hypot(c.view.target.x - c.mem.x0, c.view.target.z - c.mem.z0);

const enemies = (c: StepCtx): readonly number[] => c.setup?.enemies ?? NONE;

// Squad tests (made once).
const movedNow = (sq: Squad, c: StepCtx): boolean => sq.manualAt >= c.mem.t0 && sq.order.kind === 'move';
const lineNow = (sq: Squad, c: StepCtx): boolean => movedNow(sq, c) && sq.order.kind === 'move' && sq.order.frontage !== null;
const fighting = (sq: Squad, c: StepCtx): boolean => sq.target >= 0 && isEnemy(c, sq.target);
const stanceSet = (sq: Squad): boolean => sq.stance !== 'aggressive';

/** The raiders (or what is left of them) on the map, else their camp. */
function raidersRing(c: StepCtx, out: Highlight): void {
  if (centreOf(c, enemies(c), at)) pointMap(out, at.x, at.z, RING_SQUADS);
  else if (c.setup !== null) pointMap(out, c.setup.enemyX, c.setup.enemyZ, RING_SQUADS);
}

const STEPS: readonly StepDef[] = [
  {
    title: 'Welcome, commander',
    text: 'This lesson shows you how to lead your troops. Read each card, then do what it says. Press Next to start.',
    next: true,
  },
  {
    title: 'Move the camera',
    text: 'Press W, A, S and D or the arrow keys to move the camera. You can also push the mouse to the edge of the screen. Q and E turn the view. The mouse wheel zooms.',
    ui: true,
    done: (c) => cameraMoved(c) >= CAMERA_MOVE,
  },
  {
    title: 'Select a squad',
    text: 'Left click one of your soldiers to select his squad. To select more squads, drag a box around them.',
    ui: true,
    done: (c) => selectedOwn(c, 'military'),
    highlight: troopsRing,
  },
  {
    title: 'Move',
    text: 'Right click the ground. The selected squads run there and keep their formation.',
    command: (c, cmd) => cmd.kind === 'move' && hasOwn(c, cmd.squadIds),
    done: (c) => anyOwn(c, movedNow),
  },
  {
    title: 'Form a line',
    text: 'Select some squads. Then hold the right mouse button and drag along the ground. The squads form a line along it and face away from you.',
    command: (c, cmd) => cmd.kind === 'move' && cmd.frontage !== null && hasOwn(c, cmd.squadIds),
    done: (c) => anyOwn(c, lineNow),
  },
  {
    title: 'Attack',
    text: 'Raiders camp near your town (the ring). Select your squads and right click a raider to attack.',
    command: (c, cmd) => cmd.kind === 'attack' && isEnemy(c, cmd.target) && hasOwn(c, cmd.squadIds),
    done: (c) => allBeaten(c, enemies(c)) || anyOwn(c, fighting),
    highlight: raidersRing,
  },
  {
    title: 'Beat the raiders',
    text: 'Keep your squads together. Spears and swords fight in front. Archers shoot best from behind them. Beat every raider squad.',
    done: (c) => allBeaten(c, enemies(c)),
    note: (c) => {
      const left = aliveIn(c, enemies(c));
      return left > 0 ? `Raiders left: ${left}` : null;
    },
    highlight: raidersRing,
  },
  {
    title: 'Set a stance',
    text: 'Select a squad and pick a stance in its panel, or press V. Stand Ground holds the place. Defensive fights back, then returns. Skirmish keeps archers away from melee.',
    command: (c, cmd) => cmd.kind === 'setStance' && hasOwn(c, cmd.squadIds),
    done: (c) => anyOwn(c, stanceSet),
    highlight: (c, out) => {
      if (selectedOwn(c, 'military')) pointUi(out, '.rw-stance');
      else troopsRing(c, out);
    },
  },
];

export const COMMAND: TutorialScript = {
  steps: STEPS,
  finish: 'You can move, form lines and fight. Next, try Build to grow your city.',
};
