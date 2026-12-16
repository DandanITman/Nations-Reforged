import { describe, expect, it } from 'vitest';
import { flipCity } from '../../src/sim/capture/flip';
import { applyEconomyCommand } from '../../src/sim/economy/commands';
import { activeOffice, EXAM_COST, EXAM_INTERVAL, examProblem, type Office } from '../../src/sim/economy/examinations';
import { civOf, econOf, RES_INDEX } from '../../src/sim/economy/state';
import { assignJob, doWork, endJob } from '../../src/sim/economy/work';
import { World } from '../../src/sim/World';
import { addBuilding, addCity, flat, FORT_PLAYERS, rich } from './fortsHelpers';

function setup() {
  const w = new World(flat(), { players: [{ ...FORT_PLAYERS[0]!, nation: 'chinese' }, FORT_PLAYERS[1]!], seed: 142 });
  rich(w, 0);
  const city = addCity(w, 0, 100, 100);
  const hall = addBuilding(w, 'university', 0, city.id, 118, 117);
  const farm = addBuilding(w, 'farm', 0, city.id, 83, 84);
  const scholar = w.spawnSquad(0, 'cn_scholar', { x: 108, z: 117 }, 0);
  const citizen = w.spawnSquad(0, 'cn_citizen', { x: 90, z: 84 }, 0);
  const st = econOf(w);
  const appoint = (office: Office) => applyEconomyCommand(w, { kind: 'examination', player: 0, building: hall.id, office });
  const staff = () => assignJob(w, st, scholar, hall, 'gather');
  return { w, city, hall, farm, citizen, scholar, st, staff, appoint };
}

describe('Chinese imperial examinations', () => {
  it('checks staffing, nationality, ownership and price before appointing one prefect in a city', () => {
    const { w, city, hall, farm, staff, appoint } = setup();
    const res = w.player(0).resources;
    appoint('agriculture');
    expect(city.prefect).toBeUndefined();
    expect(examProblem(w, 0, hall, 'works')).toContain('scholar');
    expect(examProblem(w, 1, hall, 'works')).toContain('Chinese');
    expect(examProblem(w, 0, farm, 'works')).toContain('Hall');
    staff();
    res.knowledge = EXAM_COST.knowledge - 1;
    appoint('works');
    expect(city.prefect).toBeUndefined();
    res.knowledge = 2 * EXAM_COST.knowledge;
    w.issue({ kind: 'examination', player: 0, building: hall.id, office: 'works' });
    w.step();
    expect(activeOffice(w, farm)).toBe('works');
    expect(res.knowledge).toBeCloseTo(EXAM_COST.knowledge, 0);
    expect(examProblem(w, 0, hall, 'treasury')).toContain('Next examination');
    appoint('treasury');
    expect(activeOffice(w, farm)).toBe('works');
    w.time += EXAM_INTERVAL;
    appoint('treasury');
    expect(activeOffice(w, farm)).toBe('treasury');
    expect(res.knowledge).toBeLessThan(1);
  });

  it('applies farm benefits only in the city with a staffed hall and clears the post on capture', () => {
    const { w, city, hall, citizen, farm, st, scholar, staff, appoint } = setup();
    const other = addCity(w, 0, 310, 300);
    const otherFarm = addBuilding(w, 'farm', 0, other.id, 295, 320);
    assignJob(w, st, citizen, farm, 'gather');
    const harvest = () => {
      const pending = st.players[0]!.pending;
      const before = pending[RES_INDEX.food]!;
      doWork(w, st, citizen, civOf(st, citizen), farm, 1);
      return pending[RES_INDEX.food]! - before;
    };
    const base = harvest();
    staff();
    appoint('agriculture');
    expect(harvest()).toBeCloseTo(base * 1.2);
    expect(activeOffice(w, otherFarm)).toBeUndefined();
    endJob(w, st, scholar, false);
    expect(harvest()).toBeCloseTo(base);
    staff();
    expect(activeOffice(w, hall)).toBe('agriculture');
    flipCity(w, city, 1);
    expect(city.prefect).toBeUndefined();
  });

  it('speeds up actual building progress and pays only for actual study time', () => {
    const { w, city, citizen, hall, st, scholar, staff, appoint } = setup();
    const site = addBuilding(w, 'house', 0, city.id, 90, 126, 0, 'site');
    site.progress = 0;
    assignJob(w, st, citizen, site, 'build');
    staff();
    doWork(w, st, citizen, civOf(st, citizen), site, 1);
    const base = site.progress;
    appoint('works');
    doWork(w, st, citizen, civOf(st, citizen), site, 1);
    expect(site.progress).toBeCloseTo(2.25 * base);
    w.time += EXAM_INTERVAL;
    appoint('treasury');
    const pending = st.players[0]!.pending;
    expect(pending[RES_INDEX.wealth]).toBe(0);
    doWork(w, st, scholar, civOf(st, scholar), hall, 4);
    expect(pending[RES_INDEX.knowledge]).toBeGreaterThan(0);
    expect(pending[RES_INDEX.wealth]).toBeCloseTo(pending[RES_INDEX.knowledge]! * 0.5);
  });
});
