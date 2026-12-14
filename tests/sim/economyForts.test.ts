// Economy in milestone 4 (docs/TECH.md section 23): wall piece sites built with their own build time
// and towers and gates first, extras at the Siege Works (the Warwolf one at a time, never
// line-upgraded), supply and siege forts keeping squads in supply, supply forts healing, and the
// one-night castle.

import { describe, expect, it } from 'vitest';
import { woundSquad, woundSteps } from '../../src/sim/combat/health';
import { BUILDINGS, type BuildingTypeId } from '../../src/data/buildings';
import { STANDALONE } from '../../src/data/forts';
import { getUnitType } from '../../src/data/units';
import { builderCapFor, buildTimeOf, countJobs, setupSkirmishPlayer, trainProblem } from '../../src/sim/economy';
import { finishBuilding, placeBuilding } from '../../src/sim/economy/construction';
import { econOf } from '../../src/sim/economy/state';
import { SITE_INTEGRITY, SUPPLY_GRACE } from '../../src/sim/economy/tuning';
import { damageBuilding, razeBuilding } from '../../src/sim/structures';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { flatMap, PLAYERS } from './helpers';

function econWorld(seed = 1): World {
  const world = new World(flatMap(480), { players: PLAYERS, seed });
  setupSkirmishPlayer(world, 0);
  setupSkirmishPlayer(world, 1);
  return world;
}

function run(world: World, seconds: number, log: SimEvent[] = [], until?: (e: SimEvent) => boolean): SimEvent[] {
  let seq = world.events.lastSeq;
  let done = false;
  const ticks = Math.round(seconds * 20);
  for (let t = 0; t < ticks && !done; t++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => {
      log.push(e);
      if (until?.(e)) done = true;
    });
  }
  return log;
}

const ofKind = <K extends SimEvent['kind']>(log: SimEvent[], kind: K): Extract<SimEvent, { kind: K }>[] =>
  log.filter((e) => e.kind === kind) as Extract<SimEvent, { kind: K }>[];

const capitalOf = (world: World, p: number): City => world.getCity(world.player(p).capital)!;

function rich(world: World, p: number): void {
  const r = world.player(p).resources;
  for (const k of Object.keys(r) as (keyof typeof r)[]) r[k] = 5000;
}

function built(world: World, p: number, type: BuildingTypeId, x: number, z: number, city: number): Building {
  const b = placeBuilding(world, p, type, x, z, 0, city, false);
  finishBuilding(world, econOf(world), b);
  return b;
}

/** A wall piece site of a city's ring, as Fortify places it. */
function pieceSite(world: World, p: number, type: 'wall' | 'gate' | 'tower', x: number, z: number, city: number, buildTime: number): Building {
  const b = placeBuilding(world, p, type, x, z, 0, city, false);
  b.maxIntegrity = 500;
  b.integrity = 50;
  b.fort = { ring: 1, layout: 'tight', era: 1, material: 'wood', buildTime, paid: { timber: 60 }, weapon: type === 'tower' ? 'arrows' : null, height: 4 };
  return b;
}

// ---- Wall pieces ----

