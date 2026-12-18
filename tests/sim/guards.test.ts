// Guard animals (play-test round 5, sim/guards, data/guards.ts): the castle upgrade a walled city buys
// once, the free pack it keeps alive up to its size, the leash every order is clamped to, the hunt for
// enemies inside the walls and the walk home, no population, and the AI buying it for its capital.

import { describe, expect, it, vi } from 'vitest';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { Rng } from '../../src/core/rng';
import { GUARDS, KENNELS } from '../../src/data/guards';
import { getUnitType } from '../../src/data/units';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { planFarmSlots } from '../../src/sim/cities';
import { killSoldier } from '../../src/sim/combat/damage';
import { combatStateOf } from '../../src/sim/combat/state';
import { applyFortCommand } from '../../src/sim/forts';
import { guardOffer, kennelOf, kennels } from '../../src/sim/guards';
import type { Building, City, SimEvent, Squad } from '../../src/sim/types';
import { SIM_DT, type World } from '../../src/sim/World';
import { addBuilding, addCity, flat, makeWorld, ofKind, rich } from './fortsHelpers';

// Towers and Town Halls do not shoot here: only the pack fights.
vi.mock('../../src/sim/combat/structureFire', async (orig) => ({ ...(await orig<object>()), stepStructureFire: () => undefined }));

const PIECES = new Set(['wall', 'gate', 'tower']);
const CX = 200;
const CZ = 200;

/** Player `owner`'s city at (200, 200) inside a Tight ring (finished unless `sites`), player 0's city far away. */
function walled(owner = 1, sites = false): { world: World; city: City; pieces: Building[] } {
  const world = makeWorld(flat(400));
  if (owner !== 0) addCity(world, 0, 60, 330);
  const city = addCity(world, owner, CX, CZ, 0, false);
  addBuilding(world, 'barracks', owner, city.id, CX + 18, CZ - 4);
  addBuilding(world, 'market', owner, city.id, CX - 16, CZ - 6);
  city.farmSlots = planFarmSlots(world, city);
  city.level = 5;
  rich(world, owner);
  world.player(owner).age = 2;
  applyFortCommand(world, { kind: 'fortify', player: owner, city: city.id, layout: 'tight' });
  const pieces = world.buildings.filter((b) => b.city === city.id && PIECES.has(b.type));
  expect(pieces.length).toBeGreaterThan(0);
  if (!sites) {
    for (const b of pieces) {
      b.state = 'done';
      b.progress = b.fort!.buildTime;
      b.integrity = b.maxIntegrity;
    }
  }
  world.step();
  return { world, city, pieces };
}

/** Step the whole world for `seconds`, collecting events. */
function run(world: World, seconds: number): SimEvent[] {
  const log: SimEvent[] = [];
  let seq = world.events.lastSeq;
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) {
    world.step();
    seq = world.events.forEachSince(seq, (e) => log.push(e));
  }
  return log;
}

const aliveOf = (sq: Squad): number => sq.soldiers.filter((s) => s.alive).length;
const packOf = (world: World, city: City): Squad | undefined => {
  const k = kennelOf(world, city.id);
  return k === undefined ? undefined : world.getSquad(k.squad);
};

function buy(world: World, owner: number, city: City): Squad {
  world.issue({ kind: 'buyGuards', player: owner, city: city.id });
  world.step();
  const sq = packOf(world, city);
  expect(sq).toBeDefined();
  return sq!;
}

