// Houses (play-test round 6): each finished House raises the population cap by HOUSE_POP, up to
// HOUSES_PER_LEVEL a city; sites give nothing; razing takes the bonus away, a capture moves it to the new
// owner; houses never raise a city level; the AI builds them when its population nears the cap.

import { describe, expect, it } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { BUILDINGS, HOUSE_POP, HOUSES_PER_LEVEL, POP_PER_CITY_LEVEL } from '../../src/data/buildings';
import { NEUTRAL_COLOR, type PlayerInfo } from '../../src/data/players';
import { getUnitType } from '../../src/data/units';
import { hash32, Rng } from '../../src/core/rng';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { flipCity } from '../../src/sim/capture';
import { checkPlacement, cityLevelFor, houseLimit } from '../../src/sim/cities';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { enqueue, stepTraining } from '../../src/sim/economy/training';
import { razeBuilding } from '../../src/sim/structures';
import type { Building, City } from '../../src/sim/types';
import { SIM_DT, World } from '../../src/sim/World';
import { buildBlockReason } from '../../src/ui/BuildMenu';
import { flatMap, PLAYERS } from './helpers';

function houseWorld(seed = 1): World {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

const step = (world: World, seconds: number): void => {
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) world.step();
};

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

/** The nearest spot to (x, z) where a House may go (spiral scan with checkPlacement). */
function houseSpot(world: World, p: number, x: number, z: number): { x: number; z: number } {
  for (let r = 14; r <= 60; r += 1.5) {
    const n = Math.ceil((2 * Math.PI * r) / 1.5);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (checkPlacement(world, p, 'house', px, pz, 0).ok) return { x: px, z: pz };
    }
  }
  throw new Error('no spot for a house');
}

/** A House site (or a finished House) of `p` in `city`, placed by the rules. */
function house(world: World, p: number, city: City, done = true): Building {
  const at = houseSpot(world, p, city.x, city.z);
  const b = placeBuilding(world, p, 'house', at.x, at.z, 0, city.id, false);
  if (done) finishBuilding(world, econOf(world), b);
  return b;
}

