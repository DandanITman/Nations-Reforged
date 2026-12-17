// A single shared league of independent cities appears in matches featuring Persia.
// The marker survives conquest, so the same city can later be liberated.
import { BUILDINGS } from '../../data/buildings';
import type { Cost } from '../../data/resources';
import { flipCity } from '../capture';
import { creditIndex } from '../economy/gather';
import { updateCityLevel } from '../economy/growth';
import { isNeutral, missing, pay } from '../economy/players';
import { econOf, RES_INDEX } from '../economy/state';
import type { MapSite } from '../map/types';
import type { City, Command, Objective } from '../types';
import type { World } from '../World';
import { placeTownBuilding, syncCityState } from './citystate';
import { fitSpot } from './sites';
import { recOf, type ObjState } from './state';
import { refuse } from './util';

type Order = Extract<Command, { kind: 'freeCity' }>;
export type Policy = Order['policy'];
export const TREATIES: Record<Policy, { name: string; help: string; cost: Cost }> = {
  embassy: { name: 'Embassy', help: 'Gain a second share of the specialty with every caravan.', cost: { wealth: 50 } },
  protect: { name: 'Guarantee', help: 'Reserve the protectorate. Gain 50% more wealth on deliveries while the city remains free.', cost: { wealth: 100 } },
  develop: { name: 'Develop', help: 'Expand the local economy. All trade partners earn another 15% per level.', cost: { timber: 75, wealth: 50 } },
  liberate: { name: 'Liberate', help: 'Return this city and its buildings to independence. Become its protector with an embassy.', cost: {} },
};

const SPECIALTIES = ['knowledge','metal','timber','food','stone','wealth'] as const;
const NAMES = ['Bukhara', 'Balkh', 'Merv', 'Kashgar', 'Nisa', 'Khiva', 'Rayy', 'Herat'];

// Seeded max-spacing placement. Never remove the map's ordinary city-states, including
// those in Twin Rivers. A crowded map gets fewer cities, never an occupied start.
export function* freeCitySites(world: World, st: ObjState): Generator<MapSite> {
  const { map } = world;
  const n = { small: 3, normal: 4, large: 6 }[world.rules.size];
  const margin = Math.min(map.width, map.depth) * 0.1;
  const hall = BUILDINGS.town_hall;
  const score = (x: number, z: number) => {
    let min = Infinity;
    for (const c of world.cities) min = Math.min(min, Math.hypot(c.x - x, c.z - z) / (c.capital ? 150 : 117));
    for (const s of map.starts) min = Math.min(min, Math.hypot(s.x - x, s.z - z) / 150);
    for (const s of map.sites) min = Math.min(min, Math.hypot(s.x - x, s.z - z) / 55);
    for (const d of map.deposits) min = Math.min(min, Math.hypot(d.x - x, d.z - z) / 26);
    for (const r of map.rares) min = Math.min(min, Math.hypot(r.x - x, r.z - z) / 33);
    return min;
  };
  for (let i = 0; i < n; i++) {
    const candidates = [];
    for (let j = 0; j < 160; j++) {
      const x = st.rng.range(margin, map.width - margin), z = st.rng.range(margin, map.depth - margin);
      candidates.push({ x, z, score: score(x, z) });
    }
    candidates.sort((a,b) => b.score - a.score);
    let found = false;
    for (const pt of candidates.slice(0, 14)) {
      if (pt.score < 0.9) break;
      const rot = Math.atan2(map.width / 2 - pt.x, map.depth / 2 - pt.z);
      const at = fitSpot(world, st.neutral, 'town_hall', pt.x, pt.z, rot, hall.w, hall.d);
      if (!at || score(at.x, at.z) < 0.88 || Math.min(at.x, at.z, map.width - at.x, map.depth - at.z) < 38) continue;
      found = true;
      yield { kind: 'cityState', ...at, rot, nation: '' };
      break;
    }
    if (!found) break;
  }
}

export function makeFreeCity(world: World, o: Objective, index: number): void {
  const city = world.getCity(o.city)!;
  o.timer = 0; // Independent trading towns have no defense quest.
  city.name = NAMES[index % NAMES.length]!;
  city.freeCity = {
    specialty: SPECIALTIES[index % SPECIALTIES.length]!, level: 1, protector: -1,
    embassies: [], deliveries: 0, nextTax: world.time + 15,
  };
}

export function treatyProblem(world: World, player: number, city: City, policy: Policy): string {
  const league = city.freeCity;
  if (!league || !Object.hasOwn(TREATIES, policy)) return 'No such treaty';
  if (world.players[player]?.nation !== 'persians' || world.playerStates[player]?.defeated !== false) return 'Requires Persia';
  if (city.ruined || city.capturer >= 0 || world.getBuilding(city.townHall)?.state !== 'done') return 'Requires a secure city';
  if (policy === 'liberate') return city.owner === player ? '' : 'Only your cities can be liberated';
  if (!isNeutral(world, city.owner)) return 'The city has fallen';
  if (policy === 'embassy' && league.embassies.includes(player)) return 'Embassy established';
  if (policy === 'develop' && league.level >= 3) return 'Fully developed';
  if (policy === 'protect') {
    if (!league.embassies.includes(player)) return 'First establish an embassy';
    if (league.protector >= 0) return league.protector === player ? 'Already protected' : 'Another power guarantees this city';
  }
  const short = missing(world.player(player), TREATIES[policy].cost);
  return short ? 'Not enough ' + short : '';
}

function develop(world: World, st: ObjState, city: City): void {
  const league = city.freeCity!;
  if (league.level >= 3 || city.ruined || city.owner !== st.neutral) return;
  league.level++;
  const hall = world.getBuilding(city.townHall);
  if (!hall) return;
  for (const type of ['market', 'library', 'house', 'farm'] as const) {
    if (placeTownBuilding(world, st, city, hall, type)) break;
  }
  updateCityLevel(world, city);
}

export function freeCityOrder(world: World, st: ObjState, cmd: Order): void {
  const o = world.getObjective(cmd.objective);
  const city = o?.kind === 'cityState' ? world.getCity(o.city) : undefined;
  if (!city?.freeCity || !o) return refuse(world, cmd.player, 'Requires a Free City');
  const reason = treatyProblem(world, cmd.player, city, cmd.policy);
  if (reason) return refuse(world, cmd.player, reason);
  pay(world.player(cmd.player), TREATIES[cmd.policy].cost);
  const f = city.freeCity;
  switch (cmd.policy) {
    case 'liberate':
      flipCity(world, city, st.neutral, true);
      syncCityState(world, st, recOf(world, st, o));
      f.embassies = [cmd.player];
      f.protector = cmd.player;
      break;
    case 'embassy': f.embassies.push(cmd.player); break;
    case 'protect': f.protector = cmd.player; break;
    case 'develop': develop(world, st, city); break;
  }
}

export function stepFreeCities(world: World, st: ObjState): void {
  for (const city of world.cities) {
    const f = city.freeCity;
    if (!f) continue;
    if (f.protector >= 0 && world.playerStates[f.protector]?.defeated) f.protector = -1;
    if (world.time < f.nextTax) continue;
    f.nextTax += 15;
    if (city.ruined || city.capturer >= 0 || world.getBuilding(city.townHall)?.state !== 'done') continue;
    if (city.owner === st.neutral) {
      // Repeated exchanges grow the city even without direct funding.
      if (f.deliveries >= 4 * f.level) develop(world, st, city);
    } else if (city.unrestUntil <= world.time && !world.player(city.owner).defeated) {
      creditIndex(world, econOf(world), city.owner, RES_INDEX.wealth, 10);
    }
  }
}