describe('the guard upgrade', () => {
  it('is hidden without walls, needs the Classical age and a finished ring, and costs its price once', () => {
    const bare = makeWorld(flat(400));
    const c0 = addCity(bare, 1, CX, CZ);
    expect(guardOffer(bare, c0.id)).toBeNull();

    const { world: w1, city: c1 } = walled(1, true);
    expect(guardOffer(w1, c1.id)!.problem).toBe('Needs finished walls');
    w1.player(1).age = 1;
    expect(guardOffer(w1, c1.id)!.problem).toBe('Needs the Classical Age');

    const { world, city } = walled();
    const offer = guardOffer(world, city.id)!;
    expect(offer.problem).toBeNull();
    expect(offer.cost).toEqual(GUARDS.cost);
    const before = { ...world.player(1).resources };
    const sq = buy(world, 1, city);
    const after = world.player(1).resources;
    expect(before.food - after.food).toBeCloseTo(GUARDS.cost.food!, 5);
    expect(before.wealth - after.wealth).toBeCloseTo(GUARDS.cost.wealth!, 5);
    // England: a full pack of war mastiffs at once, standing on the leash.
    expect(sq.type.id).toBe('en_war_mastiff');
    expect(aliveOf(sq)).toBe(getUnitType('en_war_mastiff').squadSize);
    expect(guardOffer(world, city.id)!.problem).toBe('Already built');
    world.issue({ kind: 'buyGuards', player: 1, city: city.id });
    const again = run(world, 0.2);
    expect(ofKind(again, 'refused').some((e) => e.reason === 'Already built')).toBe(true);
    expect(kennels(world)).toHaveLength(1);
  });

  it('refuses an enemy city and pays nothing', () => {
    const { world, city } = walled();
    rich(world, 0);
    const food = world.player(0).resources.food;
    world.issue({ kind: 'buyGuards', player: 0, city: city.id });
    const log = run(world, 0.1);
    expect(ofKind(log, 'refused').some((e) => e.owner === 0)).toBe(true);
    expect(world.player(0).resources.food).toBe(food);
    expect(kennelOf(world, city.id)).toBeUndefined();
  });

  it('gives Egypt 3 war lions that hit harder than the dogs', () => {
    const { world, city } = walled(2);
    const ps = world.player(2);
    const { cost, respawn } = KENNELS.egypt;
    ps.resources.food = GUARDS.cost.food!;
    expect(guardOffer(world, city.id)!.problem).not.toBeNull();
    ps.resources.food = cost.food!;
    const wealth = ps.resources.wealth;
    expect(guardOffer(world, city.id)!.cost).toEqual(cost);
    const sq = buy(world, 2, city);
    expect(ps.resources.food).toBeCloseTo(0);
    expect(wealth - ps.resources.wealth).toBeCloseTo(cost.wealth!);
    expect(sq.type.id).toBe('eg_war_lion');
    expect(aliveOf(sq)).toBe(3);
    const dog = getUnitType('en_war_mastiff');
    expect(sq.type.squadSize).toBeLessThan(dog.squadSize);
    expect(sq.type.melee).toBe('claw');
    expect(dog.melee).toBe('bite');
    killSoldier(world, combatStateOf(world), sq.soldiers[0], sq, null, 'melee', CX, CZ, 0);
    run(world, respawn - 1);
    expect(aliveOf(sq)).toBe(2);
    run(world, 2);
    expect(aliveOf(sq)).toBe(3);
  });

  it('takes no population and is recorded for replays', () => {
    const { world, city } = walled();
    run(world, 0.5);
    const pop = world.player(1).pop;
    world.recorder = [];
    buy(world, 1, city);
    run(world, 0.5);
    expect(world.player(1).pop).toBe(pop);
    expect(world.recorder.some((r) => r.cmd.kind === 'buyGuards')).toBe(true);
  });
});