describe('houses', () => {
  it('are small, cheap and quick, and need no workers', () => {
    const def = BUILDINGS.house;
    expect(def.w * def.d).toBeLessThanOrEqual(25);
    expect(def.cost).toEqual({ timber: 40 });
    expect(def.buildTime).toBe(20);
    expect(def.minAge).toBe(1);
    expect(def.workers).toBe(0);
    expect(def.trainsLines).toEqual([]);
    expect(def.trainsRoles).toEqual([]);
  });

  it('each finished house raises the cap by 5; a site gives nothing and the city level stays', () => {
    const world = houseWorld();
    const ps = world.player(0);
    const city = capitalOf(world, 0);
    const base = ps.popCap;
    expect(base).toBe(POP_PER_CITY_LEVEL[1]!);
    const site = house(world, 0, city, false);
    expect(ps.popCap).toBe(base);
    finishBuilding(world, econOf(world), site);
    expect(ps.popCap).toBe(base + HOUSE_POP);
    house(world, 0, city);
    house(world, 0, city);
    expect(ps.popCap).toBe(base + 3 * HOUSE_POP);
    expect(cityLevelFor(world, city)).toBe(1);
    expect(city.level).toBe(1);
  });

  it('a completed house releases waiting recruits even beyond 250 population', () => {
    const world = houseWorld();
    const st = econOf(world);
    const ps = world.player(0);
    const capital = capitalOf(world, 0);
    const hall = world.getBuilding(capital.townHall)!;
    // Eight level-one cities and two houses provide exactly 250 spaces.
    for (const [x, z] of [[230, 60], [390, 60], [65, 210], [230, 210], [390, 210], [65, 390], [230, 390]] as const) {
      finishBuilding(world, st, placeBuilding(world, 0, 'town_hall', x, z, 0, -1, false));
    }
    house(world, 0, capital);
    house(world, 0, capital);
    const site = house(world, 0, capital, false);
    expect(ps.popCap).toBe(250);
    ps.pop = ps.popCap;
    enqueue(world, st, hall, getUnitType('jp_citizen'));
    stepTraining(world, st, hall, 60);
    expect(hall.queue).toHaveLength(1);
    finishBuilding(world, st, site);
    expect(ps.popCap).toBe(250 + HOUSE_POP);
    stepTraining(world, st, hall, SIM_DT);
    expect(hall.queue).toHaveLength(0);
    expect(ps.pop).toBe(251);
    house(world, 0, capital);
    expect(ps.popCap).toBe(250 + 2 * HOUSE_POP);
  });

  it('a city takes HOUSES_PER_LEVEL houses (sites count) and the build menu says why when full', () => {
    const world = houseWorld();
    const ps = world.player(0);
    const city = capitalOf(world, 0);
    const limit = HOUSES_PER_LEVEL[1]!;
    expect(houseLimit(city)).toBe(limit);
    for (let i = 0; i < limit - 1; i++) house(world, 0, city);
    house(world, 0, city, false);
    const spot = { x: city.x + 30, z: city.z };
    const check = checkPlacement(world, 0, 'house', spot.x, spot.z, 0);
    expect(check.ok).toBe(false);
    expect(check.reason).toBe(`Only ${limit} houses at this city level`);
    expect(buildBlockReason(world, 0, ps, 'house')).toBe(`Only ${limit} houses at this city level`);
    // The build order refuses too, and nothing is paid.
    const timber = ps.resources.timber;
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'house', x: spot.x, z: spot.z, rot: 0 });
    step(world, 0.1);
    expect(world.buildings.filter((b) => b.type === 'house' && b.owner === 0)).toHaveLength(limit);
    expect(ps.resources.timber).toBe(timber);
    // A higher level opens more.
    city.level = 2;
    expect(houseLimit(city)).toBe(HOUSES_PER_LEVEL[2]!);
    expect(buildBlockReason(world, 0, ps, 'house')).toBe('');
  });

  it('only the city limit counts toward the cap when a city drops a level', () => {
    const world = houseWorld();
    const city = capitalOf(world, 0);
    // As if it had 5 houses at level 2 and fell back to level 1.
    for (let i = 0; i < HOUSES_PER_LEVEL[1]!; i++) house(world, 0, city);
    city.level = 2;
    house(world, 0, city);
    city.level = 1;
    step(world, 0.1);
    expect(world.player(0).popCap).toBe(POP_PER_CITY_LEVEL[1]! + HOUSES_PER_LEVEL[1]! * HOUSE_POP);
  });

  it('a razed house loses its bonus; a rebuilt one gets it back', () => {
    const world = houseWorld();
    const ps = world.player(0);
    const city = capitalOf(world, 0);
    const a = house(world, 0, city);
    house(world, 0, city);
    const before = ps.popCap;
    razeBuilding(world, a);
    step(world, 0.1);
    expect(ps.popCap).toBe(before - HOUSE_POP);
    // Razed foundations do not take up the city's house limit.
    expect(checkPlacement(world, 0, 'house', houseSpot(world, 0, city.x, city.z).x, houseSpot(world, 0, city.x, city.z).z, 0).ok).toBe(true);
  });

  it('a captured city takes its houses and their bonus to the new owner', () => {
    const world = houseWorld(2);
    const ps0 = world.player(0);
    const ps1 = world.player(1);
    const hall = placeBuilding(world, 1, 'town_hall', 360, 330, 0, -1, false);
    finishBuilding(world, econOf(world), hall);
    const city = world.getCity(hall.city)!;
    house(world, 1, city);
    house(world, 1, city);
    const cap0 = ps0.popCap;
    const cap1 = ps1.popCap;
    flipCity(world, city, 0);
    step(world, 0.1);
    const moved = POP_PER_CITY_LEVEL[city.level]! + 2 * HOUSE_POP;
    expect(world.buildings.filter((b) => b.type === 'house' && b.city === city.id).every((b) => b.owner === 0)).toBe(true);
    expect(ps0.popCap).toBe(cap0 + moved);
    expect(ps1.popCap).toBe(cap1 - moved);
  });

  it('a citizen ordered to build one finishes it in about 20 s and the cap goes up', () => {
    const world = houseWorld();
    const ps = world.player(0);
    const city = capitalOf(world, 0);
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, 1).map((s) => s.id);
    const at = houseSpot(world, 0, city.x, city.z);
    const before = ps.popCap;
    world.issue({ kind: 'build', player: 0, squadIds: crew, building: 'house', x: at.x, z: at.z, rot: 0 });
    step(world, 60);
    const done = world.buildings.filter((b) => b.type === 'house' && b.owner === 0 && b.state === 'done');
    expect(done).toHaveLength(1);
    expect(ps.popCap).toBe(before + HOUSE_POP);
  });
});

describe('houses: the AI', () => {
  it('builds a house when its population is at the cap', () => {
    const players: PlayerInfo[] = [
      { id: 0, name: 'AI', nation: 'england', color: 0x2f6fdb, isHuman: true, difficulty: 'normal' },
      { id: 1, name: 'Rival', nation: 'japan', color: 0xd63a2f, isHuman: true },
      { id: 2, name: 'Neutral', nation: 'egypt', color: NEUTRAL_COLOR, isHuman: false, neutral: true },
    ];
    const world = new World(flatMap(640), { players, seed: 4 });
    for (const p of world.players) setupSkirmishPlayer(world, p.id);
    world.player(1).governor = 'off';
    const ps = world.player(0);
    for (const r of ['food', 'timber', 'stone', 'metal', 'wealth'] as const) ps.resources[r] = 3000;
    const city = capitalOf(world, 0);
    // Fill the population with soldiers standing by the hall.
    step(world, 0.1);
    while (ps.pop < ps.popCap) {
      world.spawnSquad(0, 'en_briton_spear', { x: city.x - 40, z: city.z }, 0);
      step(world, 0.05);
    }
    const def = DIFFICULTY.normal;
    const eco = new AiEconomy(world, 0, PERSONALITY.england, def, new Rng(hash32(4 ^ 0x9e3779b1)), newBlackboard());
    let timer = 0;
    let placed = false;
    for (let i = 0; i < Math.round(120 / SIM_DT) && !placed; i++) {
      world.step();
      timer -= SIM_DT;
      if (timer <= 0) {
        timer += def.think;
        eco.think(def.think);
      }
      placed = world.buildings.some((b) => b.type === 'house' && b.owner === 0);
    }
    expect(placed).toBe(true);
    // One at a time.
    const sites = world.buildings.filter((b) => b.type === 'house' && b.owner === 0 && b.state === 'site');
    expect(sites.length).toBeLessThanOrEqual(1);
  });
});
