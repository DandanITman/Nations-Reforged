import { describe, expect, it } from 'vitest';
import type { NationId } from '../../src/data/nations';
import { SIGNATURES } from '../../src/data/signatures';
import { getUnitType } from '../../src/data/units';
import { RANK_KILLS } from '../../src/sim/combat/constants';
import { creditKill } from '../../src/sim/combat/damage';
import { applyEconomyCommand } from '../../src/sim/economy/commands';
import { transferBuilding } from '../../src/sim/economy/ownership';
import { refreshPlayer, scaleCost } from '../../src/sim/economy/players';
import { civilTypeId } from '../../src/sim/economy/skirmish';
import { civOf, econOf, RES_INDEX } from '../../src/sim/economy/state';
import { trainTime, unitCost } from '../../src/sim/economy/training';
import { chopTree, fellTree, standingNear, stepTrees, treesOf, TREE_SAPLING } from '../../src/sim/economy/trees';
import { checkPlacement } from '../../src/sim/cities';
import { forestPlan, FOREST_GROWTH } from '../../src/sim/nations/woodland';
import { assignJob, doWork, stepSquads } from '../../src/sim/economy/work';
import { applyProject, harvest, program, projectsFor, stepProjects } from '../../src/sim/nations/projects';
import type { Building } from '../../src/sim/types';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function setup(nation: NationId) {
  const w = new World(flat(), { seed: 81, players: [{ ...FORT_PLAYERS[0]!, nation }, FORT_PLAYERS[1]!] });
  const city = addCity(w, 0, 100, 100);
  const hall = w.getBuilding(city.townHall)!;
  const ps = w.player(0);
  ps.age = 3;
  rich(w, 0, 1000);
  refreshPlayer(w, 0);
  const act = (b: Building, project: string, player = 0) =>
    applyProject(w, { kind: 'districtProject', player, building: b.id, project });
  const tick = (seconds = 1) => {
    for (let i = 0; i < seconds; i++) {
      w.time++;
      stepProjects(w, 1);
    }
  };
  return { w, city, hall, ps, act, tick, st: econOf(w) };
}

