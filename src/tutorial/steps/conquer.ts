// Tutorial 3, Conquer (docs/TECH.md section 29): an army with the general, the siege engines in it,
// Conquer City on the small walled neutral town, the breach and the capture.

import type { Army, City } from '../../sim/types';
import { hostile } from '../../sim/cities/sides';
import type { Spot } from '../places';
import { capitalOf, centreOf, isMilitary, ownArmy, percent, selectedArmy, selectedOwn } from '../query';
import { pointMap, pointUi, type Highlight, type StepCtx, type StepDef } from '../step';
import { RING_SQUADS, troopsRing, type TutorialScript } from './common';

/** Ring around the town (m). */
const RING_TOWN = 40;

const at: Spot = { x: 0, z: 0 };

/** The town to take: the setup's, else the nearest hostile city to the capital. */
function town(c: StepCtx): City | undefined {
  const s = c.setup;
  if (s !== null && s.town >= 0) return c.world.getCity(s.town);
  const home = capitalOf(c);
  if (home === undefined) return undefined;
  let best: City | undefined;
  let bestD = Infinity;
  for (const city of c.world.cities) {
    if (city.ruined || !hostile(c.world, c.player, city.owner)) continue;
    const d = (city.x - home.x) ** 2 + (city.z - home.z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = city;
    }
  }
  return best;
}

/** The army's general squad stands, or the army holds the setup's general. */
const hasGeneral = (a: Army, c: StepCtx): boolean =>
  a.general >= 0 || (c.setup !== null && c.setup.general >= 0 && a.squads.includes(c.setup.general));

/** True when a squad of the army is a living siege engine. */
function hasSiege(a: Army, c: StepCtx): boolean {
  for (const id of a.squads) {
    const sq = c.world.getSquad(id);
    if (sq !== undefined && isMilitary(sq) && sq.type.line === 'siege') return true;
  }
  return false;
}

const armed = (a: Army, c: StepCtx): boolean => hasGeneral(a, c) && hasSiege(a, c);

/** The names of the setup's siege engines ("Battering Ram and Ōyumi"). */
function engineNames(c: StepCtx): string {
  const names: string[] = [];
  for (const id of c.setup?.siege ?? []) {
    const name = c.world.getSquad(id)?.type.name;
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names.length > 0 ? names.join(' and ') : 'Siege engines';
}

/** The army ordered to conquer the town (any hostile city when the setup has none). */
function conquering(a: Army, c: StepCtx): boolean {
  if (a.order.kind !== 'conquer') return false;
  const t = town(c);
  return t === undefined || a.order.city === t.id;
}

/** True when a wall piece of the town lies razed, the town has no walls, or it changed hands. */
function breached(c: StepCtx): boolean {
  const t = town(c);
  if (t === undefined || t.owner === c.player) return true;
  let pieces = 0;
  for (const b of c.world.buildings) {
    if (b.city !== t.id || b.fort === null) continue;
    pieces++;
    if (b.state === 'razed') return true;
  }
  return pieces === 0;
}

function townRing(c: StepCtx, out: Highlight): void {
  const t = town(c);
  if (t !== undefined) pointMap(out, t.x, t.z, RING_TOWN);
}

/** The army's label as a progress line ("Army: Breaking wall"). */
function armyNote(c: StepCtx): string | null {
  const a = ownArmy(c, conquering);
  if (a === undefined) return ownArmy(c, armed) !== undefined ? 'Give the army the Conquer City order again.' : null;
  return a.label !== '' ? `${a.name}: ${a.label}` : null;
}

const STEPS: readonly StepDef[] = [
  {
    title: 'Take a town',
    text: 'A small walled town stands near your city (the ring). Your army waits in front of your Town Hall: soldiers, a general on horseback and siege engines. Press Next to start.',
    next: true,
    highlight: townRing,
  },
  {
    title: 'Make an army',
    text: 'Press Ctrl + A to select all your soldiers. Then click Make Army (the plus) at the bottom of the screen. Smart orders such as Conquer City need a general in the army.',
    done: (c) => ownArmy(c, hasGeneral) !== undefined,
    highlight: (c, out) => {
      if (selectedOwn(c, 'military')) pointUi(out, '.rw-armies-btn', 'Make Army');
      else troopsRing(c, out);
    },
  },
  {
    title: 'Bring the siege engines',
    text: (c) =>
      `Your siege engines (${engineNames(c)}) break walls and gates, so they must march with the army. If they are not in it, select them, open Armies at the bottom left and right-click the army name.`,
    done: (c) => ownArmy(c, armed) !== undefined,
    highlight: (c, out) => {
      const s = c.setup;
      if (selectedOwn(c, 'military') && selectedArmy(c) === undefined) pointUi(out, c.selection.ui.armyRoster ? '.rw-achip:not(.rw-reserves)' : '.rw-roster-btn');
      else if (s !== null && centreOf(c, s.siege, at)) pointMap(out, at.x, at.z, RING_SQUADS);
    },
  },
  {
    title: 'Conquer City',
    text: 'Open Armies at the bottom left and select your army by name. Click Conquer City (the tower with a flag), then click the town. Tip: the Bold doctrine storms as soon as the wall is open.',
    command: (c, cmd) => {
      if (cmd.kind !== 'armyOrder' || cmd.player !== c.player || cmd.order.kind !== 'conquer') return false;
      const t = town(c);
      return t === undefined || cmd.order.city === t.id;
    },
    done: (c) => ownArmy(c, conquering) !== undefined,
    highlight: (c, out) => {
      const tool = c.selection.ui.tool;
      if (tool !== null && tool.kind === 'army' && tool.order === 'conquer') townRing(c, out);
      else if (!c.selection.ui.armyRoster) pointUi(out, '.rw-roster-btn');
      else if (selectedArmy(c) !== undefined) pointUi(out, '.rw-obtn', 'Conquer City');
      else pointUi(out, '.rw-achip:not(.rw-reserves)');
    },
  },
  {
    title: 'The breach',
    text: 'The general leads the attack. He scouts the town, keeps the army out of arrow range and sends the siege engines at the walls. Press + to speed up the game.',
    event: (c, e) => {
      if (e.kind !== 'buildingRazed') return false;
      const b = c.world.getBuilding(e.building);
      const t = town(c);
      return b !== undefined && t !== undefined && b.city === t.id && b.fort !== null;
    },
    done: breached,
    note: armyNote,
    highlight: townRing,
  },
  {
    title: 'Capture',
    text: 'The wall is open. Your infantry kill the defenders and stand in the town square. The capture bar fills while they hold it.',
    event: (c, e) => e.kind === 'cityCaptured' && e.to === c.player && e.city === (town(c)?.id ?? -1),
    done: (c) => town(c)?.owner === c.player,
    note: (c) => {
      const t = town(c);
      if (t !== undefined && t.capturer === c.player && t.capture > 0) return `Capture: ${percent(t.capture)}`;
      return armyNote(c);
    },
    highlight: townRing,
  },
];

export const CONQUER: TutorialScript = {
  steps: STEPS,
  finish: 'The town is yours. A captured town is unruly for a while and cannot be taken back at once. Next, try Defend.',
};
