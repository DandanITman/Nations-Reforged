// What a full capture bar does (docs/TECH.md section 23.2, GDD 7.3, 7.4 and 13.1): a city changes
// hands with unrest and a capture shield, its walls razed and its traps gone; a capital is captured the
// same way (play-test round 12: no longer destroyed), stops being a capital and its owner is defeated;
// the loser of an ordinary city may get patriots; the last side standing wins.

import { CAPTURE, PATRIOT_SQUADS } from '../../data/forts';
import { unitForAge } from '../../data/roster';
import { getUnitType } from '../../data/units';
import { cityRadiusOf } from '../cities';
import { hostile, teamOf } from '../cities/sides';
import { captureHerd } from '../nations/easternRules';
import { updateCityLevel } from '../economy/growth';
import { markRoutesDirty, transferBuilding } from '../economy/ownership';
import { nationOf, rebuildTerritory, refreshPlayer, spawnFor } from '../economy/players';
import { doorOf, nearestFor } from '../economy/work';
import { isPiece, razeBuilding } from '../structures';
import type { City } from '../types';
import type { World } from '../World';
import { clearHall } from './hall';
import { setWaterCut } from './water';

const spot = { x: 0, z: 0 };
const door = { x: 0, z: 0 };

/** Remove `owner`'s traps inside a city: within its territory radius, or hosted on one of its pieces. */
function removeCityTraps(world: World, city: City, owner: number, radius: number): void {
  const traps = world.traps;
  const r2 = radius * radius;
  for (let i = traps.length - 1; i >= 0; i--) {
    const t = traps[i]!;
    if (t.owner !== owner) continue;
    const inside = (t.x - city.x) ** 2 + (t.z - city.z) ** 2 <= r2;
    const host = t.host !== -1 ? world.getBuilding(t.host) : undefined;
    if (inside || (host !== undefined && host.city === city.id)) world.removeTrap(t.id);
  }
}

/**
 * A city falls to `to` (GDD 7.3, 7.4): every building of the city changes owner (workers go home;
 * queues, repeat and research are dropped with no refund), its wall pieces are razed to foundations,
 * the old owner's traps in it are removed, unrest and the capture shield start, territory, population
 * caps, city limits and gather caps are worked out again for both players, `cityCaptured` fires and
 * the loser may get patriots. A `peaceful` flip (a city-state won by a bribe or a quest, TECH 26.2)
 * keeps its walls standing and has no unrest; the shield still starts.
 * Play-test round 12: a capital falls the same way (its Town Hall stays at its broken floor for the new
 * owner to repair). It is a capital no more (the captor keeps its own), `cityCaptured` says it was
 * one, no patriots come, and its old owner is defeated (their other cities and squads stay).
 */
export function flipCity(world: World, city: City, to: number, peaceful = false): void {
  const from = city.owner;
  const capital = city.capital;
  removeCityTraps(world, city, from, cityRadiusOf(city));
  setWaterCut(world, city, false);
  // The city is the new owner's first, so the old workers walk home to another one.
  delete city.charter;
  delete city.prefect;
  delete city.survey;
  delete city.noCurtain;
  delete city.curtain;
  city.owner = to;
  city.capital = false;
  const list = world.buildings;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (b.city !== city.id) continue;
    if (!peaceful && b.type === 'farm' && b.owner === from && hostile(world,from,to)) captureHerd(world,b,to);
    if (!peaceful && isPiece(b) && b.state !== 'razed') razeBuilding(world, b);
    transferBuilding(world, b, to);
  }
  const hall = world.getBuilding(city.townHall);
  if (hall && !peaceful && world.players[to]?.nation === 'mexica') hall.legacy = { conquered: 1 };
  city.capture = 0;
  city.capturer = -1;
  clearHall(world, city);
  if (!peaceful) city.unrestUntil = world.time + CAPTURE.unrest;
  city.shieldUntil = Math.max(city.shieldUntil, world.time + CAPTURE.shield);
  refreshPlayer(world, from);
  refreshPlayer(world, to);
  rebuildTerritory(world);
  updateCityLevel(world, city);
  markRoutesDirty(world);
  world.events.push({ kind: 'cityCaptured', city: city.id, from, to, x: city.x, z: city.z, capital }, world.tick);
  if (capital) defeat(world, from, to);
  else spawnPatriots(world, city, from);
}

