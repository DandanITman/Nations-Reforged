// Match start (docs/TECH.md section 26.2): the map's sites become objectives. City-states get a neutral
// city, neutral forts a finished border fort and a garrison, signal towers, the landmark and the dam
// their finished site buildings (all the neutral side's), ruins a reward and relic sites a relic (as
// many as RELICS_PER_SIZE allows), each by the module's seeded stream. The neutral side starts in the
// lobby's start age with no economy; the first raid and gold rush are scheduled.

import { LAST_AGE } from '../../data/ages';
import { BUILDINGS, type BuildingTypeId } from '../../data/buildings';
import { CITY_STATE_UNITS, OBJECTIVES, type ObjectiveKind, type RuinReward } from '../../data/objectives';
import { RELICS, RELICS_PER_SIZE } from '../../data/relics';
import { RESOURCES } from '../../data/resources';
import { unitForAge } from '../../data/roster';
import { regionAt } from '../cities';
import { refreshBonuses } from '../economy/bonuses';
import { placeBuilding } from '../economy/construction';
import { freeCitySites, makeFreeCity } from './freeCities';
import { nationOf, rebuildTerritory, refreshPlayer, unlockLines } from '../economy/players';
import type { MapSite } from '../map/types';
import type { Objective } from '../types';
import type { World } from '../World';
import { garrisonAt, placeCityState } from './citystate';
import { refreshSight } from './effects';
import { scheduleEvents } from './events';
import { clearSpot, fitSpot } from './sites';
import { objOf, recOf, type ObjState } from './state';
import { FORT_GARRISON } from './tuning';
import { placeThieves } from './thieves';
import { flavourOf, neutralOf } from './util';

const REWARDS: readonly RuinReward[] = ['resources', 'squad', 'reveal', 'tech'];

/** A fresh objective at (x, z), nobody's. */
function addObjective(world: World, kind: ObjectiveKind, x: number, z: number): Objective {
  const o: Objective = {
    id: world.newObjectiveId(),
    kind,
    x,
    z,
    region: regionAt(world.map, x, z),
    owner: -1,
    building: -1,
    city: -1,
    capture: 0,
    capturer: -1,
    sight: 0,
    used: false,
    timer: 0,
    unit: '',
    reward: null,
    questBy: -1,
    questLeft: 0,
  };
  world.addObjective(o);
  return o;
}

/** The neutral side: the lobby's start age, its lines unlocked, no stock, no governor. */
function prepareNeutral(world: World, neutral: number): void {
  const ps = world.player(neutral);
  ps.age = Math.max(1, Math.min(world.rules.startAge, world.rules.lastAge, LAST_AGE));
  // The lines unlocked at age 1 when the player state was made give way to the start age's.
  ps.lineUnit = {};
  unlockLines(ps, nationOf(world, neutral));
  ps.governor = 'off';
  for (const r of RESOURCES) ps.resources[r] = 0;
}

/** Shuffle a copy of `list` with the stream. */
function shuffled<T>(st: ObjState, list: readonly T[]): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = st.rng.int(0, i);
    const t = out[i]!;
    out[i] = out[j]!;
    out[j] = t;
  }
  return out;
}

/**
 * Where a site building of `type` goes: the site or the nearest spot it fits, else (when `force`) the
 * site or the nearest spot clear of other buildings.
 */
function siteSpot(world: World, st: ObjState, type: BuildingTypeId, site: MapSite, force: boolean): { x: number; z: number } | null {
  const def = BUILDINGS[type];
  const fit = fitSpot(world, st.neutral, type, site.x, site.z, site.rot, def.w, def.d);
  if (fit !== null || !force) return fit;
  return clearSpot(world, st.neutral, type, site.x, site.z, site.rot, def.w, def.d);
}

/** A finished site building of the neutral side at `at`; the objective takes it and its place. */
function siteBuilding(world: World, st: ObjState, o: Objective, type: BuildingTypeId, at: { x: number; z: number }, rot: number): void {
  const b = placeBuilding(world, st.neutral, type, at.x, at.z, rot, -1, true);
  o.building = b.id;
  o.x = b.x;
  o.z = b.z;
}

/** A pass fort: a finished border fort of the neutral side with its garrison at the gate. */
function placeFort(world: World, st: ObjState, o: Objective, site: MapSite, at: { x: number; z: number }): void {
  siteBuilding(world, st, o, 'border_fort', at, site.rot);
  o.owner = st.neutral;
  const b = world.getBuilding(o.building)!;
  const nation = flavourOf(site.nation, st);
  const age = world.player(st.neutral).age;
  const ids: string[] = [];
  const lines = ['spear', 'archers'] as const;
  for (let k = 0; k < FORT_GARRISON; k++) {
    const id = unitForAge(nation, lines[k % lines.length]!, age) ?? unitForAge(nation, 'spear', age);
    if (id !== null) ids.push(id);
  }
  // Posts in front of the door, inside the square.
  const fx = b.x + Math.sin(b.rot) * (b.d * 0.5 + 4);
  const fz = b.z + Math.cos(b.rot) * (b.d * 0.5 + 4);
  garrisonAt(world, st, recOf(world, st, o), ids, fx, fz, b.rot - Math.PI / 2);
}

