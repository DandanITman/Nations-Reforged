import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { DIFFICULTY, PERSONALITY } from '../../src/data/ai';
import { DEFAULT_RULES } from '../../src/data/maps';
import { unitForAge } from '../../src/data/roster';
import { getUnitType } from '../../src/data/units';
import { World, SIM_DT } from '../../src/sim/World';
import { newBlackboard } from '../../src/sim/ai/blackboard';
import { AiEconomy } from '../../src/sim/ai/economy';
import { EconCtx } from '../../src/sim/ai/economy/ctx';
import { People } from '../../src/sim/ai/economy/people';
import { AiMilitary } from '../../src/sim/ai/military';
import { wantLines } from '../../src/sim/ai/military/composition';
import { extrasOf } from '../../src/sim/ai/military/forces';
import { setupSkirmishPlayer } from '../../src/sim/economy';
import { ageUp } from '../../src/sim/economy/research';
import { addBuilding, FORT_PLAYERS, rich } from './fortsHelpers';
import { flatMap } from './helpers';

function setup(nation: 'inca' | 'haudenosaunee', age: number) {
  const seed = 247;
  const w = new World(flatMap(480), {
    seed, players: [{ ...FORT_PLAYERS[0]!, nation }, { ...FORT_PLAYERS[1]!, isHuman: true }],
    rules: { ...DEFAULT_RULES, startAge: age, events: false },
  });
  setupSkirmishPlayer(w, 0);
  setupSkirmishPlayer(w, 1);
  rich(w, 0, 10000);
  const city = w.getCity(w.player(0).capital)!;
  const hall = w.getBuilding(city.townHall)!;
  const barracks = addBuilding(w, 'barracks', 0, city.id, city.x + 22, city.z);
  const board = newBlackboard();
  board.phase = 'build';
  board.militaryShare = .8;
  const args = [w, 0, PERSONALITY[nation], DIFFICULTY.expert, new Rng(seed), board] as const;
  w.recorder = [];
  return { w, hall, barracks, board, args };
}

describe.each(['inca', 'haudenosaunee'] as const)('%s AI recruitment', nation => {
  it('plans only the four current lines and no extra elite or old siege roles', () => {
    const { w, args, board } = setup(nation, 1);
    const military = new AiMilitary(...args);
    const ids = extrasOf(nation);
    expect(ids).toMatchObject({ ram: '', engineer: '', elite: '' });
    expect(getUnitType(ids.general).special).toBe('general');
    expect(getUnitType(ids.hero).special).toBe('hero');
    for (let age = 1; age <= 5; age++) {
      if (age > 1) ageUp(w, 0, null);
      military.forces.update();
      wantLines(military, true, true);
      expect(board.wantLines.slice().sort()).toEqual(age === 1
        ? ['archers', 'shock', 'spear']
        : ['archers', 'shock', 'siege', 'spear']);
    }
  });

  it('queues siege at the Barracks, infantry at the council and leaders at the Town Hall', () => {
    const { w, hall, barracks, args, board } = setup(nation, 3);
    const council = addBuilding(w, 'castra', 0, hall.city, hall.x - 24, hall.z);
    // Captured buildings are present on the map but cannot open removed training lines.
    const stable = addBuilding(w, 'stable', 0, hall.city, hall.x, hall.z + 20);
    const works = addBuilding(w, 'siege_works', 0, hall.city, hall.x, hall.z - 20);
    const ctx = new EconCtx(...args);
    const people = new People();
    const ids = extrasOf(nation);
    board.wantLines = ['siege', 'shock', 'archers'];
    board.wantUnits = [ids.general, ids.hero];
    ctx.begin(10);
    expect(ctx.view.trainers).toEqual([barracks, council]);
    people.military(ctx);
    people.extras(ctx);
    people.upgrades(ctx);
    w.step();
    expect(barracks.repeat).toBe(unitForAge(nation, 'siege', 3));
    expect(barracks.queue[0]?.typeId).toBe(barracks.repeat);
    expect(council.repeat).toBe(unitForAge(nation, 'shock', 3));
    expect(stable.repeat).toBeNull();
    expect(works.repeat).toBeNull();
    expect(hall.queue.map(q => q.typeId)).toEqual([ids.general, ids.hero]);
    expect(w.recorder!.some(({ cmd }) => cmd.kind === 'upgradeLine')).toBe(false);
  });

  it('uses affordable infantry when there is no timber to build siege', () => {
    const { w, barracks, args, board } = setup(nation, 3);
    w.player(0).resources.timber = 0;
    board.wantLines = ['siege', 'spear', 'shock'];
    const ctx = new EconCtx(...args);
    ctx.begin(10);
    new People().military(ctx);
    w.step();
    expect(barracks.repeat).toBe(unitForAge(nation, 'shock', 3));
  });

  it('advances through the Classical age with no Stable or Siege Works in the build order', () => {
    const { w, hall, args, board } = setup(nation, 2);
    addBuilding(w, 'library', 0, hall.city, hall.x - 22, hall.z);
    board.wantLines = ['siege', 'spear'];
    const economy = new AiEconomy(...args);
    const period = DIFFICULTY.expert.think;
    for (let i = 0; i < 150 / SIM_DT; i++) {
      if (i % Math.round(period / SIM_DT) === 0) economy.think(period);
      w.step();
    }
    expect(w.player(0).age).toBeGreaterThanOrEqual(3);
    expect(w.squads.some(s => s.owner === 0 && s.type.line === 'siege')).toBe(true);
    const builds = w.recorder!.flatMap(({ cmd }) => cmd.kind === 'build' ? [cmd.building] : []);
    expect(builds.length).toBeGreaterThan(0);
    expect(builds).not.toContain('stable');
    expect(builds).not.toContain('siege_works');
    expect(w.recorder!.some(({ cmd }) => cmd.kind === 'upgradeLine')).toBe(false);
  }, 20000);
});
