// The card of a nation's own start (data/starts.ts), shown once when a skirmish begins.

import { RESOURCES } from '../data/resources';
import { STARTS } from '../data/starts';
import type { World } from '../sim/World';
import { spec, withIcon, type NoteSpec } from './noteCore';

/** Long enough to read while the player looks round the town. */
const START_LIFE = 25;

export function startNote(world: World, player: number): NoteSpec {
  const start = STARTS[world.players[player]!.nation];
  const ps = world.player(player);
  // A click goes to the gift: the Free City with the embassy, else the own town.
  const hall = world.cities.find((c) => c.freeCity?.embassies.includes(player)) ?? world.getCity(ps.capital);
  const second = RESOURCES.filter((r) => start.second[r]).map((r) => `${start.second[r]} ${r}`).join(' and ');
  const text = ps.legacy?.secondStart ? `There is no place for it on this map. You have ${second} more instead.` : start.text;
  return withIcon(spec('toast', 'start', 'good', `${start.name}. ${text}`, -1, hall?.x ?? NaN, hall?.z ?? NaN, START_LIFE), start.icon);
}
