// Tutorial 2, Build (docs/TECH.md section 29): citizens, a farm by Auto Farms, a woodcutter camp, a mine,
// citizens trained on repeat, a Library, the next age (at the Town Hall since play-test round 10), and the
// Economy Governor.

import { nationOf } from '../../sim/economy/players';
import { AGE_RESEARCH, researchPlanned } from '../../sim/economy/research';
import { citizenName, countOwn, roleCentre, selectedOwn } from '../query';
import { pointMap, pointUi, type StepCtx, type StepDef } from '../step';
import { buildFlow, hallFlow, RING_SQUADS, type TutorialScript } from './common';
import type { Spot } from '../places';

const at: Spot = { x: 0, z: 0 };

/** True when one of the human's Town Halls trains on repeat. */
function repeating(c: StepCtx): boolean {
  for (const b of c.world.buildings) {
    if (b.owner === c.player && b.type === 'town_hall' && b.state === 'done' && b.repeat !== null) return true;
  }
  return false;
}

/** True when the human reached the next age, or one of their buildings (a Town Hall) researches or queues it. */
function ageStarted(c: StepCtx): boolean {
  return c.world.player(c.player).age > c.world.rules.startAge || researchPlanned(c.world, c.player, AGE_RESEARCH);
}

const STEPS: readonly StepDef[] = [
  {
    title: 'Grow your city',
    text: 'A city lives on food, timber, stone, metal and wealth. Citizens gather them. This lesson shows you how to put them to work. Press Next to start.',
    next: true,
  },
  {
    title: 'Select citizens',
    text: 'Left click a citizen near your Town Hall, or drag a box around several. Press the period key (.) to jump to an idle citizen.',
    ui: true,
    done: (c) => selectedOwn(c, 'citizen'),
    highlight: (c, out) => {
      if (roleCentre(c, 'citizen', at)) pointMap(out, at.x, at.z, RING_SQUADS);
    },
  },
  {
    title: 'Farms',
    text: 'Click your Town Hall. In its panel, click Auto Farms (the field icon). A farm goes on the best free field, and idle citizens go to work there.',
    done: (c) => countOwn(c, 'farm') > 0,
    highlight: (c, out) => hallFlow(c, out, '.rw-farmbtn', 'Auto Farms'),
  },
  {
    title: 'Timber',
    text: 'Select citizens and click Build (or press B). Pick Woodcutter Camp, then click the ground next to the forest (the ring). The citizens build it, then cut wood there.',
    done: (c) => countOwn(c, 'woodcutter') > 0,
    highlight: (c, out) => buildFlow(c, out, 'woodcutter', 'Woodcutter Camp', c.setup?.woodX ?? Number.NaN, c.setup?.woodZ ?? Number.NaN),
  },
  {
    title: 'Stone and metal',
    text: 'Build a Mine the same way. It goes on the grey stone or the rusty metal rocks (the ring).',
    done: (c) => countOwn(c, 'mine') > 0,
    highlight: (c, out) => buildFlow(c, out, 'mine', 'Mine', c.setup?.mineX ?? Number.NaN, c.setup?.mineZ ?? Number.NaN),
  },
  {
    title: 'More citizens',
    text: (c) =>
      `Click your Town Hall. Right click the ${citizenName(nationOf(c.world, c.player))} button (your citizens): the Town Hall now trains them on repeat while you can pay for them.`,
    done: repeating,
    highlight: (c, out) => hallFlow(c, out, '.rw-tbtn', citizenName(nationOf(c.world, c.player))),
  },
  {
    title: 'A Library',
    text: 'Select citizens and build a Library near your Town Hall. Research comes from the Library.',
    done: (c) => countOwn(c, 'library') > 0,
    highlight: (c, out) => buildFlow(c, out, 'library', 'Library', Number.NaN, Number.NaN),
  },
  {
    title: 'The next age',
    text: 'You need 250 food and 100 wealth. Build a Market and sell spare stone or metal to earn wealth. Then select the Town Hall and click Advance to the next age.',
    done: ageStarted,
    highlight: (c, out) => hallFlow(c, out, '.rw-agebtn'),
  },
  {
    title: 'The Economy Governor',
    text: 'Click the governor button at the right of the top bar. Choose a focus or drag a slider to split your gatherers between resources. Direct orders take priority.',
    ui: true,
    done: (c) => c.selection.ui.governor,
    highlight: (_c, out) => pointUi(out, '.rw-gov-btn'),
  },
];

export const BUILD: TutorialScript = {
  steps: STEPS,
  finish: 'Your city is growing. Keep building farms, camps and mines as it levels up. Next, try Conquer.',
};