describe('wall piece sites', () => {
  it('the governor sends idle citizens to towers, then gates, then walls, before other sites', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    const citizen = world.squads.find((s) => s.owner === 0 && s.type.role === 'citizen')!;
    const near = citizen.anchor;
    // The wall and the market lie closest to the citizens, the tower farthest.
    const wall = pieceSite(world, 0, 'wall', near.x + 14, near.z + 2, city.id, 20);
    const market = placeBuilding(world, 0, 'market', near.x - 16, near.z + 4, 0, city.id, false);
    const gate = pieceSite(world, 0, 'gate', city.x + 40, city.z - 40, city.id, 24);
    const tower = pieceSite(world, 0, 'tower', city.x - 45, city.z - 45, city.id, 24);
    expect(builderCapFor(tower)).toBe(2);
    run(world, 2.2);
    expect(countJobs(world, tower, 'build')).toBe(2);
    expect(countJobs(world, gate, 'build')).toBe(2);
    expect(countJobs(world, wall, 'build')).toBe(2);
    expect(countJobs(world, market, 'build')).toBe(0);
  });

  it('builds a piece in its own build time and refunds its paid price on cancel', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const tower = pieceSite(world, 0, 'tower', city.x + 30, city.z - 30, city.id, 30);
    expect(buildTimeOf(tower)).toBe(30);
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, 2);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: tower.id });
    run(world, 60, [], (e) => e.kind === 'buildingDone');
    expect(tower.state).toBe('done');
    expect(tower.progress).toBe(30);
    expect(tower.integrity).toBe(tower.maxIntegrity);
    expect(tower.era).toBe(1);

    const ps = world.player(0);
    const site = pieceSite(world, 0, 'wall', city.x - 30, city.z - 30, city.id, 20);
    const timber = ps.resources.timber;
    world.issue({ kind: 'cancelSite', player: 0, building: site.id });
    run(world, 0.05);
    expect(ps.resources.timber).toBe(timber + 60);
    expect(world.getBuilding(site.id)).toBeUndefined();
  });

  it('builders do not undo hits on a site: the damage stays and is repaired once it is done', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    world.issue({ kind: 'setGovernor', player: 0, focus: 'off', weights: null });
    const tower = pieceSite(world, 0, 'tower', city.x + 30, city.z - 30, city.id, 80);
    const crew = world.squads.filter((s) => s.owner === 0 && s.type.role === 'citizen').slice(0, 2);
    world.issue({ kind: 'work', player: 0, squadIds: crew.map((s) => s.id), building: tower.id });
    for (let t = 0; t < 1200 && tower.progress < 10; t++) world.step();
    expect(tower.state).toBe('site');
    expect(tower.progress).toBeGreaterThanOrEqual(10);
    const before = tower.integrity;
    expect(damageBuilding(world, tower, 30, 'stone', tower.x, 2, tower.z)).toBe(false);
    run(world, 1);
    // Still 30 below an unhit site at this progress.
    const unhit = tower.maxIntegrity * (SITE_INTEGRITY + (1 - SITE_INTEGRITY) * (tower.progress / buildTimeOf(tower)));
    expect(tower.integrity).toBeCloseTo(unhit - 30, 6);
    expect(tower.integrity).toBeLessThan(before + 30);
    run(world, 80, [], (e) => e.kind === 'buildingDone');
    expect(tower.state).toBe('done');
    expect(tower.integrity).toBeCloseTo(tower.maxIntegrity - 30, 6);
    // The crew stays on to repair it, once REPAIR_AFTER_HIT has passed since the hit.
    run(world, 60);
    expect(tower.integrity).toBe(tower.maxIntegrity);
  });

  it('refuses a build order for wall pieces (Fortify places them)', () => {
    const world = econWorld();
    const city = capitalOf(world, 0);
    const log = run(world, 0.05);
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'tower', x: city.x + 30, z: city.z, rot: 0 });
    run(world, 0.05, log);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Walls are placed with Fortify']);
  });
});

// ---- Extras ----

describe('extras', () => {
  it('trains rams and one Warwolf at a time at the Siege Works', () => {
    const world = econWorld();
    const ps = world.player(1);
    rich(world, 1);
    const city = capitalOf(world, 1);
    const works = built(world, 1, 'siege_works', city.x - 30, city.z + 30, city.id);
    expect(trainProblem(world, works, 'en_ram')).toBe('Needs the Classical Age');
    ps.age = 2;
    expect(trainProblem(world, works, 'en_ram')).toBe('');
    expect(trainProblem(world, works, 'en_warwolf')).toBe('Needs the Medieval Age');
    expect(trainProblem(world, works, 'jp_ram')).toBe('Not your nation');
    ps.age = 3;
    const log = run(world, 0.05);
    world.issue({ kind: 'train', player: 1, building: works.id, typeId: 'en_ram', count: 1 });
    world.issue({ kind: 'train', player: 1, building: works.id, typeId: 'en_warwolf', count: 2 });
    run(world, 0.05, log);
    expect(works.queue.map((q) => q.typeId)).toEqual(['en_ram', 'en_warwolf']);
    expect(ofKind(log, 'refused').map((e) => e.reason)).toEqual(['Only one Warwolf at a time']);
    expect(trainProblem(world, works, 'en_warwolf')).toBe('Only one Warwolf at a time');

    const ram = getUnitType('en_ram');
    const wolf = getUnitType('en_warwolf');
    run(world, ram.trainTime + wolf.trainTime + 5, log);
    expect(world.squads.filter((s) => s.owner === 1 && s.type.id === 'en_ram')).toHaveLength(1);
    const wolves = world.squads.filter((s) => s.owner === 1 && s.type.id === 'en_warwolf');
    expect(wolves).toHaveLength(1);
    // Still one alive: still refused. Gone: allowed again.
    expect(trainProblem(world, works, 'en_warwolf')).toBe('Only one Warwolf at a time');
    wolves[0]!.destroyed = true;
    expect(trainProblem(world, works, 'en_warwolf')).toBe('');
    ps.age = 5;
    expect(trainProblem(world, works, 'en_ram')).toBe('No longer available');
  });

  it('a siege line upgrade leaves rams alone', () => {
    const world = econWorld();
    const ps = world.player(1);
    rich(world, 1);
    ps.age = 3;
    ps.lineUnit.siege = 'en_ballista';
    const city = capitalOf(world, 1);
    const ram = world.spawnSquad(1, 'en_ram', { x: city.x - 20, z: city.z + 30 }, 0);
    const ballista = world.spawnSquad(1, 'en_ballista', { x: city.x + 20, z: city.z + 30 }, 0);
    // Play-test round 12: researched at the Siege Works; the swap comes when it is done.
    world.issue({ kind: 'upgradeLine', player: 1, line: 'siege' });
    expect(ofKind(run(world, 0.05), 'refused').map((e) => e.reason)).toEqual(['Needs a building that trains the line']);
    const works = built(world, 1, 'siege_works', city.x - 30, city.z - 30, city.id);
    world.issue({ kind: 'upgradeLine', player: 1, line: 'siege' });
    run(world, 0.05);
    expect(works.research?.id).toBe('line:siege');
    expect(ballista.type.id).toBe('en_ballista');
    run(world, works.research!.time + 1, [], (e) => e.kind === 'lineUpgraded');
    expect(ps.lineUnit.siege).toBe('en_trebuchet');
    expect(ballista.type.id).toBe('en_trebuchet');
    expect(ram.type.id).toBe('en_ram');
  });
});