/** The main gold mine sits on the gold deposit nearest its site. */
function placeGoldMine(world: World, st: ObjState, o: Objective): void {
  let best = -1;
  let bestD = Infinity;
  for (const d of world.map.deposits) {
    if (d.kind !== 'gold') continue;
    const dist = (d.x - o.x) ** 2 + (d.z - o.z) ** 2;
    if (dist < bestD) {
      bestD = dist;
      best = d.id;
    }
  }
  if (best < 0) return;
  const d = world.map.deposits.find((q) => q.id === best)!;
  o.x = d.x;
  o.z = d.z;
  recOf(world, st, o).deposit = best;
}

/** Turn the map's sites into objectives, relics and neutral cities at the match start (after the players). */
export function setup(world: World): void {
  const st = objOf(world);
  if (st.ready) return;
  st.ready = true;
  const neutral = neutralOf(world);
  st.neutral = neutral;
  if (neutral >= 0) prepareNeutral(world, neutral);
  const map = world.map;
  const relicTypes = shuffled(st, RELICS.map((r) => r.id));
  const uniques = shuffled(st, CITY_STATE_UNITS);
  const relicMax = RELICS_PER_SIZE[world.rules.size] ?? RELICS_PER_SIZE.normal;
  let relics = 0;
  let cityStates = 0;
  for (const site of map.sites) {
    if (!(site.kind in OBJECTIVES) || !Number.isFinite(site.x) || !Number.isFinite(site.z)) continue;
    switch (site.kind) {
      case 'cityState': {
        // A city-state needs the neutral side and room for its Town Hall.
        const at = neutral >= 0 ? siteSpot(world, st, 'town_hall', site, false) : null;
        if (at === null) break;
        const o = addObjective(world, 'cityState', at.x, at.z);
        placeCityState(world, st, o, site, at, uniques[cityStates % uniques.length]!);
        cityStates++;
        break;
      }
      case 'neutralFort': {
        // Never forced into a pass it might seal.
        const at = neutral >= 0 ? siteSpot(world, st, 'border_fort', site, false) : null;
        if (at === null) break;
        placeFort(world, st, addObjective(world, 'neutralFort', at.x, at.z), site, at);
        break;
      }
      case 'signalTower':
      case 'landmark': {
        const o = addObjective(world, site.kind, site.x, site.z);
        const type = site.kind === 'signalTower' ? 'signal_tower' : 'landmark';
        // High points are steep: the building goes on the site itself when no spot nearby fits.
        if (neutral >= 0) siteBuilding(world, st, o, type, siteSpot(world, st, type, site, true)!, site.rot);
        break;
      }
      case 'dam': {
        if (neutral < 0) break;
        // The dam stands where the map's flood zone says, across the river.
        const f = map.flood;
        const x = f !== null ? f.damX : site.x;
        const z = f !== null ? f.damZ : site.z;
        const o = addObjective(world, 'dam', x, z);
        o.owner = neutral;
        siteBuilding(world, st, o, 'dam', { x, z }, f !== null ? f.damRot : site.rot);
        break;
      }
      case 'ruins': {
        const o = addObjective(world, 'ruins', site.x, site.z);
        o.reward = st.rng.pick(REWARDS);
        break;
      }
      case 'relicSite': {
        if (relics >= relicMax || relics >= relicTypes.length) break;
        const o = addObjective(world, 'relicSite', site.x, site.z);
        const r = { id: world.newRelicId(), type: relicTypes[relics]!, x: site.x, z: site.z, carrier: -1, temple: -1, owner: -1 };
        world.addRelic(r);
        recOf(world, st, o).relic = r.id;
        relics++;
        break;
      }
      case 'goldMine': {
        const o = addObjective(world, 'goldMine', site.x, site.z);
        placeGoldMine(world, st, o);
        break;
      }
      case 'mercenaryCamp':
      case 'supplyDepot':
      case 'sacredGrove':
        addObjective(world, site.kind, site.x, site.z);
        break;
    }
  }
  if (neutral >= 0 && world.players.some(p => p.nation === 'persians' && !p.neutral)) {
    // One shared set, independent of the number or start order of Persian players.
    for (const site of freeCitySites(world, st)) {
      const o = addObjective(world, 'cityState', site.x, site.z);
      placeCityState(world, st, o, site, site, uniques[cityStates % uniques.length]!, true);
      makeFreeCity(world, o, cityStates++);
    }
  }
  placeThieves(world, st, (kind, x, z) => addObjective(world, kind, x, z));
  if (neutral >= 0) refreshPlayer(world, neutral);
  rebuildTerritory(world);
  for (const o of world.objectives) {
    recOf(world, st, o);
    refreshSight(world, st, o);
  }
  scheduleEvents(world, st);
  refreshBonuses(world);
}
