// Optional victories (docs/TECH.md section 26.4, GDD 13.2), both lobby options. Relic victory: when
// one player (or team) holds every relic, each housed in a standing temple outside any capital, a
// RELIC_HOLD countdown starts for everyone; losing any relic stops it (it starts over the next time).
// Wonder victory: a finished Great Wonder of its owner's own nation starts a WONDER_COUNTDOWN
// countdown; capturing its city or razing it stops it. A countdown that runs out wins the match for
// its player's side (World.outcome through capture's declareWinner).

import { RELIC_HOLD } from '../../data/relics';
import { getWonder, WONDER_COUNTDOWN } from '../../data/wonders';
import { declareWinner } from '../capture/flip';
import { teamOf } from '../cities/sides';
import { nationOf } from '../economy/players';
import type { Building, VictoryCountdown } from '../types';
import type { World } from '../World';
import type { ObjState } from './state';

/** Push `countdown` (on or off) for everyone. */
function announce(world: World, c: VictoryCountdown, on: boolean): void {
  world.events.push({ kind: 'countdown', countdown: c.kind, player: c.player, endsAt: c.endsAt, on }, world.tick);
}

/** Remove countdown `i`, telling everyone it stopped. */
function stop(world: World, i: number): void {
  const c = world.countdowns[i]!;
  world.countdowns.splice(i, 1);
  announce(world, c, false);
}

function start(world: World, kind: VictoryCountdown['kind'], player: number, building: number, length: number): void {
  const c: VictoryCountdown = { kind, player, endsAt: world.time + length, building };
  world.countdowns.push(c);
  announce(world, c, true);
}

/**
 * The player whose side holds every relic, housed outside capitals (the one holding most of them),
 * or -1 when no side does (a defeated holder holds nothing).
 */
function relicHolder(world: World, st: ObjState): number {
  const relics = world.relics;
  if (relics.length === 0) return -1;
  let side = 0;
  let first = -1;
  for (let i = 0; i < relics.length; i++) {
    const r = relics[i]!;
    if (r.temple < 0 || r.owner < 0 || r.owner === st.neutral || world.playerStates[r.owner]?.defeated !== false) return -1;
    const b = world.getBuilding(r.temple);
    if (b === undefined || b.state !== 'done' || b.owner !== r.owner) return -1;
    const city = world.getCity(b.city);
    if (city !== undefined && city.capital) return -1;
    const t = teamOf(world, r.owner);
    if (first === -1) {
      first = r.owner;
      side = t;
    } else if (t !== side) return -1;
  }
  // The side's player with the most relics (the lowest id on a tie).
  let best = first;
  let most = 0;
  for (const p of world.players) {
    if (teamOf(world, p.id) !== side) continue;
    let n = 0;
    for (const r of relics) if (r.owner === p.id) n++;
    if (n > most) {
      most = n;
      best = p.id;
    }
  }
  return best;
}

/** True while a Great Wonder still counts for `player`: standing, finished, theirs, in a city they hold, and they are still in. */
function wonderStands(world: World, b: Building | undefined, player: number): boolean {
  if (b === undefined || b.type !== 'wonder' || b.state !== 'done' || b.owner !== player || b.variant === null) return false;
  if (world.playerStates[player]?.defeated !== false) return false;
  const def = getWonder(b.variant);
  if (def === undefined || def.bonus !== 'great' || def.nation !== nationOf(world, player)) return false;
  const city = world.getCity(b.city);
  return city === undefined || (city.owner === player && !city.ruined);
}

/** Once a second: start and stop the countdowns by the rules. */
export function checkCountdowns(world: World, st: ObjState): void {
  if (world.outcome !== null) return;
  const list = world.countdowns;
  // Relics.
  const holder = world.rules.relicVictory ? relicHolder(world, st) : -1;
  let relicOn = false;
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]!;
    if (c.kind !== 'relic') continue;
    if (holder >= 0 && teamOf(world, holder) === teamOf(world, c.player) && !relicOn) relicOn = true;
    else stop(world, i);
  }
  if (holder >= 0 && !relicOn) start(world, 'relic', holder, -1, RELIC_HOLD);
  // Wonders.
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i]!;
    if (c.kind !== 'wonder') continue;
    if (!world.rules.wonderVictory || !wonderStands(world, world.getBuilding(c.building), c.player)) stop(world, i);
  }
  if (!world.rules.wonderVictory) return;
  for (const b of world.buildings) {
    if (b.type !== 'wonder' || !wonderStands(world, b, b.owner)) continue;
    if (list.some((c) => c.kind === 'wonder' && c.building === b.id)) continue;
    start(world, 'wonder', b.owner, b.id, WONDER_COUNTDOWN);
  }
}

/** Every tick: a countdown that ran out wins the match for its side. */
export function stepCountdowns(world: World): void {
  if (world.outcome !== null) return;
  const list = world.countdowns;
  for (let i = 0; i < list.length; i++) {
    const c = list[i]!;
    // A player knocked out since the last check wins nothing (checkCountdowns stops it within a second).
    if (world.time + 1e-9 < c.endsAt || world.playerStates[c.player]?.defeated !== false) continue;
    declareWinner(world, c.player);
    return;
  }
}