// ---- Supply and siege forts ----

describe('supply and siege forts', () => {
  it('keep squads in supply around them, and supply forts heal wounds', () => {
    const world = econWorld(3);
    const enemy = capitalOf(world, 1);
    // The enemy Town Hall lies razed (it would shoot); its city keeps the ground.
    razeBuilding(world, world.getBuilding(enemy.townHall)!);
    // Two squads of player 0 deep in enemy territory, one beside an own supply fort.
    const x = enemy.x - 40;
    const z = enemy.z + 40;
    const fort = built(world, 0, 'supply_fort', x, z, -1);
    const covered = world.spawnSquad(0, 'jp_yari_ashigaru', { x: x + 12, z }, 0);
    const bare = world.spawnSquad(0, 'jp_yari_ashigaru', { x: enemy.x + 40, z: enemy.z - 40 }, 0);
    for (const sq of [covered, bare]) sq.stance = 'standGround';
    expect(world.territory.ownerAt(covered.anchor.x, covered.anchor.z)).toBe(1);
    expect(Math.hypot(covered.anchor.x - fort.x, covered.anchor.z - fort.z)).toBeLessThan(STANDALONE.supplyRadius);
    woundSquad(covered, 1);
    const alive = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
    const size = covered.type.squadSize;
    run(world, SUPPLY_GRACE + 30);
    expect(woundSteps(covered)).toBe(0);
    // Round 10b: the bare squad is out of supply (it fights worse) but nobody dies of it.
    expect(covered.supplyCut).toBe(0);
    expect(bare.supplyCut).toBe(1);
    expect(alive(covered)).toBe(size);
    expect(alive(bare)).toBe(size);
  });
});

// ---- One-night castle ----

describe('the one-night castle', () => {
  it('a Japanese siege fort in a forest hides while built and wears out the enemy city when done', () => {
    const world = econWorld(4);
    const ps = world.player(0);
    ps.age = 3;
    rich(world, 0);
    const enemy = capitalOf(world, 1);
    const d = 100 * Math.SQRT1_2;
    const x = enemy.x - d;
    const z = enemy.z + d;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      world.map.trees.push({ x: x + Math.cos(a) * 15, z: z + Math.sin(a) * 15, scale: 1, kind: 0, rot: 0 });
    }
    const guard = world.spawnSquad(1, 'en_briton_spear', { x: enemy.x + 10, z: enemy.z - 30 }, 0);
    guard.stance = 'standGround';
    world.issue({ kind: 'build', player: 0, squadIds: [], building: 'siege_fort', x, z, rot: 0 });
    const log = run(world, 0.05);
    const castle = world.buildings.find((b) => b.type === 'siege_fort')!;
    expect(castle).toBeDefined();
    expect(castle.concealed).toBe(true);
    const seq = world.events.lastSeq;
    finishBuilding(world, econOf(world), castle);
    world.events.forEachSince(seq, (e) => log.push(e));
    expect(castle.concealed).toBe(false);
    expect(ofKind(log, 'castleRevealed')).toEqual([expect.objectContaining({ building: castle.id, owner: 0, city: enemy.id })]);
    for (const so of guard.soldiers) if (so.alive) expect(so.fatigue).toBeGreaterThanOrEqual(STANDALONE.revealFatigue);

    // An English siege fort in the same forest is not hidden.
    const world2 = econWorld(4);
    world2.player(1).age = 3;
    rich(world2, 1);
    const own = capitalOf(world2, 0);
    for (const t of world.map.trees) world2.map.trees.push(t);
    void own;
    const b = placeBuilding(world2, 1, 'siege_fort', x, z, 0, -1, false);
    expect(b.concealed).toBe(false);
    void BUILDINGS;
  });
});