describe('the pack', () => {
  it('gets one animal back every respawn interval up to its size, and a new pack after it is wiped out', () => {
    const { world, city } = walled();
    const sq = buy(world, 1, city);
    const size = sq.type.squadSize;
    const cs = combatStateOf(world);
    for (const so of sq.soldiers.slice(0, 2)) killSoldier(world, cs, so, sq, null, 'melee', so.pos.x, so.pos.z, 0);
    expect(aliveOf(sq)).toBe(size - 2);
    run(world, GUARDS.respawn - 1);
    expect(aliveOf(sq)).toBe(size - 2);
    run(world, 2);
    expect(aliveOf(sq)).toBe(size - 1);
    run(world, GUARDS.respawn);
    expect(aliveOf(sq)).toBe(size);
    run(world, GUARDS.respawn * 2);
    expect(aliveOf(sq)).toBe(size);

    for (const so of sq.soldiers) if (so.alive) killSoldier(world, cs, so, sq, null, 'melee', so.pos.x, so.pos.z, 0);
    run(world, 1);
    expect(packOf(world, city)).toBeUndefined();
    run(world, GUARDS.respawn + 1);
    const next = packOf(world, city)!;
    expect(next).toBeDefined();
    expect(next.id).not.toBe(sq.id);
    expect(aliveOf(next)).toBe(1);
  });

  it('keeps every move on the leash', () => {
    const { world, city } = walled();
    const sq = buy(world, 1, city);
    const k = kennelOf(world, city.id)!;
    world.issue({ kind: 'move', squadIds: [sq.id], target: { x: CX + 180, z: CZ }, facing: null, frontage: null });
    run(world, 25);
    expect(Math.hypot(k.postX - k.cx, k.postZ - k.cz)).toBeLessThanOrEqual(k.leash);
    expect(Math.hypot(sq.anchor.x - k.cx, sq.anchor.z - k.cz)).toBeLessThanOrEqual(k.leash + 1);
    // Orders guards may not take are dropped: no stance change.
    world.issue({ kind: 'setStance', squadIds: [sq.id], stance: 'aggressive' });
    run(world, 0.2);
    expect(sq.stance).toBe('standGround');
  });

  it('sets on enemy foot inside the walls, then walks back to its post', () => {
    const { world, city } = walled();
    const sq = buy(world, 1, city);
    const k = kennelOf(world, city.id)!;
    run(world, 3);
    const enemy = world.spawnSquad(0, 'jp_yumi_hunter', { x: CX - 14, z: CZ + 16 }, 0);
    let attacked = false;
    for (let i = 0; i < 40 && !attacked; i++) {
      run(world, 0.5);
      attacked = sq.order.kind === 'attack' && sq.order.target === enemy.id;
    }
    expect(attacked).toBe(true);
    // A short bout (a long one can go either way: 6 dogs against 12 archers with sidearms).
    const fight = run(world, 12);
    const dogs = new Set(sq.soldiers.map((s) => s.id));
    expect(ofKind(fight, 'swing').filter((e) => dogs.has(e.attacker)).length).toBeGreaterThan(0);
    // The archers are dead or the fight still goes on; take them away and the pack comes home.
    const cs = combatStateOf(world);
    for (const so of enemy.soldiers) if (so.alive) killSoldier(world, cs, so, enemy, null, 'melee', so.pos.x, so.pos.z, 0);
    run(world, 20);
    expect(sq.destroyed).toBe(false);
    expect(sq.order.kind).not.toBe('attack');
    expect(Math.hypot(sq.anchor.x - k.postX, sq.anchor.z - k.postZ)).toBeLessThan(GUARDS.homeSlack + 2);
  });

  it('leaves enemies far outside the walls alone and refuses an order to chase them', () => {
    const { world, city } = walled();
    const sq = buy(world, 1, city);
    const enemy = world.spawnSquad(0, 'jp_yumi_hunter', { x: CX + 140, z: CZ + 40 }, 0);
    enemy.stance = 'holdFire';
    const log = run(world, 3);
    expect(sq.order.kind).not.toBe('attack');
    world.issue({ kind: 'attack', squadIds: [sq.id], target: enemy.id });
    const log2 = run(world, 1);
    expect(sq.order.kind).not.toBe('attack');
    expect(ofKind([...log, ...log2], 'refused').some((e) => e.reason === 'Guards stay by their city')).toBe(true);
  });

  it('dies with its city when the city changes hands, and the new owner breeds its own', () => {
    const { world, city } = walled();
    const sq = buy(world, 1, city);
    city.owner = 0;
    run(world, 1);
    expect(sq.destroyed || aliveOf(sq) === 0).toBe(true);
    run(world, GUARDS.respawn + 1);
    const next = packOf(world, city)!;
    expect(next.owner).toBe(0);
    expect(next.type.id).toBe('jp_matagi_hound');
  });
});

describe('determinism', () => {
  it('two runs of the same orders end alike', () => {
    const play = (): string => {
      const { world, city } = walled();
      const sq = buy(world, 1, city);
      world.spawnSquad(0, 'jp_yumi_hunter', { x: CX - 14, z: CZ + 16 }, 0);
      run(world, 15);
      world.issue({ kind: 'move', squadIds: [sq.id], target: { x: CX + 300, z: CZ }, facing: null, frontage: null });
      run(world, 15);
      return JSON.stringify(sq.soldiers.map((so) => [so.alive, so.pos.x.toFixed(4), so.pos.z.toFixed(4)]));
    };
    expect(play()).toBe(play());
  });
});

describe('the AI', () => {
  it('buys guard animals for its walled capital', () => {
    const { world, city } = walled();
    const def = DIFFICULTY.normal;
    const eco = new AiEconomy(world, 1, PERSONALITY.england, def, new Rng(7), newBlackboard());
    let timer = 0;
    for (let i = 0; i < Math.round(90 / SIM_DT) && kennelOf(world, city.id) === undefined; i++) {
      world.step();
      timer -= SIM_DT;
      if (timer > 0) continue;
      timer += def.think;
      eco.think(def.think);
    }
    expect(kennelOf(world, city.id)).toBeDefined();
  });
});