/** A player is out (`playerDefeated`); the match ends when one side is left. */
export function defeat(world: World, player: number, by: number): void {
  const ps = world.playerStates[player];
  if (ps === undefined || ps.defeated) return;
  ps.defeated = true;
  world.events.push({ kind: 'playerDefeated', player, by }, world.tick);
  checkVictory(world, by);
}

/**
 * When every undefeated player is on one side (a team, or a lone player without teams), that side
 * wins: `victory` for each of its players and World.outcome (the winner is `by` when it is on the
 * winning side, else its lowest player id).
 */
export function checkVictory(world: World, by: number): void {
  if (world.outcome !== null) return;
  let side = 0;
  let first = -1;
  for (const info of world.players) {
    const ps = world.playerStates[info.id];
    // The neutral side (city-states, raiders) is never a winner or a loser.
    if (ps === undefined || ps.defeated || info.neutral === true) continue;
    const t = teamOf(world, info.id);
    if (first === -1) {
      first = info.id;
      side = t;
    } else if (t !== side) {
      return;
    }
  }
  if (first === -1) return;
  const byPs = world.playerStates[by];
  declareWinner(world, byPs !== undefined && !byPs.defeated && teamOf(world, by) === side ? by : first);
}

/**
 * The match is decided for the side of `winner` (the last side standing, or an optional victory:
 * every relic held, a Great Wonder kept standing, TECH 26.4): World.outcome, and `victory` for each
 * of its undefeated players. Nothing happens once an outcome is set; the neutral side never wins.
 */
export function declareWinner(world: World, winner: number): void {
  if (world.outcome !== null || winner < 0 || world.players[winner]?.neutral === true) return;
  world.outcome = { winner, time: world.time };
  const side = teamOf(world, winner);
  for (const info of world.players) {
    const ps = world.playerStates[info.id];
    if (ps === undefined || ps.defeated || info.neutral === true || teamOf(world, info.id) !== side) continue;
    world.events.push({ kind: 'victory', player: info.id }, world.tick);
  }
}

/**
 * Patriots (GDD 7.4): a player who loses `lost` gets PATRIOT_SQUADS squads of their current spear
 * line at their nearest remaining city, once per city per age (City.patriotAge). Event `patriots`
 * names the city they muster at.
 */
export function spawnPatriots(world: World, lost: City, loser: number): void {
  const ps = world.playerStates[loser];
  if (ps === undefined || ps.defeated || lost.patriotAge === ps.age || world.players[loser]?.neutral === true) return;
  let home: City | undefined;
  let bestD = Infinity;
  for (const c of world.cities) {
    if (c.owner !== loser || c.ruined || c.id === lost.id) continue;
    const d = (c.x - lost.x) ** 2 + (c.z - lost.z) ** 2;
    if (d < bestD) {
      bestD = d;
      home = c;
    }
  }
  if (home === undefined) return;
  const typeId = ps.lineUnit.spear ?? unitForAge(nationOf(world, loser), 'spear', ps.age);
  if (typeId === null) return;
  lost.patriotAge = ps.age;
  const th = world.getBuilding(home.townHall);
  if (th !== undefined) doorOf(world, th, 4, door);
  else if (!nearestFor(world, loser, home.x, home.z, 20, door)) {
    door.x = home.x;
    door.z = home.z;
  }
  // They face the lost city, side by side across the door.
  const facing = Math.atan2(lost.x - door.x, lost.z - door.z);
  const type = getUnitType(typeId);
  const gap = type.files * 1.2 * type.spacing + 3;
  const rx = Math.cos(facing);
  const rz = -Math.sin(facing);
  for (let i = 0; i < PATRIOT_SQUADS; i++) {
    const k = i - (PATRIOT_SQUADS - 1) / 2;
    const x = door.x + rx * k * gap + Math.sin(facing) * 4;
    const z = door.z + rz * k * gap + Math.cos(facing) * 4;
    if (!nearestFor(world, loser, x, z, 20, spot)) continue;
    spawnFor(world, loser, typeId, spot.x, spot.z, facing);
  }
  world.events.push({ kind: 'patriots', city: home.id, owner: loser, x: door.x, z: door.z }, world.tick);
}