describe('District projects', () => {
  it('stores one fifth of local Inca harvest, respects capacity and distributes reserves only once', () => {
    const { w, ps, city, act } = setup('inca');
    const store = addBuilding(w, 'market', 0, city.id, 120, 115);
    const farm = addBuilding(w, 'farm', 0, city.id, 82, 126);
    const other = addCity(w, 0, 300, 300);
    const distant = addBuilding(w, 'farm', 0, other.id, 320, 300);
    w.issue({ kind: 'districtProject', player: 0, building: store.id, project: 'stock' });
    w.step();
    expect(harvest(w, distant, 100)).toBe(100);
    expect(harvest(w, farm, 100)).toBe(80);
    expect(store.reserve).toBe(20);
    expect(harvest(w, farm, 1500)).toBe(1220);
    expect(store.reserve).toBe(300);
    expect(harvest(w, farm, 50)).toBe(50);
    const before = ps.resources.food;
    act(store, 'distribute');
    act(store, 'distribute');
    // Round 18: a first load at once, llamas bring the rest to the hall.
    expect(ps.resources.food).toBe(before + 75);
    expect(store.reserve).toBe(0);
    for (let i = 0; i < 1600 && ps.resources.food < before + 300; i++) w.step();
    expect(ps.resources.food).toBe(before + 300);
    expect(harvest(w, farm, 100)).toBe(100);
  });

  it('trades local Inca farm output for faster actual construction for 90 seconds', () => {
    const { w, st, city, hall, act, tick } = setup('inca');
    const farm = addBuilding(w, 'farm', 0, city.id, 120, 120);
    const site = addBuilding(w, 'house', 0, city.id, 80, 120, 0, 'site');
    const citizen = w.spawnSquad(0, civilTypeId('inca', 'citizen'), { x: 84, z: 120 }, 0);
    site.progress = 0;
    assignJob(w, st, citizen, site, 'build');
    const work = () => doWork(w, st, citizen, civOf(st, citizen), site, 1);
    work();
    const base = site.progress;
    expect(base).toBeGreaterThan(0);
    act(hall, 'mita');
    expect(harvest(w, farm, 100)).toBe(75);
    work();
    expect(site.progress).toBeCloseTo(base * 2.7);
    tick(89);
    act(hall, 'mita');
    tick();
    expect(program(w, 0, 'mita')).toBeUndefined();
    expect(harvest(w, farm, 100)).toBe(100);
    work();
    expect(site.progress).toBeCloseTo(base * 3.7);
  });

  it('boosts dry Khmer rice estates up to 55 m from the temple and allows a second crop', () => {
    const { w, city, act, ps } = setup('khmer');
    const temple = addBuilding(w, 'temple', 0, city.id, 120, 100);
    const near = addBuilding(w, 'farm', 0, city.id, 175, 100);
    const far = addBuilding(w, 'farm', 0, city.id, 120, 156);
    act(temple, 'estate');
    act(temple, 'estate');
    expect(ps.resources).toMatchObject({ timber: 910, stone: 960 });
    expect(harvest(w, near, 100)).toBe(125);
    expect(harvest(w, far, 100)).toBe(100);
    act(near, 'rice');
    expect(harvest(w, near, 100)).toBeCloseTo(125 * 1.15);
    temple.state = 'razed';
    expect(harvest(w, near, 100)).toBeCloseTo(115);
  });

  it('shows at the granary what it really added to the Khmer farms, and pays nothing twice', () => {
    const { w, city, ps } = setup('khmer');
    const temple = addBuilding(w, 'temple', 0, city.id, 120, 100);
    const farm = addBuilding(w, 'farm', 0, city.id, 160, 100);
    const shown: number[] = [];
    let seq = w.events.lastSeq;
    const run = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        w.step();
        seq = w.events.forEachSince(seq, (e) => { if (e.kind === 'delivered' && e.res === 'food') shown.push(e.amount); });
      }
    };
    harvest(w, farm, 100);
    run(450);
    expect(shown).toEqual([]);
    temple.additions = ['kh_grain'];
    let plain = 0, got = 0;
    for (const food of [40, 23, 10]) {
      plain += food;
      got += harvest(w, farm, food);
      const before = ps.resources.food;
      run(420);
      expect(ps.resources.food).toBe(before);
    }
    expect(shown).toHaveLength(3);
    const rest = temple.legacy!.rice!;
    expect(rest).toBeLessThan(1);
    expect(shown.reduce((a, b) => a + b, 0) + rest).toBeCloseTo(got - plain);
  });

  it('charges and trains Elephant Guard at the discounted rate only at an upgraded sanctuary', () => {
    const { w, city, ps, act } = setup('khmer');
    const home = addBuilding(w, 'stable', 0, city.id, 120, 100);
    const ordinary = addBuilding(w, 'stable', 0, city.id, 85, 120);
    const type = getUnitType('kh_elite');
    const base = unitCost(w, 0, type, ordinary);
    act(home, 'sanctuary');
    expect(unitCost(w, 0, type, ordinary)).toEqual(base);
    const price = scaleCost(base, .75);
    ps.resources.food = price.food!;
    applyEconomyCommand(w, { kind: 'train', player: 0, building: home.id, typeId: type.id, count: 1 });
    expect(home.queue[0]?.paid).toEqual(price);
    expect(ps.resources.food).toBe(0);
    expect(home.queue[0]?.time).toBeCloseTo(trainTime(w, 0, type) * .75);
  });

  it('earns one prestige per Mexica promotion and only spends it for a successful Jaguar recruit', () => {
    const { w, city, ps, act } = setup('mexica');
    const lodge = addBuilding(w, SIGNATURES.mexica.id, 0, city.id, 125, 115);
    const veteran = w.spawnSquad(0, 'mx_elite', { x: 85, z: 96 }, 0);
    for (let k = 1; k <= RANK_KILLS.at(-1)! + 1; k++) {
      creditKill(w, veteran);
      expect(ps.prestige ?? 0).toBe(RANK_KILLS.filter(rank => k >= rank).length);
    }
    const before = ps.stats.trained;
    ps.popCap = ps.pop;
    act(lodge, 'jaguar');
    expect(ps.prestige).toBe(3);
    expect(ps.stats.trained).toBe(before);
    ps.popCap += getUnitType('mx_elite').pop;
    act(lodge, 'jaguar');
    act(lodge, 'jaguar');
    expect(ps.prestige).toBe(0);
    expect(ps.stats.trained).toBe(before + 1);
    expect(w.squads.filter(s => s.type.id === 'mx_elite')).toHaveLength(2);
    expect(ps.pop).toBe(ps.popCap);
  });

  it('prevents overlapping Haudenosaunee council decisions and ends the harvest bonus on time', () => {
    const { w, city, ps, act, tick } = setup('haudenosaunee');
    const council = addBuilding(w, SIGNATURES.haudenosaunee.id, 0, city.id, 120, 110);
    const farm = addBuilding(w, 'farm', 0, city.id, 80, 80);
    addBuilding(w, 'market', 0, city.id, 120, 80);
    act(council, 'plenty');
    tick(89);
    act(council, 'paths');
    expect(ps.resources.food).toBe(1000);
    expect(harvest(w, farm, 100)).toBe(130);
    tick();
    expect(harvest(w, farm, 100)).toBe(100);
    act(council, 'paths');
    tick(3);
    expect(ps.resources).toMatchObject({ food: 910 });
    expect(ps.resources.wealth).toBeCloseTo(942);
  });

  it('keeps one fifth of normal logging while tapping maples or weaving baskets', () => {
    const { w, city, act, st } = setup('haudenosaunee');
    const lodge = addBuilding(w, 'woodcutter', 0, city.id, 120, 90);
    for (const x of [129, 135, 185]) w.map.trees.push({ x, z: 90, rot: 0, kind: 1, scale: 1 });
    const trees = treesOf(w);
    const worker = w.spawnSquad(0, civilTypeId('haudenosaunee', 'citizen'), { x: 126, z: 90 }, 0);
    assignJob(w, st, worker, lodge, 'gather');
    const pending = st.players[0]!.pending;
    const work = () => doWork(w, st, worker, civOf(st, worker), lodge, 1);
    const wood = trees.wood.slice();
    act(lodge, 'maple');
    stepSquads(w, st, .1);
    expect(civOf(st, worker).tree).toBe(0);
    work();
    expect(pending[RES_INDEX.food]).toBeGreaterThan(0);
    const specialist = pending[RES_INDEX.timber];
    expect(specialist).toBeGreaterThan(0);
    act(lodge, 'basket');
    work();
    expect(pending[RES_INDEX.wealth]).toBeGreaterThan(0);
    expect(pending[RES_INDEX.timber]).toBeCloseTo(2 * specialist);
    expect(trees.wood[0]).toBeCloseTo(wood[0]! - 2 * specialist);
    act(lodge, 'logging');
    work();
    expect(pending[RES_INDEX.timber]).toBeCloseTo(7 * specialist);
  });

  it('plants new harvestable forests from bare ground, without replacing a lodge specialty or charging rejected orders', () => {
    const { w, ps, hall, city, act, tick } = setup('haudenosaunee');
    const at = {x: 101, z: 135};
    const plant = (b: Building, target: typeof at) => applyProject(w, {
      kind: 'districtProject', player: 0, building: b.id, project: 'regrow', target,
    });
    const edge = {x: at.x - 20, z: at.z};
    const check = () => checkPlacement(w, 0, 'woodcutter', edge.x, edge.z, 0);
    expect(check().ok).toBe(false);
    act(hall, 'regrow');
    plant(hall, { x: 320, z: 300 });
    plant(hall, { x: NaN, z: 0 });
    expect(ps.resources.food).toBe(1000);
    expect(w.map.trees).toHaveLength(0);
    const plan = forestPlan(w, 0, at);
    if (typeof plan === 'string') throw new Error(plan);
    const worker = w.spawnSquad(0, civilTypeId('haudenosaunee', 'citizen'), plan[0]!, 0);
    const held = { ...worker.anchor };
    plant(hall, at);
    plant(hall, { x: 137, z: 105 });
    expect(ps.resources.food).toBe(940);
    expect(w.map.nav.isWalkable(held.x, held.z)).toBe(true);
    const ts = treesOf(w);
    expect(ts.n).toBeGreaterThanOrEqual(8);
    expect(ts.stage.every(s => s === TREE_SAPLING)).toBe(true);
    expect(w.map.trees.every(t => !w.map.nav.isWalkable(t.x, t.z))).toBe(true);
    expect(standingNear(w, at.x, at.z, 25)).toBe(0);
    w.time = FOREST_GROWTH;
    stepTrees(w);
    expect(standingNear(w, at.x, at.z, 25)).toBe(ts.n);
    expect(check()).toMatchObject({ok: true});
    const lodge = addBuilding(w, 'woodcutter', 0, city.id, edge.x, edge.z);
    act(lodge, 'basket');
    const first = ts.n;
    plant(lodge, {x: 135, z: 105});
    expect(ts.n).toBeGreaterThanOrEqual(first + 8);
    expect(lodge.practice).toBe('basket');
    const council = addBuilding(w, 'castra', 0, city.id, 122, 90);
    act(council, 'renew');
    tick();
    expect(ps.resources.wealth).toBe(1000);
    assignJob(w, econOf(w), worker, lodge, 'gather');
    tick(2);
    expect(ps.resources.wealth).toBe(1001);
    for (let i = 0; i < first; i++) fellTree(w, ts, i);
    tick(2);
    expect(ps.resources.wealth).toBe(1001);
  });

  it('grows a solid defensive thicket and opens a route only as the timber is cut', () => {
    const { w, hall } = setup('haudenosaunee');
    const target = { x: 101, z: 139 };
    const nav = w.map.nav;
    nav.mover = 1;
    const a = {x: 77, z: target.z}, b = {x: 125, z: target.z};
    expect(nav.lineWalkable(a,b)).toBe(true);
    const scout = w.spawnSquad(1, civilTypeId('england','scout'), a, Math.PI/2);
    scout.path.push(b);
    applyProject(w, {kind:'districtProject', player:0, building:hall.id, project:'regrow', target});
    expect(w.map.trees.length).toBeGreaterThan(80);
    for (let i = -6; i <= 6; i += 2) for (let j = -6; j <= 6; j += 2) {
      expect(nav.isWalkable(target.x+i,target.z+j)).toBe(false);
    }
    const path = nav.findPath(a,b);
    expect(path?.some(p => Math.abs(p.z - target.z) >= 10)).toBe(true);
    expect(scout.path.some(p => Math.abs(p.z-target.z)>=10)).toBe(true);
    const trees = treesOf(w);
    w.time = FOREST_GROWTH;
    stepTrees(w);
    expect(nav.lineWalkable(a,b)).toBe(false);
    let wood = 0;
    for (const [i,t] of w.map.trees.entries()) {
      if (nav.cellZ(t.z) === nav.cellZ(target.z)) wood += chopTree(w,trees,i,100);
    }
    expect(wood).toBeGreaterThan(600);
    expect(nav.lineWalkable(a,b)).toBe(true);
  });

  it('finishes an extension once, grants the population on completion and cancels work on capture', () => {
    const { w, ps, city, act } = setup('haudenosaunee');
    const house = addBuilding(w, 'house', 0, city.id, 120, 120);
    refreshPlayer(w, 0);
    const cap = ps.popCap;
    act(house, 'extension');
    act(house, 'extension');
    expect(ps.resources.timber).toBe(945);
    for (let i = 0; i < 399; i++) w.step();
    expect(house.project?.progress).toBeCloseTo(19.95);
    expect(ps.popCap).toBe(cap);
    w.step();
    expect(house.project).toBeUndefined();
    expect(house.practice).toBe('extension');
    expect(ps.popCap).toBe(cap + 6);
    act(house, 'extension');
    expect(house.project).toBeUndefined();
    const medicine = addBuilding(w, 'temple', 0, city.id, 120, 90);
    act(medicine, 'herbs');
    expect(medicine.project?.id).toBe('herbs');
    transferBuilding(w, medicine, 1);
    expect(medicine.project).toBeUndefined();
  });

  it('checks the owner, building type, construction state and price before taking resources', () => {
    const { w, city, ps, hall, act } = setup('khmer');
    const temple = addBuilding(w, 'temple', 0, city.id, 120, 100);
    const before = { ...ps.resources };
    act(temple, 'estate', 1);
    act(temple, 'mita');
    act(hall, 'estate');
    temple.state = 'site';
    act(temple, 'estate');
    expect(temple.practice).toBeUndefined();
    expect(hall.practice).toBeUndefined();
    expect(ps.resources).toEqual(before);
    temple.state = 'done';
    ps.resources.stone = 39;
    act(temple, 'estate');
    expect(temple.practice).toBeUndefined();
    expect(ps.resources.timber).toBe(before.timber);
  });

  it('ends a stored harvest on capture so the reserve cannot change hands', () => {
    const { w, city, act } = setup('inca');
    const store = addBuilding(w, 'market', 0, city.id, 124, 102);
    const farm = addBuilding(w, 'farm', 0, city.id, 82, 126);
    act(store, 'stock');
    harvest(w, farm, 100);
    expect(store.reserve).toBe(20);
    transferBuilding(w, store, 1);
    expect(store.practice).toBeUndefined();
    expect(store.reserve ?? 0).toBe(0);
    expect(harvest(w, farm, 100)).toBe(100);
  });

  it.each(['england', 'japan', 'rome', 'egypt'] as const)('leaves %s without expansion projects', nation => {
    const { w, city, act, ps } = setup(nation);
    const store = addBuilding(w, 'market', 0, city.id, 124, 102);
    const farm = addBuilding(w, 'farm', 0, city.id, 82, 126);
    expect(projectsFor(w, store)).toEqual([]);
    act(store, 'stock');
    act(store, 'kiln');
    expect(store.practice).toBeUndefined();
    expect(harvest(w, farm, 100)).toBe(100);
    expect(ps.resources.wealth).toBe(1000);
  });
});
